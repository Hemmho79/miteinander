// Google Play Billing (F-52, Entscheidung M9-B) against the stand-in: a purchase counts only
// after the server checked it, holds for both and on the web, cannot be used twice, ends.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { FakePlay } from "./play.js";
import type { PlusService, PlusState } from "./plus.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");
const claim = () => randomBytes(24).toString("base64url");
const DAY = 86_400_000;

let db: DB;
let app: FastifyInstance;
let plus: PlusService;
let fake: FakePlay;
let clock: number;

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  const built = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
    db,
    questions,
    version: "test",
    now: () => clock,
    logger: false,
    trialDays: 0,
    play: { mode: "fake" },
  });
  ({ app, plus } = built);
  fake = built.play as FakePlay;
});
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, token: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });
const state = async (t: string) => (await call("GET", "/api/plus", t)).json() as PlusState;

async function pair() {
  const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  const b = (j.json() as { token: string }).token;
  await call("POST", "/api/plus/claim", a, { claim: claim() });
  await call("POST", "/api/plus/claim", b, { claim: claim() });
  return { a, b };
}

const buyPlay = (t: string, productId: string, purchaseToken = FakePlay.token(productId)) =>
  call("POST", "/api/plus/play", t, { productId, purchaseToken }).then((r) => ({ r, purchaseToken }));

describe("Google Play Billing", () => {
  it("is offered, and a checked purchase gives Plus to both", async () => {
    const { a, b } = await pair();
    expect(await state(a)).toMatchObject({ plus: false, play: true });
    const { r } = await buyPlay(a, "plus_year");
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ plus: true, via: "license", renews: true, source: "play", license: { plan: "year", mine: true } });
    expect(await state(b)).toMatchObject({ plus: true, license: { mine: false, ref: null } });
    expect((await state(a)).endsAt).toBe(clock + 365 * DAY);
  });

  it("refuses unknown products, made-up tokens and a token used by someone else", async () => {
    const { a } = await pair();
    expect((await buyPlay(a, "plus_forever")).r.statusCode).toBe(400);
    expect((await buyPlay(a, "plus_year", "fake-play.plus_month.abcdefghijkl")).r.statusCode).toBe(400);
    expect((await buyPlay(a, "plus_year", "made-up-token-123")).r.statusCode).toBe(400);
    const { purchaseToken } = await buyPlay(a, "plus_month");
    // Sending the same purchase again is harmless.
    expect((await buyPlay(a, "plus_month", purchaseToken)).r.statusCode).toBe(200);
    const other = await pair();
    expect((await buyPlay(other.a, "plus_month", purchaseToken)).r.statusCode).toBe(409);
    expect(db.prepare("SELECT COUNT(*) AS n FROM license").get()).toEqual({ n: 1 });
  });

  it("lifetime has no end and nothing to cancel", async () => {
    const { a } = await pair();
    expect((await buyPlay(a, "plus_lifetime")).r.json()).toMatchObject({ plus: true, endsAt: null, renews: false, license: { plan: "lifetime" } });
    expect((await call("POST", "/api/plus/cancel", a, { cancel: true })).statusCode).toBe(400);
  });

  it("cancelling ends the renewal at Play; resuming happens in the Play Store", async () => {
    const { a, b } = await pair();
    await buyPlay(a, "plus_month");
    expect((await call("POST", "/api/plus/cancel", b, { cancel: true })).statusCode).toBe(403);
    expect((await call("POST", "/api/plus/cancel", a, { cancel: true })).json()).toMatchObject({ plus: true, renews: false, license: { cancelAtPeriodEnd: true } });
    expect((await call("POST", "/api/plus/cancel", a, { cancel: false })).statusCode).toBe(400);
  });

  it("follows renewals at Play and ends when Play does not renew", async () => {
    const { a } = await pair();
    const { purchaseToken } = await buyPlay(a, "plus_month");
    clock += 29.5 * DAY;
    fake.renew(purchaseToken, clock + 31 * DAY);
    await plus.refreshPlay();
    expect((await state(a)).endsAt).toBe(clock + 31 * DAY);
    clock += 32 * DAY;
    await plus.refreshPlay();
    expect(await state(a)).toMatchObject({ plus: false, license: null });
    expect(db.prepare("SELECT status FROM license").get()).toEqual({ status: "ended" });
  });

  it("deleting the account ends the Play renewal and removes the license (F-43)", async () => {
    const { a } = await pair();
    await buyPlay(a, "plus_year");
    expect((await call("DELETE", "/api/couple?account=1", a)).statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM license").get()).toEqual({ n: 0 });
  });

  it("is off without configuration", async () => {
    await app.close();
    db.close();
    db = openDb(":memory:");
    ({ app } = await buildApp({ cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" }, db, questions, version: "t", logger: false, trialDays: 0 }));
    const { a } = await pair();
    expect(await state(a)).toMatchObject({ play: false });
    expect((await buyPlay(a, "plus_year")).r.statusCode).toBe(503);
  });
});
