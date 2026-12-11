// M18e (F-100): the remote quiz. The other person's choices are in no answer of the server before
// both are done (A-02), never in the log, deleted after both have seen the result, on cancel and
// with unpairing (F-42). One open round per couple; Plus, usable in the trial.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import type { Entry } from "./review.js";
import { kindOf, type QuizQuestion } from "./shared/quiz.js";

const root = path.resolve(__dirname, "../..");
const questions = loadQuestions(path.join(root, "content/questions.json"));
const quiz = (JSON.parse(readFileSync(path.join(root, "content/quiz.json"), "utf8")) as { questions: QuizQuestion[] }).questions;
const byId = new Map(quiz.map((q) => [q.id, q]));
const DAY = 86_400_000;

let db: DB;
let app: FastifyInstance;
let clock: number;
let log: string[];

async function setup(trialDays: number) {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 9, 10, 0, 0);
  log = [];
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "debug" },
    db,
    questions,
    quiz: quiz as unknown as Entry[],
    version: "test",
    now: () => clock,
    trialDays,
    logStream: { write: (l: string) => void log.push(l) },
  }));
}
beforeEach(() => setup(14));
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token: string, payload?: object | string) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });

async function pair() {
  const personal = () => randomBytes(32).toString("base64url");
  const created = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = created.json() as { token: string; passphrase: string[] };
  const joined = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  return { a, b: (joined.json() as { token: string }).token };
}

type View = { round: { questionIds: string[]; startedByMe: boolean; mine: number[] | null; partnerDone: boolean; partner: number[] | null } | null };

/** Choices that fit the round: the last option for A, the first for B, so they differ. */
const choices = (ids: string[], last: boolean) =>
  ids.map((id) => {
    const q = byId.get(id)!;
    const n = kindOf(q) === "who" ? 2 : q.de.options!.length;
    return last ? n - 1 : 0;
  });

describe("remote quiz", () => {
  it("hides the other person's choices until both are done, then deletes the round after both saw it (A-02)", async () => {
    const { a, b } = await pair();
    expect((await call("GET", "/api/quiz/remote", a)).json()).toEqual({ round: null });
    const started = (await call("POST", "/api/quiz/remote", a)).json() as View;
    const ids = started.round!.questionIds;
    expect(ids).toHaveLength(10);
    expect(started.round!.startedByMe).toBe(true);
    expect(((await call("GET", "/api/quiz/remote", b)).json() as View).round).toMatchObject({ questionIds: ids, startedByMe: false, mine: null, partnerDone: false, partner: null });

    const aChoices = choices(ids, true);
    const afterA = (await call("PUT", "/api/quiz/remote/answers", a, { answers: aChoices })).json() as View;
    expect(afterA.round).toMatchObject({ mine: aChoices, partnerDone: false, partner: null });
    // B sees that A is done, never A's choices.
    const bBefore = await call("GET", "/api/quiz/remote", b);
    expect(bBefore.json()).toMatchObject({ round: { mine: null, partnerDone: true, partner: null } });
    expect(bBefore.body).not.toContain(JSON.stringify(aChoices));
    expect(bBefore.headers["cache-control"]).toBe("no-store");
    // Nothing of the choices is stored in clear.
    expect(JSON.stringify(db.prepare("SELECT answers FROM quiz_answer").all())).not.toContain(JSON.stringify(aChoices));

    const bChoices = choices(ids, false);
    const afterB = (await call("PUT", "/api/quiz/remote/answers", b, { answers: bChoices })).json() as View;
    expect(afterB.round).toMatchObject({ mine: bChoices, partner: aChoices });
    // Fetching does not count as seen; the round stays until both devices have shown the result.
    expect(((await call("GET", "/api/quiz/remote", a)).json() as View).round).toMatchObject({ mine: aChoices, partner: bChoices });
    expect(((await call("GET", "/api/quiz/remote", a)).json() as View).round).toMatchObject({ partner: bChoices });
    await call("POST", "/api/quiz/remote/seen", b);
    expect(((await call("GET", "/api/quiz/remote", a)).json() as View).round).toMatchObject({ partner: bChoices });
    await call("POST", "/api/quiz/remote/seen", a);
    expect((await call("GET", "/api/quiz/remote", a)).json()).toEqual({ round: null });
    expect((await call("GET", "/api/quiz/remote", b)).json()).toEqual({ round: null });
    expect(db.prepare("SELECT COUNT(*) AS n FROM quiz_answer").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM quiz_round").get()).toEqual({ n: 0 });
    expect(log.join("\n")).not.toContain(JSON.stringify(aChoices));
    expect(log.join("\n")).not.toContain(JSON.stringify(bChoices));
  });

  it("a \"Wer von uns?\" round (F-15) has only who questions, chosen at the same time and hidden until both are done (A-02)", async () => {
    const { a, b } = await pair();
    expect((await call("POST", "/api/quiz/remote", a, { kind: "nope" })).statusCode).toBe(400);
    const ids = ((await call("POST", "/api/quiz/remote", a, { kind: "who" })).json() as View).round!.questionIds;
    expect(ids).toHaveLength(10);
    expect(ids.every((id) => kindOf(byId.get(id)!) === "who")).toBe(true);
    const aChoices = choices(ids, true);
    await call("PUT", "/api/quiz/remote/answers", a, { answers: aChoices });
    const bBefore = await call("GET", "/api/quiz/remote", b);
    expect(bBefore.json()).toMatchObject({ round: { partnerDone: true, partner: null } });
    expect(bBefore.body).not.toContain(JSON.stringify(aChoices));
    const afterB = (await call("PUT", "/api/quiz/remote/answers", b, { answers: choices(ids, false) })).json() as View;
    expect(afterB.round).toMatchObject({ partner: aChoices });
  });

  it("one open round per couple; choices fit the round and are final", async () => {
    const { a, b } = await pair();
    const ids = ((await call("POST", "/api/quiz/remote", a)).json() as View).round!.questionIds;
    expect((await call("POST", "/api/quiz/remote", b)).statusCode).toBe(409);
    for (const bad of [[], choices(ids, true).slice(1), choices(ids, true).map(() => 9), choices(ids, true).map(() => -1), "x", choices(ids, true).map(() => 0.5)])
      expect((await call("PUT", "/api/quiz/remote/answers", a, { answers: bad })).statusCode).toBe(400);
    expect((await call("PUT", "/api/quiz/remote/answers", a, { answers: choices(ids, true) })).statusCode).toBe(200);
    expect((await call("PUT", "/api/quiz/remote/answers", a, { answers: choices(ids, false) })).statusCode).toBe(409);
  });

  it("either person can end the round, and it is gone at once", async () => {
    const { a, b } = await pair();
    const ids = ((await call("POST", "/api/quiz/remote", a)).json() as View).round!.questionIds;
    await call("PUT", "/api/quiz/remote/answers", a, { answers: choices(ids, true) });
    // "Seen" before both are done changes nothing.
    await call("POST", "/api/quiz/remote/seen", a);
    expect(((await call("GET", "/api/quiz/remote", b)).json() as View).round).toMatchObject({ partnerDone: true, partner: null });
    expect((await call("DELETE", "/api/quiz/remote", b)).statusCode).toBe(200);
    expect((await call("GET", "/api/quiz/remote", a)).json()).toEqual({ round: null });
    expect(db.prepare("SELECT COUNT(*) AS n FROM quiz_answer").get()).toEqual({ n: 0 });
    expect((await call("PUT", "/api/quiz/remote/answers", b, { answers: choices(ids, false) })).statusCode).toBe(404);
  });

  it("unpairing deletes an open round (F-42)", async () => {
    const { a } = await pair();
    const ids = ((await call("POST", "/api/quiz/remote", a)).json() as View).round!.questionIds;
    await call("PUT", "/api/quiz/remote/answers", a, { answers: choices(ids, true) });
    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM quiz_round").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM quiz_answer").get()).toEqual({ n: 0 });
  });

  it("old rounds go: unfinished after a week, an unseen result after a day", async () => {
    const { a, b } = await pair();
    await call("POST", "/api/quiz/remote", a);
    clock += 8 * DAY;
    expect((await call("GET", "/api/quiz/remote", b)).json()).toEqual({ round: null });
    const ids = ((await call("POST", "/api/quiz/remote", a)).json() as View).round!.questionIds;
    await call("PUT", "/api/quiz/remote/answers", a, { answers: choices(ids, true) });
    await call("PUT", "/api/quiz/remote/answers", b, { answers: choices(ids, false) });
    clock += 25 * 3_600_000;
    expect((await call("GET", "/api/quiz/remote", a)).json()).toEqual({ round: null });
  });

  it("needs a partner; starting and answering need Plus after the trial, looking and ending do not", async () => {
    await app.close();
    db.close();
    await setup(0);
    const personal = randomBytes(32).toString("base64url");
    const alone = ((await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal } })).json() as { token: string }).token;
    expect([402, 409]).toContain((await call("POST", "/api/quiz/remote", alone)).statusCode);
    const { a } = await pair();
    expect((await call("POST", "/api/quiz/remote", a)).statusCode).toBe(402);
    expect((await call("GET", "/api/quiz/remote", a)).statusCode).toBe(200);
    expect((await call("DELETE", "/api/quiz/remote", a)).statusCode).toBe(200);
  });
});
