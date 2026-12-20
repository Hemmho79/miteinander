// M24 (F-16): own questions. The other person's answer is in no answer of the server before
// both have answered (A-02); texts are encrypted and never logged; either person deletes for both;
// unpairing deletes everything (F-42).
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
    trialDays: 14,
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

type Q = { id: string; text: string; byMe: boolean; mine: string | null; partnerDone: boolean; partner: string | null };
const list = async (t: string) => ((await call("GET", "/api/own", t)).json() as { questions: Q[] }).questions;

const QUESTION = "Welcher Moment mit mir hat dich zuletzt überrascht?";
const ANSWER_A = "Antwort-von-Alex-geheim";
const ANSWER_B = "Antwort-von-Sam-geheim";

describe("own questions", () => {
  it("the other person's answer stays hidden until both answered (A-02); nothing in clear at rest or in the log", async () => {
    const { a, b } = await pair();
    const asked = (await call("POST", "/api/own", a, { text: `  ${QUESTION} ` })).json() as { questions: Q[] };
    const id = asked.questions[0]!.id;
    expect(asked.questions[0]).toMatchObject({ text: QUESTION, byMe: true, mine: null, partnerDone: false, partner: null });
    expect((await list(b))[0]).toMatchObject({ text: QUESTION, byMe: false });

    await call("PUT", `/api/own/${id}/answer`, a, { value: ANSWER_A });
    const bBefore = await call("GET", "/api/own", b);
    expect(bBefore.body).not.toContain(ANSWER_A);
    expect((bBefore.json() as { questions: Q[] }).questions[0]).toMatchObject({ mine: null, partnerDone: true, partner: null });
    expect(bBefore.headers["cache-control"]).toBe("no-store");
    // A sees only their own answer, and that B has not answered yet.
    expect((await list(a))[0]).toMatchObject({ mine: ANSWER_A, partnerDone: false, partner: null });

    const afterB = (await call("PUT", `/api/own/${id}/answer`, b, { value: ANSWER_B })).json() as { questions: Q[] };
    expect(afterB.questions[0]).toMatchObject({ mine: ANSWER_B, partner: ANSWER_A });
    expect((await list(a))[0]).toMatchObject({ mine: ANSWER_A, partner: ANSWER_B });
    // The data export has the own answer only.
    const exp = (await call("GET", "/api/export", b)).body;
    expect(exp).toContain(ANSWER_B);
    expect(exp).not.toContain(ANSWER_A);
    // Final once given.
    expect((await call("PUT", `/api/own/${id}/answer`, a, { value: "anders" })).statusCode).toBe(409);

    const rest = JSON.stringify(db.prepare("SELECT * FROM own_question").all()) + JSON.stringify(db.prepare("SELECT * FROM own_answer").all());
    for (const s of [QUESTION, ANSWER_A, ANSWER_B]) {
      expect(rest).not.toContain(s);
      expect(log.join("\n")).not.toContain(s);
    }
  });

  it("validates, limits open questions per person, and either person deletes for both", async () => {
    const { a, b } = await pair();
    for (const bad of ["", "   ", "x".repeat(281), 5]) expect((await call("POST", "/api/own", a, { text: bad as string })).statusCode).toBe(400);
    for (let i = 0; i < 3; i++) expect((await call("POST", "/api/own", a, { text: `Frage ${i}` })).statusCode).toBe(200);
    expect((await call("POST", "/api/own", a, { text: "Frage 4" })).statusCode).toBe(409);
    // B's own limit is separate.
    expect((await call("POST", "/api/own", b, { text: "Frage von Sam" })).statusCode).toBe(200);
    const [first] = await list(b);
    // The person asked can delete a question of the other ("lieber nicht"); it is gone for both.
    const qOfA = (await list(b)).find((q) => !q.byMe)!;
    expect((await call("DELETE", `/api/own/${qOfA.id}`, b)).statusCode).toBe(200);
    expect((await list(a)).map((q) => q.id)).not.toContain(qOfA.id);
    expect((await call("POST", "/api/own", a, { text: "Frage 4" })).statusCode).toBe(200);
    expect((await call("PUT", `/api/own/nope/answer`, a, { value: "x" })).statusCode).toBe(404);
    expect(first).toBeDefined();
  });

  it("a question of another couple is not reachable, and unpairing deletes everything (F-42)", async () => {
    const one = await pair();
    const two = await pair();
    const id = ((await call("POST", "/api/own", one.a, { text: QUESTION })).json() as { questions: Q[] }).questions[0]!.id;
    expect((await call("PUT", `/api/own/${id}/answer`, two.a, { value: "x" })).statusCode).toBe(404);
    expect((await call("DELETE", `/api/own/${id}`, two.a)).statusCode).toBe(404);
    await call("PUT", `/api/own/${id}/answer`, one.a, { value: ANSWER_A });
    expect((await call("DELETE", "/api/couple", one.b)).statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM own_question").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM own_answer").get()).toEqual({ n: 0 });
  });
});
