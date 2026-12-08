// Plus per couple (F-50 to F-55, A-05, A-21) against the payment stand-in.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { FakePayments } from "./payments.js";
import type { PlusState } from "./plus.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");
const claim = () => randomBytes(24).toString("base64url");
const DAY = 86_400_000;

let db: DB;
let app: FastifyInstance;
let fake: FakePayments;
let clock: number;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  log = [];
  fake = new FakePayments(undefined, () => clock);
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
    db,
    questions,
    version: "test",
    now: () => clock,
    payments: fake,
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
const state = async (t: string) => (await call("GET", "/api/plus", t)).json() as PlusState;

async function answerFor(token: string) {
  const today = (await call("GET", "/api/today", token)).json() as { questionId: string };
  const q = questions.find((x) => x.id === today.questionId)!;
  if (q.type === "text") return { kind: "text", text: "x" };
  if (q.type === "choice") return { kind: "choice", index: 1 };
  return { kind: "scale", value: 4 };
}
const answer = async (t: string) => call("PUT", "/api/today/answer", t, { value: await answerFor(t) });

async function pair(claims = { a: claim(), b: claim() }) {
  const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  const b = (j.json() as { token: string }).token;
  await call("POST", "/api/plus/claim", a, { claim: claims.a });
  await call("POST", "/api/plus/claim", b, { claim: claims.b });
  return { a, b, claims };
}

async function buy(token: string, plan = "year") {
  const r = await call("POST", "/api/plus/checkout", token, { plan, email: "zahlung@example.org" });
  expect(r.statusCode).toBe(200);
  const { ref } = r.json() as { ref: string };
  const paid = await call("POST", "/api/plus/fake-pay", token, { ref });
  expect(paid.statusCode).toBe(200);
  return ref;
}

describe("trial together (F-55, A-21)", () => {
  it("is free for 14 days after pairing without payment data, then ends by itself", async () => {
    const { a, b } = await pair();
    const s = await state(a);
    expect(s).toMatchObject({ paired: true, plus: true, via: "trial", renews: false, license: null });
    expect(s.endsAt).toBe(clock + 14 * DAY);
    expect(s.offer?.prices.map((p) => [p.plan, p.amount])).toEqual([
      ["month", 349],
      ["year", 2799],
      ["lifetime", 4400],
    ]);
    expect((await answer(a)).statusCode).toBe(200);

    // Reminder from 2 days before the end (F-51).
    clock += 12 * DAY + 1;
    expect((await state(b)).reminder).toBe("ending");
    clock += 2 * DAY;
    const after = await state(b);
    expect(after).toMatchObject({ plus: false, via: null, reminder: null });
    // Shared use is paid now; reading, export and separation stay free.
    expect((await answer(b)).statusCode).toBe(402);
    expect((await call("GET", "/api/today", b)).statusCode).toBe(200);
    expect((await call("GET", "/api/history", b)).statusCode).toBe(200);
    expect((await call("GET", "/api/export", b)).statusCode).toBe(200);
    expect((await call("GET", "/api/config", b)).statusCode).toBe(200);
  });

  it("does not gate an open invitation", async () => {
    const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
    const { token } = c.json() as { token: string };
    clock += 30 * DAY;
    expect((await state(token)).plus).toBe(true);
  });
});

describe("one person pays for both (F-50, F-52, F-54)", () => {
  it("a yearly subscription unlocks the couple for both; only the payer manages it", async () => {
    const { a, b } = await pair();
    clock += 20 * DAY;
    expect((await answer(a)).statusCode).toBe(402);
    await buy(a, "year");
    const sa = await state(a);
    const sb = await state(b);
    expect(sa).toMatchObject({ plus: true, via: "license", renews: true, license: { plan: "year", mine: true, cancelAtPeriodEnd: false } });
    expect(sb).toMatchObject({ plus: true, via: "license", license: { plan: "year", mine: false, ref: null } });
    expect((await answer(b)).statusCode).toBe(200);
    // Stripe got the email only, nothing about the couple; our database has no email.
    expect(fake.emails).toEqual(["zahlung@example.org"]);
    expect(JSON.stringify(db.prepare("SELECT * FROM license").all())).not.toContain("example.org");
    expect(log.join("\n")).not.toMatch(/example\.org|Alex|Sam/);
    // A second purchase is refused, and the partner cannot cancel.
    expect((await call("POST", "/api/plus/checkout", b, { plan: "month", email: "b@example.org" })).statusCode).toBe(409);
    expect((await call("POST", "/api/plus/cancel", b, { cancel: true })).statusCode).toBe(403);
  });

  it("lifetime has no end and nothing to cancel", async () => {
    const { a } = await pair();
    await buy(a, "lifetime");
    const s = await state(a);
    expect(s).toMatchObject({ via: "license", endsAt: null, renews: false, license: { plan: "lifetime", periodEnd: null } });
    clock += 3 * 365 * DAY;
    expect((await answer(a)).statusCode).toBe(200);
    expect((await call("POST", "/api/plus/cancel", a, { cancel: true })).statusCode).toBe(400);
  });

  it("checks input and needs the device id first", async () => {
    const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
    const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
    await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
    expect((await call("POST", "/api/plus/checkout", a, { plan: "year", email: "x@example.org" })).statusCode).toBe(409);
    await call("POST", "/api/plus/claim", a, { claim: claim() });
    expect((await call("POST", "/api/plus/checkout", a, { plan: "forever", email: "x@example.org" })).statusCode).toBe(400);
    expect((await call("POST", "/api/plus/checkout", a, { plan: "year", email: "kein-mail" })).statusCode).toBe(400);
    expect((await call("POST", "/api/plus/claim", a, { claim: "short" })).statusCode).toBe(400);
  });
});

describe("cancel in two clicks (F-51, A-05)", () => {
  it("cancels at the end of the period, reminds 2 days before, then ends", async () => {
    const { a, b } = await pair();
    const ref = await buy(a, "month");
    const r = await call("POST", "/api/plus/cancel", a, { cancel: true });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ plus: true, renews: false, license: { cancelAtPeriodEnd: true } });
    // Undo is possible until the end.
    expect((await call("POST", "/api/plus/cancel", a, { cancel: false })).json()).toMatchObject({ renews: true });
    await call("POST", "/api/plus/cancel", a, { cancel: true });
    const end = (await state(a)).endsAt!;
    clock = end - 2 * DAY + 1;
    expect((await state(b)).reminder).toBe("ending");
    // Stripe reports the end; the couple has no Plus anymore.
    const ev = fake.expire(ref);
    const wh = await app.inject({ method: "POST", url: "/api/payments/webhook", payload: ev.body, headers: { "content-type": "application/json", "x-fake-signature": ev.signature } });
    expect(wh.statusCode).toBe(200);
    clock = end + 1;
    expect((await state(a)).plus).toBe(false);
  });

  it("a renewing subscription shows the renewal 2 days before", async () => {
    const { a } = await pair();
    await buy(a, "month");
    clock = (await state(a)).endsAt! - DAY;
    expect((await state(a)).reminder).toBe("renewing");
  });

  it("rejects webhooks with a wrong signature", async () => {
    const { a } = await pair();
    const r = await call("POST", "/api/plus/checkout", a, { plan: "year", email: "x@example.org" });
    const forged = fake.sign({ kind: "paid", licenseId: (r.json() as { licenseId: string }).licenseId, ref: "x", periodEnd: null });
    const res = await app.inject({ method: "POST", url: "/api/payments/webhook", payload: forged.body, headers: { "content-type": "application/json", "x-fake-signature": "00".repeat(32) } });
    expect(res.statusCode).toBe(400);
    expect((await state(a)).via).toBe("trial");
  });
});

describe("separation (F-53, F-43)", () => {
  it("after unpairing the other person keeps Plus until the period ends; the payer keeps the license", async () => {
    const claims = { a: claim(), b: claim() };
    const { a, b } = await pair(claims);
    await buy(a, "year");
    const periodEnd = (await state(a)).endsAt!;
    expect((await call("DELETE", "/api/couple", b)).statusCode).toBe(204);
    clock += 30 * DAY; // past any trial of a new couple
    // B pairs anew with someone else: Plus thanks to the grace until the period end.
    const nb = await pair({ a: claims.b, b: claim() });
    clock += 15 * DAY;
    expect(await state(nb.a)).toMatchObject({ plus: true, via: "grace" });
    expect((await state(nb.a)).endsAt).toBe(periodEnd);
    // A pairs anew too: the license stays with the payer and renews.
    const na = await pair({ a: claims.a, b: claim() });
    clock += 15 * DAY;
    expect(await state(na.a)).toMatchObject({ plus: true, via: "license", license: { mine: true } });
    // After the period, B's new couple has no Plus.
    clock = periodEnd + 1;
    expect((await state(nb.a)).plus).toBe(false);
  });

  it("deleting the payer's account ends the subscription at once and leaves no license; the other person keeps the paid period", async () => {
    const { a } = await pair();
    const ref = await buy(a, "year");
    expect((await call("DELETE", "/api/couple?account=1", a)).statusCode).toBe(204);
    expect(fake.subs.get(ref)?.status).toBe("canceled");
    expect(db.prepare("SELECT COUNT(*) AS n FROM license").get()).toEqual({ n: 0 });
    // Only the other person's grace until the period end remains (F-53), nothing of the payer.
    expect(db.prepare("SELECT COUNT(*) AS n FROM grace").get()).toEqual({ n: 1 });
  });
});
