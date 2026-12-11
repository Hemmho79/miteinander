// M18c (F-94, F-30, F-31): date-match card of a heart day and "Euer Jahr in Herzen". Both need
// paid Plus and the consent of both; the server stores no content, only the consent. The year
// shows counts of revealed days only (A-02) and is open from 1 December on.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import type { YearStats } from "./shared/year.js";
import { monthDone, topKind, yearOpen } from "./shared/year.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");
const DAY = 86_400_000;

let db: DB;
let app: FastifyInstance;
let clock: number;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  log = [];
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "debug" },
    db,
    questions,
    version: "test",
    now: () => clock,
    trialDays: 14,
    logStream: { write: (l: string) => void log.push(l) },
  }));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, token: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });

function license(owner: string) {
  const row = db.prepare("SELECT claim_hash FROM member WHERE claim_hash IS NOT NULL ORDER BY rowid DESC LIMIT 1").get() as { claim_hash: string };
  expect(row).toBeTruthy();
  db.prepare("INSERT INTO license (id, owner_claim, source, plan, status, period_end, created_at, updated_at) VALUES (?, ?, 'fake', 'year', 'active', ?, ?, ?)").run(
    randomBytes(8).toString("hex"),
    row.claim_hash,
    clock + 400 * DAY,
    clock,
    clock,
  );
  return owner;
}

async function pair(paid = true) {
  const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  const b = (j.json() as { token: string }).token;
  if (paid) {
    await call("POST", "/api/plus/claim", a, { claim: randomBytes(24).toString("base64url") });
    license(a);
  }
  return { a, b };
}

const SETTINGS = { region: "DE-BY", workdays: [1, 2, 3, 4, 5], halfDays: false };

/** A plan with two heart days in November 2026; the first gets the agreed kind "date". */
async function hearts(a: string, b: string) {
  const id = ((await call("POST", "/api/vacation", a, { from: "2026-11", to: "2026-12" })).json() as { id: string }).id;
  for (const t of [a, b]) {
    await call("PUT", `/api/vacation/${id}/mine`, t, { settings: SETTINGS, wishes: ["2026-11-20", "2026-11-21", "2026-12-24"] });
    await call("PUT", `/api/vacation/${id}/submit`, t, { submitted: true });
  }
  await call("PUT", `/api/vacation/${id}/kind`, a, { day: "2026-11-20", kind: "date" });
  await call("PUT", `/api/vacation/${id}/kind`, b, { day: "2026-11-20", kind: "date" });
  return id;
}

const cards = (t: string, path: string, payload: object) => call("POST", `/api/cards/${path}`, t, payload);

describe("date-match card (F-94, F-30, F-31)", () => {
  it("needs an agreed kind, paid Plus and both, and lapses when the day changes", async () => {
    const { a, b } = await pair();
    const id = await hearts(a, b);
    const subject = `match:${id}:2026-11-20`;
    // A heart without an agreed kind cannot be shared.
    expect((await cards(a, "request", { subject: `match:${id}:2026-11-21` })).statusCode).toBe(404);
    expect((await cards(a, "request", { subject: "match:x:2026-11-20" })).statusCode).toBe(404);
    expect((await cards(a, "request", { subject: "day:2026-11-20" })).statusCode).toBe(400);

    expect((await cards(a, "request", { subject })).json()).toEqual({ subject, status: "pending", mine: true });
    expect((await cards(a, "export", { subject })).statusCode).toBe(409);
    expect((await cards(a, "decide", { subject, approve: true })).statusCode).toBe(409);
    expect((await cards(b, "decide", { subject, approve: true })).json()).toEqual({ subject, status: "approved", mine: false });
    expect((await cards(b, "export", { subject })).statusCode).toBe(200);
    expect((await call("GET", "/api/cards", b)).json()).toEqual([{ subject, status: "approved", mine: false }]);

    // Changing the kind removes the consent: the card would show something else.
    await call("PUT", `/api/vacation/${id}/kind`, b, { day: "2026-11-20", kind: "trip" });
    expect((await cards(a, "export", { subject })).statusCode).toBe(404);
    expect((await call("GET", "/api/cards", a)).json()).toEqual([]);
  });

  it("revoking is final; declining and revoking work without Plus", async () => {
    const { a, b } = await pair();
    const id = await hearts(a, b);
    const subject = `match:${id}:2026-11-20`;
    await cards(a, "request", { subject });
    // Plus ends: agreeing needs it, declining does not.
    db.prepare("DELETE FROM license").run();
    expect((await cards(b, "decide", { subject, approve: true })).statusCode).toBe(402);
    expect((await cards(b, "decide", { subject, approve: false })).json()).toMatchObject({ status: "declined" });
    expect((await cards(a, "revoke", { subject })).json()).toMatchObject({ status: "declined" });
    expect((await cards(a, "request", { subject })).statusCode).toBe(402);
  });

  it("deleting the plan or unpairing removes the consent", async () => {
    const { a, b } = await pair();
    const id = await hearts(a, b);
    await cards(a, "request", { subject: `match:${id}:2026-11-20` });
    await call("DELETE", `/api/vacation/${id}`, b);
    expect(db.prepare("SELECT COUNT(*) AS n FROM card_share").get()).toEqual({ n: 0 });
    const id2 = await hearts(a, b);
    await cards(a, "request", { subject: `match:${id2}:2026-11-20` });
    expect((await call("DELETE", "/api/couple", b)).statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM card_share").get()).toEqual({ n: 0 });
  });
});

describe("Euer Jahr in Herzen (F-94)", () => {
  async function answerToday(t: string, text: string) {
    const today = (await call("GET", "/api/today", t)).json() as { questionId: string };
    const q = questions.find((x) => x.id === today.questionId)!;
    const value = q.type === "text" ? { kind: "text", text } : q.type === "choice" ? { kind: "choice", index: 1 } : { kind: "scale", value: 3 };
    await call("PUT", "/api/today/answer", t, { value });
  }

  it("counts revealed days and past heart days, never content or a one-sided answer", async () => {
    const { a, b } = await pair();
    await hearts(a, b);
    await answerToday(a, "GEHEIMA");
    await answerToday(b, "GEHEIMB");
    clock += DAY;
    await answerToday(a, "NUREINE");
    const res = await call("GET", "/api/year", b);
    const years = (res.json() as { years: YearStats[] }).years;
    // 24 December is still ahead: it does not count yet. Only one revealed day.
    expect(years).toEqual([{ year: 2026, questions: 1, hearts: 2, kinds: { trip: 0, outing: 0, date: 1 }, topKind: "date", checkins: 0, ownQuestions: 0, houseRounds: 0 }]);
    expect(res.body).not.toMatch(/GEHEIM|NUREINE|2026-11/);
    expect(log.join("\n")).not.toMatch(/GEHEIM|NUREINE/);
  });

  it("the current year opens on 1 December; sharing it needs both", async () => {
    clock = Date.UTC(2026, 10, 25, 10);
    const { a, b } = await pair();
    await hearts(a, b);
    expect((await call("GET", "/api/year", a)).json()).toEqual({ years: [] });
    expect((await cards(a, "request", { subject: "year:2026" })).statusCode).toBe(404);
    clock = Date.UTC(2026, 11, 1, 10);
    expect(((await call("GET", "/api/year", a)).json() as { years: YearStats[] }).years.map((y) => y.year)).toEqual([2026]);
    expect((await cards(a, "request", { subject: "year:2026" })).json()).toMatchObject({ status: "pending" });
    expect((await cards(b, "decide", { subject: "year:2026", approve: true })).json()).toMatchObject({ status: "approved" });
    expect((await cards(a, "export", { subject: "year:2026" })).statusCode).toBe(200);
  });

  it("monthly review (F-33): completed months only, only what both did, never content", async () => {
    clock = Date.UTC(2026, 10, 30, 10);
    const { a, b } = await pair();
    await hearts(a, b);
    await answerToday(a, "GEHEIMA");
    await answerToday(b, "GEHEIMB");
    // An own question both answered; another one only its author answered.
    const own = async (t: string, text: string) => ((await call("POST", "/api/own", t, { text })).json() as { questions: { id: string }[] }).questions.at(-1)!.id;
    const q1 = await own(a, "Frage-geheim-1");
    await call("PUT", `/api/own/${q1}/answer`, a, { value: "Antwort-geheim" });
    await call("PUT", `/api/own/${q1}/answer`, b, { value: "Antwort-geheim" });
    const q2 = await own(a, "Frage-geheim-2");
    await call("PUT", `/api/own/${q2}/answer`, a, { value: "Antwort-geheim" });
    expect((await call("GET", "/api/months", a)).json()).toEqual({ months: [] });
    clock = Date.UTC(2026, 11, 1, 10);
    const res = await call("GET", "/api/months", b);
    expect(res.json()).toEqual({ months: [{ month: "2026-11", questions: 1, hearts: 2, checkins: 0, ownQuestions: 1, houseRounds: 0 }] });
    expect(res.body).not.toMatch(/geheim|GEHEIM/);
  });

  it("rules for the top kind and the opening date", () => {
    expect(topKind({ trip: 2, outing: 2, date: 1 })).toBeNull();
    expect(topKind({ trip: 0, outing: 0, date: 0 })).toBeNull();
    expect(topKind({ trip: 3, outing: 1, date: 0 })).toBe("trip");
    expect(yearOpen(2026, "2026-11-30")).toBe(false);
    expect(yearOpen(2026, "2026-12-01")).toBe(true);
    expect(yearOpen(2025, "2026-01-01")).toBe(true);
    expect(yearOpen(2027, "2026-12-31")).toBe(false);
    expect(monthDone("2026-11", "2026-12-01")).toBe(true);
    expect(monthDone("2026-12", "2026-12-31")).toBe(false);
  });
});
