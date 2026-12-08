// M11: share card consent (F-30, F-31). Only revealed days both answered; both must agree;
// revoking blocks further exports at once and for good; only with paid Plus, not in the trial;
// unpairing removes everything; no content in any share answer.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");
const DAY = 86_400_000;

let db: DB;
let app: FastifyInstance;
let clock: number;

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
    db,
    questions,
    version: "test",
    now: () => clock,
    logger: false,
    trialDays: 14,
  }));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, token: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });

async function pair(paid = true) {
  const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  const b = (j.json() as { token: string }).token;
  if (paid) {
    await call("POST", "/api/plus/claim", a, { claim: randomBytes(24).toString("base64url") });
    const row = db.prepare("SELECT claim_hash FROM member WHERE claim_hash IS NOT NULL ORDER BY rowid DESC LIMIT 1").get() as { claim_hash: string };
    db.prepare("INSERT INTO license (id, owner_claim, source, plan, status, period_end, created_at, updated_at) VALUES (?, ?, 'fake', 'year', 'active', ?, ?, ?)").run(
      randomBytes(8).toString("hex"),
      row.claim_hash,
      clock + 400 * DAY,
      clock,
      clock,
    );
  }
  return { a, b };
}

async function answer(t: string, text = "Unsere geheime Antwort") {
  const today = (await call("GET", "/api/today", t)).json() as { questionId: string; date: string };
  const q = questions.find((x) => x.id === today.questionId)!;
  const value = q.type === "text" ? { kind: "text", text } : q.type === "choice" ? { kind: "choice", index: 1 } : { kind: "scale", value: 3 };
  expect((await call("PUT", "/api/today/answer", t, { value })).statusCode).toBe(200);
  return today.date;
}

describe("share card consent", () => {
  it("needs a revealed day both answered, then both agree before any export", async () => {
    const { a, b } = await pair();
    const date = await answer(a);
    // Only one answer: not revealed, nothing to share (A-02).
    expect((await call("POST", `/api/share/${date}/request`, a)).statusCode).toBe(404);
    await answer(b);
    expect((await call("POST", `/api/share/${date}/request`, a)).json()).toEqual({ date, status: "pending", mine: true });
    expect((await call("GET", "/api/share", b)).json()).toEqual([{ date, status: "pending", mine: false }]);
    // Nobody exports before both agreed, and the asking person cannot agree for the other one.
    expect((await call("POST", `/api/share/${date}/export`, a)).statusCode).toBe(409);
    expect((await call("POST", `/api/share/${date}/decide`, a, { approve: true })).statusCode).toBe(409);
    expect((await call("POST", `/api/share/${date}/decide`, b, { approve: true })).json()).toEqual({ date, status: "approved", mine: false });
    expect((await call("POST", `/api/share/${date}/export`, a)).statusCode).toBe(200);
    expect((await call("POST", `/api/share/${date}/export`, b)).statusCode).toBe(200);
  });

  it("revoking blocks every further export at once, for both, and is final for that day (F-31)", async () => {
    const { a, b } = await pair();
    await answer(a);
    const date = await answer(b);
    await call("POST", `/api/share/${date}/request`, a);
    await call("POST", `/api/share/${date}/decide`, b, { approve: true });
    expect((await call("POST", `/api/share/${date}/revoke`, b)).json()).toMatchObject({ status: "revoked" });
    expect((await call("POST", `/api/share/${date}/export`, a)).statusCode).toBe(409);
    expect((await call("POST", `/api/share/${date}/export`, b)).statusCode).toBe(409);
    expect((await call("POST", `/api/share/${date}/request`, a)).statusCode).toBe(409);
  });

  it("a decline is final too, and declining needs no Plus", async () => {
    const { a, b } = await pair();
    await answer(a);
    const date = await answer(b);
    await call("POST", `/api/share/${date}/request`, a);
    db.prepare("UPDATE license SET status = 'ended'").run();
    clock += 15 * DAY; // trial over as well
    expect((await call("POST", `/api/share/${date}/decide`, b, { approve: false })).json()).toMatchObject({ status: "declined" });
    expect((await call("POST", `/api/share/${date}/request`, a)).statusCode).toBe(402);
  });

  it("needs paid Plus: not in the trial; revoking is always possible", async () => {
    const { a, b } = await pair(false);
    await answer(a);
    const date = await answer(b);
    expect(((await call("GET", "/api/plus", a)).json() as { via: string }).via).toBe("trial");
    expect((await call("POST", `/api/share/${date}/request`, a)).json()).toEqual({ error: "plus_required" });
    expect((await call("POST", `/api/share/${date}/request`, a)).statusCode).toBe(402);
    // A request from a paid period that ended: the export is refused, revoking still works.
    db.prepare("INSERT INTO share (grp_id, date, requested_by, requested_at, status) SELECT grp_id, date, member_id, 0, 'approved' FROM answer LIMIT 1").run();
    expect((await call("POST", `/api/share/${date}/export`, b)).statusCode).toBe(402);
    expect((await call("POST", `/api/share/${date}/decide`, b, { approve: true })).statusCode).toBe(402);
    expect((await call("POST", `/api/share/${date}/revoke`, b)).statusCode).toBe(200);
  });

  it("holds no content and is gone after unpairing (F-42)", async () => {
    const { a, b } = await pair();
    await answer(a, "Streng geheim");
    const date = await answer(b, "Auch geheim");
    for (const r of [await call("POST", `/api/share/${date}/request`, a), await call("GET", "/api/share", b)]) expect(r.body).not.toContain("geheim");
    const cols = (db.prepare("PRAGMA table_info(share)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(["grp_id", "date", "requested_by", "requested_at", "status", "decided_at", "last_export_at"]);
    await call("DELETE", "/api/couple", a);
    expect(db.prepare("SELECT COUNT(*) AS n FROM share").get()).toEqual({ n: 0 });
  });

  it("refuses bad dates and days of another couple", async () => {
    const { a, b } = await pair();
    const other = await pair();
    await answer(a);
    const date = await answer(b);
    for (const d of ["x", "2026-1-1", "../me"]) expect([400, 404]).toContain((await call("POST", `/api/share/${d}/request`, a)).statusCode);
    await call("POST", `/api/share/${date}/request`, a);
    expect((await call("POST", `/api/share/${date}/decide`, other.b, { approve: true })).statusCode).toBe(404);
    expect((await call("POST", `/api/share/${date}/export`, other.a)).statusCode).toBe(404);
    expect((await call("GET", "/api/share", other.a)).json()).toEqual([]);
  });

  it("counts an export for the sharing figure", async () => {
    const { a, b } = await pair();
    await call("PUT", "/api/metrics", a, { enabled: true });
    await call("PUT", "/api/metrics", b, { enabled: true });
    await answer(a);
    const date = await answer(b);
    await call("POST", `/api/share/${date}/request`, a);
    await call("POST", `/api/share/${date}/decide`, b, { approve: true });
    await call("POST", `/api/share/${date}/export`, b);
    const row = db.prepare("SELECT last_export_at FROM share").get() as { last_export_at: number };
    expect(row.last_export_at).toBe(clock);
  });
});
