// M18a (F-94): the first question as invitation. The invited person answers before joining; the
// answer reaches the server only with the join, and nobody sees the other answer before both (A-02).
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import type { MetricsService } from "./metrics.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");

let db: DB;
let app: FastifyInstance;
let metrics: MetricsService;
let clock: number;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  log = [];
  ({ app, metrics } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "debug" },
    db,
    questions,
    version: "test",
    now: () => clock,
    logStream: { write: (l: string) => void log.push(l) },
  }));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "POST" | "PUT", url: string, token: string | null, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: token ? { authorization: `Bearer ${token}` } : {} });

interface Today {
  date: string;
  questionId: string;
  variant: string;
}

function valueFor(questionId: string, marker: string) {
  const q = questions.find((x) => x.id === questionId)!;
  if (q.type === "text") return { kind: "text", text: marker };
  if (q.type === "choice") return { kind: "choice", index: 1 };
  return { kind: "scale", value: 4 };
}

async function invite() {
  const created = await call("POST", "/api/pair/create", null, { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() });
  const { token, passphrase } = created.json() as { token: string; passphrase: string[] };
  return { a: token, phrase: passphrase.join(" ") };
}

async function preview(phrase: string): Promise<{ creatorName: string; today: Today } & Record<string, unknown>> {
  const res = await call("POST", "/api/pair/preview", null, { passphrase: phrase });
  expect(res.statusCode).toBe(200);
  return res.json();
}

const join = (phrase: string, first?: unknown) => call("POST", "/api/pair/join", null, { passphrase: phrase, name: "Sam", personalAuth: personal(), first });

describe("first question as invitation (F-94, A-02)", () => {
  it("the preview names today's question, never whether or what the inviting person answered", async () => {
    const { a, phrase } = await invite();
    const before = await preview(phrase);
    const own = (await call("GET", "/api/today", a)).json() as Today;
    expect(before.today).toEqual({ date: own.date, questionId: own.questionId, variant: own.variant });
    expect((await call("PUT", "/api/today/answer", a, { value: valueFor(own.questionId, "ALEXSECRET") })).statusCode).toBe(200);
    const after = await preview(phrase);
    expect(after).toEqual(before);
    expect(JSON.stringify(after)).not.toContain("ALEXSECRET");
    expect(Object.keys(after).sort()).toEqual(["creatorName", "expiresAt", "today"]);
  });

  it("an answer before joining stays hidden from the other person until both answered", async () => {
    const { a, phrase } = await invite();
    const { today } = await preview(phrase);
    const res = await join(phrase, { date: today.date, questionId: today.questionId, value: valueFor(today.questionId, "SAMSECRET") });
    expect(res.statusCode).toBe(200);
    const body = res.json() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["first", "token"]);
    expect(body["first"]).toBe("saved");
    const b = body["token"] as string;

    const mine = (await call("GET", "/api/today", b)).json() as { mine: unknown; partner: unknown; revealed: boolean };
    expect(mine.mine).toEqual(valueFor(today.questionId, "SAMSECRET"));
    expect(mine.revealed).toBe(false);
    const theirs = await call("GET", "/api/today", a);
    expect(theirs.json()).toMatchObject({ partnerAnswered: true, partner: null, revealed: false });
    expect(theirs.body).not.toContain("SAMSECRET");

    const done = (await call("PUT", "/api/today/answer", a, { value: valueFor(today.questionId, "ALEXSECRET") })).json();
    expect(done).toMatchObject({ revealed: true, partner: valueFor(today.questionId, "SAMSECRET") });
    expect(log.join("\n")).not.toMatch(/SAMSECRET|ALEXSECRET/);
  });

  it("if the inviting person answered already, joining with an answer reveals both, but the join reply holds no answer", async () => {
    const { a, phrase } = await invite();
    const { today } = await preview(phrase);
    await call("PUT", "/api/today/answer", a, { value: valueFor(today.questionId, "ALEXSECRET") });
    const res = await join(phrase, { date: today.date, questionId: today.questionId, value: valueFor(today.questionId, "SAMSECRET") });
    expect(res.body).not.toContain("ALEXSECRET");
    const b = (res.json() as { token: string }).token;
    expect((await call("GET", "/api/today", b)).json()).toMatchObject({ revealed: true, partner: valueFor(today.questionId, "ALEXSECRET") });
    expect((await call("GET", "/api/today", a)).json()).toMatchObject({ revealed: true, partner: valueFor(today.questionId, "SAMSECRET") });
  });

  it("an answer to yesterday's or another question is not stored; joining still works", async () => {
    const { a, phrase } = await invite();
    const { today } = await preview(phrase);
    const other = questions.find((q) => q.id !== today.questionId)!;
    const res = await join(phrase, { date: today.date, questionId: other.id, value: valueFor(other.id, "SAMSECRET") });
    expect(res.json()).toMatchObject({ first: "stale" });
    expect(db.prepare("SELECT COUNT(*) AS n FROM answer").get()).toEqual({ n: 0 });
    expect((await call("GET", "/api/today", a)).json()).toMatchObject({ partnerAnswered: false });

    const second = await invite();
    const t2 = (await preview(second.phrase)).today;
    clock += 24 * 3_600_000; // midnight passed while the person was answering
    const late = await join(second.phrase, { date: t2.date, questionId: t2.questionId, value: valueFor(t2.questionId, "X") });
    expect(late.json()).toMatchObject({ first: "stale" });
  });

  it("a malformed first answer is refused and keeps the seat free; without one nothing changes", async () => {
    const { phrase } = await invite();
    expect((await join(phrase, { date: "today", questionId: "q", value: 1 })).json()).toEqual({ error: "invalid_answer" });
    expect((await join(phrase, "text")).statusCode).toBe(400);
    const ok = await join(phrase);
    expect(Object.keys(ok.json() as object)).toEqual(["token"]);
  });

  it("counts couples that started with the first question, only in aggregate (F-64)", async () => {
    for (let i = 0; i < 3; i++) {
      const { a, phrase } = await invite();
      const { today } = await preview(phrase);
      const first = i < 2 ? { date: today.date, questionId: today.questionId, value: valueFor(today.questionId, "X") } : undefined;
      const b = ((await join(phrase, first)).json() as { token: string }).token;
      for (const t of [a, b]) await call("PUT", "/api/metrics", t, { enabled: true });
      clock += 1000;
    }
    expect(metrics.compute().invite).toEqual({ couples: 3, hits: 2 });
    clock += 31 * 24 * 3_600_000;
    expect(metrics.compute().invite).toEqual({ couples: 0, hits: 0 });
  });
});
