// M18f (A-12, F-61): the review tool. Sign-in only by a one-time link from the server command,
// sessions in a cookie, decisions that can never break the catalogue, an export for
// content:import, and nothing of the texts in the log.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { loadIdeas } from "./ideas.js";
import { applyEdit, ReviewService, validEdit, type Entry } from "./review.js";

const root = path.resolve(__dirname, "../..");
const questions = loadQuestions(path.join(root, "content/questions.json"));
const ideas = loadIdeas(path.join(root, "content/ideas.json"));
const quiz = (JSON.parse(readFileSync(path.join(root, "content/quiz.json"), "utf8")) as { questions: Entry[] }).questions;
const MIN = 60_000;

let db: DB;
let app: FastifyInstance;
let clock: number;
let log: string[];
let hashKey: Buffer;
let review: ReviewService;

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 9, 10, 0, 0);
  log = [];
  hashKey = randomBytes(32);
  ({ app } = await buildApp({
    cfg: { hashKey, dataKey: randomBytes(32), logLevel: "debug" },
    db,
    questions,
    ideas,
    quiz,
    version: "test",
    now: () => clock,
    publicUrl: "https://example.test",
    logStream: { write: (l: string) => void log.push(l) },
  }));
  // The server command uses the same database and key.
  review = new ReviewService(db, hashKey, { questions: [], quiz: [], ideas: [] }, () => clock);
});
afterEach(async () => {
  await app.close();
  db.close();
});

async function signIn(): Promise<string> {
  const code = review.createLink();
  const r = await app.inject({ method: "POST", url: "/api/review/login", payload: { code } });
  expect(r.statusCode).toBe(200);
  const set = String(r.headers["set-cookie"]);
  expect(set).toMatch(/HttpOnly/);
  expect(set).toMatch(/SameSite=Strict/);
  expect(set).toMatch(/Path=\/api\/review/);
  expect(set).toMatch(/Secure/);
  return set.split(";")[0]!;
}

describe("sign-in", () => {
  it("only with a link from the server command, once, for 15 minutes", async () => {
    expect((await app.inject({ method: "GET", url: "/api/review/counts" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/review/items/questions", headers: { cookie: "mt_review=guess" } })).statusCode).toBe(401);
    const code = review.createLink();
    expect((await app.inject({ method: "POST", url: "/api/review/login", payload: { code } })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/api/review/login", payload: { code } })).statusCode).toBe(401);
    const late = review.createLink();
    clock += 16 * MIN;
    expect((await app.inject({ method: "POST", url: "/api/review/login", payload: { code: late } })).statusCode).toBe(401);
    // Only hashes are stored.
    const stored = JSON.stringify(db.prepare("SELECT * FROM review_login").all()) + JSON.stringify(db.prepare("SELECT * FROM review_session").all());
    expect(stored).not.toContain(code);
    expect(stored).not.toContain(late);
  });

  it("wrong codes are limited per address", async () => {
    for (let i = 0; i < 10; i++) expect((await app.inject({ method: "POST", url: "/api/review/login", payload: { code: "x".repeat(32) } })).statusCode).toBe(401);
    const code = review.createLink();
    expect((await app.inject({ method: "POST", url: "/api/review/login", payload: { code } })).statusCode).toBe(429);
  });

  it("the session ends after 30 days, on logout and with the server command", async () => {
    let cookie = await signIn();
    expect((await app.inject({ method: "GET", url: "/api/review/session", headers: { cookie } })).json()).toEqual({ signedIn: true });
    await app.inject({ method: "POST", url: "/api/review/logout", headers: { cookie } });
    expect((await app.inject({ method: "GET", url: "/api/review/counts", headers: { cookie } })).statusCode).toBe(401);
    cookie = await signIn();
    expect(review.signOutAll()).toBe(1);
    expect((await app.inject({ method: "GET", url: "/api/review/counts", headers: { cookie } })).statusCode).toBe(401);
    cookie = await signIn();
    clock += 31 * 86_400_000;
    expect((await app.inject({ method: "GET", url: "/api/review/counts", headers: { cookie } })).statusCode).toBe(401);
  });

  it("a couple's device token is no review session", async () => {
    const r = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: randomBytes(32).toString("base64url") } });
    const token = (r.json() as { token: string }).token;
    expect(token).toBeTruthy();
    expect((await app.inject({ method: "GET", url: "/api/review/counts", headers: { authorization: `Bearer ${token}`, cookie: `mt_review=${token}` } })).statusCode).toBe(401);
  });
});

describe("decisions", () => {
  it("lists all three catalogues with groups and counts", async () => {
    const cookie = await signIn();
    const counts = (await app.inject({ method: "GET", url: "/api/review/counts", headers: { cookie } })).json();
    expect(counts.questions.total).toBe(questions.length);
    expect(counts.quiz.total).toBe(quiz.length);
    expect(counts.ideas.total).toBe(ideas.length);
    const items = (await app.inject({ method: "GET", url: "/api/review/items/questions", headers: { cookie } })).json() as { id: string; group: string }[];
    expect(items.find((i) => i.id === "adv0001")?.group).toBe("season:advent");
    expect(items.find((i) => i.id === "q0001")?.group).toBe("base");
    expect((await app.inject({ method: "GET", url: "/api/review/items/other", headers: { cookie } })).statusCode).toBe(404);
  });

  it("approve, change and discard; a change keeps the structure; undo", async () => {
    const cookie = await signIn();
    const put = (payload: object) => app.inject({ method: "PUT", url: "/api/review/decision", headers: { cookie }, payload });
    expect((await put({ catalogue: "questions", id: "q0001", decision: "approved" })).statusCode).toBe(200);
    const edited = await put({ catalogue: "quiz", id: quiz[0]!.id, decision: "edited", edit: { de: { text: "Neue Fassung GEHEIM-TEXT" } }, note: "Ton weicher GEHEIM-NOTIZ" });
    expect(edited.statusCode).toBe(200);
    expect(edited.json().item.decision).toMatchObject({ decision: "edited", note: "Ton weicher GEHEIM-NOTIZ" });
    expect((await put({ catalogue: "ideas", id: ideas[0]!.id, decision: "retired" })).statusCode).toBe(200);
    // Edits that would break the catalogue are refused.
    const choice = questions.find((q) => q.type === "choice")!;
    for (const bad of [
      { catalogue: "questions", id: "q0001", decision: "edited", edit: { id: "x" } },
      { catalogue: "questions", id: "q0001", decision: "edited", edit: { de: { text: "" } } },
      { catalogue: "questions", id: "q0001", decision: "edited", edit: { de: { other: "x" } } },
      { catalogue: "questions", id: choice.id, decision: "edited", edit: { de: { options: ["nur eine"] } } },
      { catalogue: "questions", id: "q0001", decision: "edited" },
      { catalogue: "questions", id: "q0001", decision: "approved", edit: { de: { text: "x" } } },
      { catalogue: "questions", id: "q0001", decision: "maybe" },
      { catalogue: "questions", id: "q0001", decision: "approved", note: "x".repeat(1001) },
    ])
      expect((await put(bad)).statusCode).toBe(400);
    expect((await put({ catalogue: "questions", id: "nope", decision: "approved" })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/api/review/counts", headers: { cookie } })).json().questions.decided).toBe(1);
    await app.inject({ method: "DELETE", url: "/api/review/decision", headers: { cookie }, payload: { catalogue: "questions", id: "q0001" } });
    expect((await app.inject({ method: "GET", url: "/api/review/counts", headers: { cookie } })).json().questions.decided).toBe(0);
    expect(log.join("\n")).not.toMatch(/GEHEIM/);
  });

  it("exports what the catalogue does not hold yet; the file is an attachment", async () => {
    const cookie = await signIn();
    const put = (payload: object) => app.inject({ method: "PUT", url: "/api/review/decision", headers: { cookie }, payload });
    await put({ catalogue: "questions", id: "q0002", decision: "approved", note: "passt" });
    await put({ catalogue: "quiz", id: quiz[1]!.id, decision: "edited", edit: { en: { text: "New wording" } } });
    const r = await app.inject({ method: "GET", url: "/api/review/export", headers: { cookie } });
    expect(r.headers["content-disposition"]).toMatch(/attachment; filename="review-2026-12-09.json"/);
    expect(r.json()).toEqual({
      kind: "miteinander-review",
      version: 1,
      exportedAt: "2026-12-09T10:00:00.000Z",
      questions: [{ id: "q0002", decision: "approved", note: "passt" }],
      quiz: [{ id: quiz[1]!.id, decision: "edited", edit: { en: { text: "New wording" } } }],
      ideas: [],
    });
    expect(log.join("\n")).not.toMatch(/New wording|passt/);
  });
});

describe("edits", () => {
  it("apply only to text parts and keep everything else", () => {
    const q = questions.find((x) => x.type === "choice")! as unknown as Entry;
    const opts = (q["de"] as { options: string[] }).options;
    const edit = { de: { options: opts.map((o, i) => (i === 0 ? "Erste neu" : o)) } };
    expect(validEdit(q, edit)).toBe(true);
    const out = applyEdit(q, edit);
    expect((out["de"] as { options: string[] }).options[0]).toBe("Erste neu");
    expect((out["de"] as { text: string }).text).toBe((q["de"] as { text: string }).text);
    expect(out["type"]).toBe(q["type"]);
    expect(validEdit(q, { type: "text" })).toBe(false);
    expect(validEdit(q, { de: { text: 3 } })).toBe(false);
  });
});

describe("done", () => {
  it("a decision counts as done once the catalogue holds it", () => {
    const entry = { ...(questions[0] as unknown as Entry), status: "approved" };
    const s = new ReviewService(db, hashKey, { questions: [entry], quiz: [], ideas: [] }, () => clock);
    s.decide("questions", entry.id, "approved", undefined, undefined);
    expect(s.items("questions")[0]!.done).toBe(true);
    expect(s.export().questions).toEqual([]);
    s.decide("questions", entry.id, "edited", { de: { text: "Anders" } }, undefined);
    expect(s.items("questions")[0]!.done).toBe(false);
  });
});
