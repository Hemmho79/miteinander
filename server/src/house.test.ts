// M26 (F-103): household estimate. The other estimate only once both are done (A-02), in my
// words; own tasks only before anyone sent; kept only if both want; nothing in clear at rest or in
// the log; unpairing deletes everything (F-42).
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { HOUSE_TASKS, gap, mirror, talkAbout, type HouseAssessment } from "./shared/house.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
let db: DB;
let app: FastifyInstance;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  log = [];
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "debug" },
    db,
    questions,
    version: "test",
    trialDays: 30,
    logStream: { write: (l: string) => void log.push(l) },
  }));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });

async function pair() {
  const personal = () => randomBytes(32).toString("base64url");
  const created = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = created.json() as { token: string; passphrase: string[] };
  const joined = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  return { a, b: (joined.json() as { token: string }).token };
}

type Round = { id: string; tasks: { id: string; key: string | null; text: string | null; byMe: boolean }[]; mine: HouseAssessment[] | null; partnerDone: boolean; partner: HouseAssessment[] | null; keepMine: boolean; keepPartner: boolean };
type View = { round: Round | null; kept: Round[] };
const view = async (t: string) => (await call("GET", "/api/house", t)).json() as View;
const OWN = "Katzenklo-geheim";
const all = (n: number, who: HouseAssessment["who"], feel: HouseAssessment["feel"] = null) => Array.from({ length: n }, () => ({ who, feel }));

describe("household estimate", () => {
  it("mirrors, measures gaps and picks what to talk about", () => {
    expect(mirror("me")).toBe("you");
    expect(mirror("ratherYou")).toBe("ratherMe");
    expect(gap("me", "you")).toBe(4);
    expect(gap("both", "none")).toBeNull();
    const mine: HouseAssessment[] = [{ who: "me", feel: null }, { who: "both", feel: "heavy" }, { who: "both", feel: null }, { who: "me", feel: "ok" }];
    const partner: HouseAssessment[] = [{ who: "you", feel: null }, { who: "both", feel: null }, { who: "both", feel: null }, { who: "ratherMe", feel: null }];
    expect(talkAbout(mine, partner)).toEqual([0, 1]);
  });

  it("hides the other estimate until both are done (A-02), then shows it in my words", async () => {
    const { a, b } = await pair();
    expect(await view(a)).toEqual({ round: null, kept: [] });
    const started = ((await call("POST", "/api/house", a)).json() as View).round!;
    expect(started.tasks.map((t) => t.key)).toEqual([...HOUSE_TASKS]);
    expect((await call("POST", "/api/house", b)).statusCode).toBe(409);
    // Own task, then the list is fixed for both.
    expect((await call("POST", "/api/house/tasks", b, { text: "x".repeat(81) })).statusCode).toBe(400);
    const withOwn = ((await call("POST", "/api/house/tasks", b, { text: OWN })).json() as View).round!;
    const n = withOwn.tasks.length;
    expect(n).toBe(HOUSE_TASKS.length + 1);
    expect((await view(a)).round!.tasks.at(-1)).toMatchObject({ key: null, text: OWN, byMe: false });

    for (const bad of [all(n - 1, "me"), [...all(n - 1, "me"), { who: "sometimes", feel: null }], [...all(n - 1, "me"), { who: "me", feel: "angry" }], "x"])
      expect((await call("PUT", "/api/house/estimate", a, { answers: bad })).statusCode).toBe(400);
    const mineA = all(n, "me", "heavy");
    expect(((await call("PUT", "/api/house/estimate", a, { answers: mineA })).json() as View).round).toMatchObject({ mine: mineA, partnerDone: false, partner: null });
    expect((await call("PUT", "/api/house/estimate", a, { answers: mineA })).statusCode).toBe(409);
    expect((await call("POST", "/api/house/tasks", b, { text: "Zu spät" })).statusCode).toBe(409);
    const bBefore = await call("GET", "/api/house", b);
    expect((bBefore.json() as View).round).toMatchObject({ mine: null, partnerDone: true, partner: null });
    expect(bBefore.body).not.toContain("heavy");

    const afterB = ((await call("PUT", "/api/house/estimate", b, { answers: all(n, "ratherMe") })).json() as View).round!;
    // Alex said "me" for everything: in Sam's words that is "you".
    expect(afterB.partner![0]).toEqual({ who: "you", feel: "heavy" });
    expect((await view(a)).round!.partner![0]).toEqual({ who: "ratherYou", feel: null });

    const rest = JSON.stringify(db.prepare("SELECT * FROM house_answer").all()) + JSON.stringify(db.prepare("SELECT * FROM house_task").all());
    expect(rest).not.toContain(OWN);
    expect(rest).not.toContain("heavy");
    expect(log.join("\n")).not.toContain(OWN);
    const exp = (await call("GET", "/api/export", b)).body;
    expect(exp).toContain(OWN);
    expect(exp).not.toContain("heavy");
  });

  it("a revealed round stays only if both keep it; either can delete", async () => {
    const { a, b } = await pair();
    const play = async () => {
      const n = ((await call("POST", "/api/house", a)).json() as View).round!.tasks.length;
      await call("PUT", "/api/house/estimate", a, { answers: all(n, "both") });
      await call("PUT", "/api/house/estimate", b, { answers: all(n, "both") });
    };
    await play();
    await call("PUT", "/api/house/keep", a, { keep: true });
    // Only one wants it: the next round deletes it.
    await play();
    expect((await view(a)).kept).toEqual([]);
    await call("PUT", "/api/house/keep", a, { keep: true });
    await call("PUT", "/api/house/keep", b, { keep: true });
    expect((await view(a)).round).toMatchObject({ keepMine: true, keepPartner: true });
    await call("POST", "/api/house", b);
    const v = await view(a);
    expect(v.kept).toHaveLength(1);
    expect(v.round).toMatchObject({ mine: null });
    // Either person deletes a kept round for both.
    await call("DELETE", `/api/house/${v.kept[0]!.id}`, b);
    expect((await view(a)).kept).toEqual([]);
  });

  it("unpairing deletes everything (F-42)", async () => {
    const { a, b } = await pair();
    await call("POST", "/api/house", a);
    await call("POST", "/api/house/tasks", b, { text: OWN });
    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    for (const t of ["house_round", "house_task", "house_answer"]) expect(db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).toEqual({ n: 0 });
  });
});
