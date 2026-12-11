// M27 (F-24): timeline, only dates and counts of what both share.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";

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

type Day = { id: string; title: string; date: string; agreed: boolean; proposedByMe: boolean };
const list = async (t: string) => ((await call("GET", "/api/days", t)).json() as { days: Day[] }).days;

async function answerToday(t: string) {
  const today = (await call("GET", "/api/today", t)).json() as { questionId: string };
  const q = questions.find((x) => x.id === today.questionId)!;
  const value = q.type === "text" ? { kind: "text", text: "GEHEIM" } : q.type === "choice" ? { kind: "choice", index: 1 } : { kind: "scale", value: 3 };
  expect((await call("PUT", "/api/today/answer", t, { value })).statusCode).toBe(200);
}

describe("story", () => {
  it("has the pairing day and counts only days both revealed, without content", async () => {
    const { a, b } = await pair();
    await answerToday(a);
    let s = (await call("GET", "/api/story", b)).json() as { pairedOn: string; revealed: number; milestones: { n: number; date: string }[] };
    expect(s.pairedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(s.revealed).toBe(0);
    expect(s.milestones).toEqual([]);
    await answerToday(b);
    const res = await call("GET", "/api/story", a);
    s = res.json() as typeof s;
    expect(s.revealed).toBe(1);
    expect(s.milestones).toEqual([{ n: 1, date: s.pairedOn }]);
    expect(res.body).not.toContain("GEHEIM");
  });
});
