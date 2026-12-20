// M10: data-minimal evaluation (F-64) and reports (F-62). Off until a person agrees; a couple
// counts only when both agreed; only daily totals are kept, nothing below ten couples; reports
// carry a question and a fixed reason, nothing else.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { supportEmail } from "./config.js";
import { openDb, type DB } from "./db.js";
import type { MetricsService } from "./metrics.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let db: DB;
let app: FastifyInstance;
let metrics: MetricsService;
let clock: number;

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  ({ app, metrics } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
    db,
    questions,
    version: "test",
    now: () => clock,
    logger: false,
    trialDays: 3650,
    supportEmail: "hilfe@example.org",
  }));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, token?: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: token ? { authorization: `Bearer ${token}` } : {} });

async function pair(agree: [boolean, boolean] = [true, true]) {
  const c = await call("POST", "/api/pair/create", undefined, { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await call("POST", "/api/pair/join", undefined, { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() });
  const b = (j.json() as { token: string }).token;
  if (agree[0]) await call("PUT", "/api/metrics", a, { enabled: true });
  if (agree[1]) await call("PUT", "/api/metrics", b, { enabled: true });
  return { a, b };
}

async function answer(t: string) {
  const today = (await call("GET", "/api/today", t)).json() as { questionId: string };
  const q = questions.find((x) => x.id === today.questionId)!;
  const value = q.type === "text" ? { kind: "text", text: "x" } : q.type === "choice" ? { kind: "choice", index: 1 } : { kind: "scale", value: 3 };
  expect((await call("PUT", "/api/today/answer", t, { value })).statusCode).toBe(200);
}

const stored = () => db.prepare("SELECT name, couples, hits FROM metric_day ORDER BY name").all();

describe("evaluation (F-64)", () => {
  it("is off until the person agrees, logs the consent and does not show the other person's choice", async () => {
    const { a, b } = await pair([false, false]);
    expect((await call("GET", "/api/metrics", a)).json()).toEqual({ enabled: false });
    expect((await call("PUT", "/api/metrics", a, { enabled: "yes" })).statusCode).toBe(400);
    expect((await call("PUT", "/api/metrics", a, { enabled: true })).json()).toEqual({ enabled: true });
    expect((await call("GET", "/api/metrics", b)).json()).toEqual({ enabled: false });
    expect(db.prepare("SELECT step, granted FROM consent_log WHERE step = 'metrics'").all()).toEqual([{ step: "metrics", granted: 1 }]);
    expect(((await call("GET", "/api/export", a)).json() as { metrics: unknown }).metrics).toEqual({ enabled: true });
  });

  it("counts a couple only when both agreed, and keeps no figures for fewer than ten couples", async () => {
    await pair([true, false]);
    await pair([true, true]);
    clock += 49 * HOUR;
    metrics.snapshot();
    expect(stored()).toEqual([
      { name: "activation", couples: 1, hits: null },
      { name: "habit", couples: 0, hits: null },
      { name: "invite", couples: 1, hits: null },
      { name: "paying", couples: 0, hits: null },
      { name: "sharing", couples: 1, hits: null },
    ]);
  });

  it("activation: both answered within 48 hours after pairing", async () => {
    const pairs = [];
    for (let i = 0; i < 10; i++) pairs.push(await pair());
    for (const p of pairs.slice(0, 6)) {
      await answer(p.a);
      await answer(p.b);
    }
    await answer(pairs[6]!.a); // only one person
    clock += 50 * HOUR;
    await answer(pairs[7]!.a); // too late
    await answer(pairs[7]!.b);
    expect(metrics.compute().activation).toEqual({ couples: 10, hits: 6 });
    metrics.snapshot();
    expect(stored()).toContainEqual({ name: "activation", couples: 10, hits: 6 });
  });

  it("habit: at least three revealed days in the last week, from week four", async () => {
    const { a, b } = await pair();
    const other = await pair();
    clock += 26 * DAY;
    for (let d = 0; d < 3; d++) {
      await answer(a);
      await answer(b);
      await answer(other.a);
      clock += DAY;
    }
    // Day 29: the first couple revealed three days, the other none.
    expect(metrics.compute().habit).toEqual({ couples: 2, hits: 1 });
    clock += 7 * DAY;
    expect(metrics.compute().habit).toEqual({ couples: 2, hits: 0 });
  });

  it("paying: a running license after 60 days counts, the trial does not", async () => {
    const { a } = await pair();
    await pair();
    const claim = randomBytes(24).toString("base64url");
    await call("POST", "/api/plus/claim", a, { claim });
    const { claim_hash } = db.prepare("SELECT claim_hash FROM member WHERE claim_hash IS NOT NULL").get() as { claim_hash: string };
    db.prepare("INSERT INTO license (id, owner_claim, source, plan, status, period_end, created_at, updated_at) VALUES ('l1', ?, 'fake', 'year', 'active', ?, ?, ?)").run(
      claim_hash,
      clock + 400 * DAY,
      clock,
      clock,
    );
    clock += 59 * DAY;
    expect(metrics.compute().paying).toEqual({ couples: 0, hits: 0 });
    clock += 2 * DAY;
    expect(metrics.compute().paying).toEqual({ couples: 2, hits: 1 });
  });

  it("revoking or unpairing stops the counting; stored totals hold no couple or person", async () => {
    const { a } = await pair();
    const other = await pair();
    clock += 49 * HOUR;
    expect(metrics.compute().activation.couples).toBe(2);
    await call("PUT", "/api/metrics", a, { enabled: false });
    expect(metrics.compute().activation.couples).toBe(1);
    await call("DELETE", "/api/couple", other.a);
    expect(metrics.compute().activation.couples).toBe(0);
    metrics.snapshot();
    const cols = (db.prepare("PRAGMA table_info(metric_day)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(["day", "name", "couples", "hits"]);
  });
});

describe("wording variants (F-60)", () => {
  it("counts per variant how many couples got the question and how many both answered, from ten couples on", async () => {
    await app.close();
    db.close();
    db = openDb(":memory:");
    const abQ = { ...questions.find((q) => q.type === "text")!, id: "ab1", status: "approved", ab: { de: { text: "Andere Fassung" }, en: { text: "Other wording" } } };
    ({ app, metrics } = await buildApp({
      cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
      db,
      questions: [abQ] as typeof questions,
      version: "test",
      now: () => clock,
      logger: false,
      trialDays: 3650,
    }));
    const pairs = [];
    for (let i = 0; i < 12; i++) pairs.push(await pair());
    await pair([true, false]); // does not count
    for (const p of pairs.slice(0, 7)) {
      await call("PUT", "/api/today/answer", p.a, { value: { kind: "text", text: "x" } });
      await call("PUT", "/api/today/answer", p.b, { value: { kind: "text", text: "y" } });
    }
    for (const p of pairs.slice(7)) await call("GET", "/api/today", p.a);
    const ab = metrics.computeAb();
    const total = Object.values(ab).reduce((n, r) => n + r.couples, 0);
    const hits = Object.values(ab).reduce((n, r) => n + r.hits, 0);
    expect(total).toBe(12);
    expect(hits).toBe(7);
    expect(Object.keys(ab).every((k) => /^ab:ab1:[ab]$/.test(k))).toBe(true);
    metrics.snapshot();
    // Each variant has fewer than ten couples here: counted, but no figure kept.
    const rows = db.prepare("SELECT name, couples, hits FROM metric_day WHERE name LIKE 'ab:%'").all() as { couples: number; hits: number | null }[];
    for (const r of rows) expect(r.hits === null).toBe(r.couples < 10);
  });
});

describe("reports (F-62)", () => {
  it("takes a known question and a fixed reason, once per person, without who reported", async () => {
    const { a, b } = await pair([false, false]);
    const q = questions[0]!.id;
    expect((await call("POST", "/api/report", a, { questionId: "nope", reason: "hurtful" })).statusCode).toBe(400);
    expect((await call("POST", "/api/report", a, { questionId: q, reason: "violence" })).statusCode).toBe(400);
    expect((await call("POST", "/api/report", a, { questionId: q, reason: "my own words" })).statusCode).toBe(400);
    expect((await call("POST", "/api/report", undefined, { questionId: q, reason: "hurtful" })).statusCode).toBe(401);
    expect((await call("POST", "/api/report", a, { questionId: q, reason: "hurtful" })).statusCode).toBe(200);
    expect((await call("POST", "/api/report", a, { questionId: q, reason: "mistake" })).statusCode).toBe(200);
    expect((await call("POST", "/api/report", b, { questionId: q, reason: "mistake" })).statusCode).toBe(200);
    expect(metrics.reports()).toEqual([{ question_id: q, reason: "hurtful", n: 1, last: "2026-12-07" }, { question_id: q, reason: "mistake", n: 1, last: "2026-12-07" }]);
    const cols = (db.prepare("PRAGMA table_info(report)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(["id", "question_id", "reason", "day", "dedupe"]);
    // Unpairing keeps the reports: they belong to the question, not to the couple.
    await call("DELETE", "/api/couple", a);
    expect(metrics.reports()).toHaveLength(2);
  });

  it("names the support address only when one is configured and valid", async () => {
    expect(((await call("GET", "/api/health")).json() as { support: string | null }).support).toBe("hilfe@example.org");
    expect(supportEmail(" team@example.org ")).toBe("team@example.org");
    for (const bad of [undefined, "", "no-at-sign", "a@b", "x@y.de<script>", "a b@c.de"]) expect(supportEmail(bad)).toBeNull();
  });
});
