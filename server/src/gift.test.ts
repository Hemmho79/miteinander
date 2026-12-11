// Plus as a gift (F-94, M18b): test codes from the server command, buying without an account,
// redeeming, removing.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { createTestGift, giftSummary, removeTestGifts } from "./gifts.js";
import { FakePayments } from "./payments.js";
import type { PlusState } from "./plus.js";
import { formatGift, normalizeGift } from "./shared/gift.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");
const claim = () => randomBytes(24).toString("base64url");
const DAY = 86_400_000;

let db: DB;
let app: FastifyInstance;
let clock: number;
let log: string[];
let hashKey: Buffer;
let pay: FakePayments;

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 8, 10, 0, 0);
  log = [];
  hashKey = randomBytes(32);
  ({ app } = await buildApp({
    cfg: { hashKey, dataKey: randomBytes(32), logLevel: "debug" },
    db,
    questions,
    version: "test",
    now: () => clock,
    payments: (pay = new FakePayments(undefined, () => clock)),
    trialDays: 14,
    logStream: { write: (l: string) => void log.push(l) },
  }));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "POST" | "DELETE", url: string, token: string, payload?: unknown, ip = "203.0.113.9") =>
  app.inject({ method, url, payload: payload as object, remoteAddress: ip, headers: { authorization: `Bearer ${token}` } });
const state = async (t: string) => (await call("GET", "/api/plus", t)).json() as PlusState;
const redeem = (t: string, code: string, ip?: string) => call("POST", "/api/plus/redeem", t, { code }, ip);

async function pair() {
  const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  const b = (j.json() as { token: string }).token;
  await call("POST", "/api/plus/claim", a, { claim: claim() });
  await call("POST", "/api/plus/claim", b, { claim: claim() });
  return { a, b };
}

describe("gift codes (F-94)", () => {
  it("reads codes forgivingly and formats them in four groups", () => {
    expect(normalizeGift("abcd-efgh-jkmn-pqrs")).toBe("ABCDEFGHJKMNPQRS");
    expect(normalizeGift(" o0il 1234 5678 9ABC ")).toBe("0011123456789ABC");
    expect(normalizeGift("ABCD-EFGH-JKMN-PQRU")).toBeNull(); // U is not in the alphabet
    expect(normalizeGift("ABCD")).toBeNull();
    expect(formatGift("ABCDEFGHJKMNPQRS")).toBe("ABCD-EFGH-JKMN-PQRS");
  });

  it("a test code gives the couple a year of Plus once; the code itself is never stored or logged", async () => {
    const code = createTestGift(db, hashKey, "year", clock);
    expect(JSON.stringify(db.prepare("SELECT * FROM gift").all())).not.toContain(code);
    const { a, b } = await pair();
    clock += 20 * DAY; // the trial is over
    expect((await state(b)).plus).toBe(false);
    const r = await redeem(a, formatGift(code).toLowerCase());
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ plus: true, via: "license", source: "gift", renews: false, endsAt: clock + 365 * DAY });
    expect(await state(b)).toMatchObject({ plus: true, via: "license", source: "gift", license: { mine: false, plan: "year" } });
    // Single use, also for another couple.
    const other = await pair();
    expect((await redeem(other.a, code)).json()).toEqual({ error: "invalid" });
    // No cancellation of a gift at a provider.
    expect((await call("POST", "/api/plus/cancel", a, { cancel: true })).statusCode).not.toBe(200);
    expect(log.join("\n")).not.toContain(code);
    expect(log.join("\n")).not.toContain(formatGift(code));
  });

  it("lifetime has no end; a couple that already has Plus keeps the code; unpaired people cannot redeem", async () => {
    const life = createTestGift(db, hashKey, "lifetime", clock);
    const year = createTestGift(db, hashKey, "year", clock);
    const { a } = await pair();
    expect((await redeem(a, life)).json()).toMatchObject({ via: "license", endsAt: null, license: { plan: "lifetime" } });
    expect((await redeem(a, year)).json()).toEqual({ error: "already" });
    const open = (await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Kim", tz: "Europe/Berlin", personalAuth: personal() } })).json() as { token: string };
    expect((await redeem(open.token, year)).statusCode).toBe(409);
    expect(giftSummary(db)).toEqual([
      { source: "test", status: "paid", n: 1 },
      { source: "test", status: "redeemed", n: 1 },
    ]);
  });

  it("expired codes and guesses fail alike, and guessing is limited per address", async () => {
    const code = createTestGift(db, hashKey, "year", clock - 4 * 365 * DAY);
    const { a } = await pair();
    expect((await redeem(a, code)).json()).toEqual({ error: "invalid" });
    for (let i = 0; i < 10; i++) expect((await redeem(a, "ABCD-EFGH-JKMN-PQRS", "198.51.100.7")).statusCode).toBe(400);
    const fresh = createTestGift(db, hashKey, "year", clock);
    expect((await redeem(a, fresh, "198.51.100.7")).statusCode).toBe(429);
    expect((await redeem(a, fresh, "198.51.100.8")).statusCode).toBe(200);
  });

  it("removing the test codes also removes the Plus redeemed with them", async () => {
    const used = createTestGift(db, hashKey, "year", clock);
    createTestGift(db, hashKey, "lifetime", clock);
    const { a, b } = await pair();
    await redeem(a, used);
    clock += 20 * DAY;
    expect((await state(b)).via).toBe("license");
    expect(removeTestGifts(db)).toEqual({ gifts: 2, licenses: 1 });
    expect(await state(b)).toMatchObject({ plus: false, via: null, license: null });
    expect(giftSummary(db)).toEqual([]);
  });

  it("deleting the account with a redeemed gift removes the license without calling a provider", async () => {
    const code = createTestGift(db, hashKey, "year", clock);
    const { a } = await pair();
    await redeem(a, code);
    const r = await call("DELETE", "/api/couple?account=1", a);
    expect(r.statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM license").get()).toEqual({ n: 0 });
  });
});

describe("buying a gift without an account (F-94)", () => {
  const anon = (url: string, payload?: unknown, ip = "203.0.113.20") =>
    app.inject({ method: payload === undefined ? "GET" : "POST", url, payload: payload as object, remoteAddress: ip });
  const buy = async (plan = "year", ip?: string) => {
    const r = await anon("/api/gift/checkout", { plan, email: "giver@example.org" }, ip);
    expect(r.statusCode).toBe(200);
    return r.json() as { id: string; secret: string; clientSecret: string; ref: string };
  };
  const status = (id: string, secret: string, ip?: string) => anon("/api/gift/status", { id, secret }, ip);

  it("offers year and lifetime with their prices", async () => {
    const offer = (await anon("/api/gift/offer")).json() as { offer: { mode: string; prices: { plan: string }[] } };
    expect(offer.offer.mode).toBe("fake");
    expect(offer.offer.prices.map((p) => p.plan)).toEqual(["year", "lifetime"]);
  });

  it("shows the code only after payment and only with the secret; redeeming wipes the stored copy", async () => {
    const g = await buy("lifetime");
    expect(Object.keys(g).sort()).toEqual(["clientSecret", "id", "ref", "secret"]);
    expect((await status(g.id, g.secret)).json()).toEqual({ status: "pending", plan: "lifetime", code: null, expiresAt: null });
    expect((await status(g.id, "wrong")).statusCode).toBe(404);
    // Only Stripe's signed webhook marks it paid.
    expect((await anon("/api/payments/webhook", { kind: "gift_paid", giftId: g.id, ref: g.ref })).statusCode).toBe(400);
    const paid = (await anon("/api/gift/fake-pay", { id: g.id, secret: g.secret })).json() as { status: string; code: string; expiresAt: number };
    expect(paid.status).toBe("paid");
    expect(paid.code).toBe(formatGift(normalizeGift(paid.code)!));
    expect(paid.expiresAt).toBe(clock + 3 * 365 * DAY);
    // The email went to the payment provider, not into the database.
    expect(pay.emails).toContain("giver@example.org");
    const dump = JSON.stringify(db.prepare("SELECT * FROM gift").all());
    expect(dump).not.toContain("giver@example.org");
    expect(dump).not.toContain(normalizeGift(paid.code)!);
    expect(dump).not.toContain(g.secret);

    const { a, b } = await pair();
    expect((await redeem(a, paid.code)).statusCode).toBe(200);
    expect(await state(b)).toMatchObject({ plus: true, via: "license", source: "gift", license: { plan: "lifetime" } });
    expect((await status(g.id, g.secret)).json()).toEqual({ status: "redeemed", plan: "lifetime", code: null, expiresAt: paid.expiresAt });
    expect(db.prepare("SELECT code_enc FROM gift WHERE id = ?").get(g.id)).toEqual({ code_enc: null });
    expect(log.join("\n")).not.toMatch(new RegExp(`giver@example|${g.secret}|${normalizeGift(paid.code)}|${paid.code}`));
  });

  it("a second webhook for the same gift changes nothing", async () => {
    const g = await buy();
    const ev = pay.payGift(g.ref);
    await anon("/api/gift/fake-pay", { id: g.id, secret: g.secret });
    const first = (await status(g.id, g.secret)).json() as { code: string; expiresAt: number };
    clock += DAY;
    expect((await app.inject({ method: "POST", url: "/api/payments/webhook", payload: ev.body, headers: { "content-type": "application/json", "stripe-signature": ev.signature } })).statusCode).toBe(200);
    expect((await status(g.id, g.secret)).json()).toMatchObject({ code: first.code, expiresAt: first.expiresAt });
  });

  it("refuses wrong input, drops unpaid purchases after a week and limits guessing", async () => {
    expect((await anon("/api/gift/checkout", { plan: "month", email: "a@b.de" })).statusCode).toBe(400);
    expect((await anon("/api/gift/checkout", { plan: "year", email: "no-mail" })).statusCode).toBe(400);
    const old = await buy();
    clock += 7 * DAY + 1;
    await buy();
    expect((await status(old.id, old.secret)).statusCode).toBe(404);
    expect(db.prepare("SELECT COUNT(*) AS n FROM gift").get()).toEqual({ n: 1 });
    for (let i = 0; i < 10; i++) await status(old.id, "guess", "198.51.100.30");
    expect((await status(old.id, old.secret, "198.51.100.30")).statusCode).toBe(429);
  });

  it("limits how many purchases one address starts", async () => {
    for (let i = 0; i < 20; i++) await buy("year", "198.51.100.40");
    expect((await anon("/api/gift/checkout", { plan: "year", email: "giver@example.org" }, "198.51.100.40")).statusCode).toBe(429);
  });
});
