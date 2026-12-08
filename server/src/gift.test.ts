// Plus as a gift (F-94, M18b): test codes from the server command, redeeming, removing.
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
    payments: new FakePayments(undefined, () => clock),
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
