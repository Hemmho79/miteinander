// Preferences (F-92, M16): own consent first, own answers only, the other person sees only what
// both like (never a single answer, never a "no"), events without content, nothing in logs,
// withdrawing deletes, unpairing deletes, export holds the own answers.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { FakePayments } from "./payments.js";
import type { EventHub } from "./events.js";
import type { PreferencesView } from "./shared/preferences.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");

let db: DB;
let app: FastifyInstance;
let hub: EventHub;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  log = [];
  const clock = Date.UTC(2026, 11, 8, 10, 0, 0);
  ({ app, hub } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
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

const call = (method: "GET" | "PUT" | "DELETE", url: string, token: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });

async function pair() {
  const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  return { a, b: (j.json() as { token: string }).token };
}
const view = async (t: string) => (await call("GET", "/api/preferences", t)).json() as PreferencesView;
const put = (t: string, body: unknown) => call("PUT", "/api/preferences", t, body);

describe("preferences", () => {
  it("stores nothing without the own consent", async () => {
    const { a } = await pair();
    expect(await view(a)).toEqual({ consent: false, mine: {}, partnerIn: false, together: [], travel: null, travelTogether: null });
    expect((await put(a, { answers: { nature: "like" } })).statusCode).toBe(409);
    expect((db.prepare("SELECT COUNT(*) AS n FROM preference").get() as { n: number }).n).toBe(0);
    const v = (await put(a, { consent: true, answers: { nature: "like" } })).json() as PreferencesView;
    expect(v).toEqual({ consent: true, mine: { nature: "like" }, partnerIn: false, together: [], travel: null, travelTogether: null });
  });

  it("the other person sees only what both like, never a single answer or a no (F-92)", async () => {
    const { a, b } = await pair();
    await put(a, { consent: true, answers: { nature: "like", city: "no", museum: "like", atHome: "neutral", free: "like", markets: "like" } });
    // B has not agreed: nothing shared, and B's view holds nothing of A's answers.
    let raw = (await call("GET", "/api/preferences", b)).body;
    for (const id of ["nature", "city", "museum", "atHome", "free", "markets"]) expect(raw).not.toContain(id);
    expect(await view(b)).toEqual({ consent: false, mine: {}, partnerIn: true, together: [], travel: null, travelTogether: null });

    await put(b, { consent: true, answers: { nature: "like", city: "like", museum: "neutral", atHome: "like", free: "like" } });
    const va = await view(a);
    expect(va.together).toEqual(["nature", "free"]);
    expect(va.mine).toEqual({ nature: "like", city: "no", museum: "like", atHome: "neutral", free: "like", markets: "like" });
    raw = (await call("GET", "/api/preferences", b)).body;
    expect(raw).not.toContain('"no"');
    expect(raw).not.toContain("markets"); // only A answered it: B learns nothing
    expect((await view(b)).together).toEqual(["nature", "free"]);

    // null clears an answer; the shared list follows.
    await put(b, { answers: { nature: null } });
    expect((await view(a)).together).toEqual(["free"]);
  });

  it("checks input", async () => {
    const { a } = await pair();
    for (const body of [{ consent: false }, { consent: true, answers: { unknown: "like" } }, { consent: true, answers: { nature: "love" } }, { consent: true, answers: [] }, { consent: true, x: 1 }])
      expect((await put(a, body)).statusCode, JSON.stringify(body)).toBe(400);
  });

  it("withdrawing deletes; events carry no content; logs hold nothing; export and unpairing (F-42, F-44)", async () => {
    const { a, b } = await pair();
    const groupId = (db.prepare("SELECT grp_id FROM member LIMIT 1").get() as { grp_id: string }).grp_id;
    const events: string[] = [];
    hub.subscribe(groupId, (e) => events.push(e));
    await put(a, { consent: true, answers: { wellness: "like", byPlane: "no" } });
    await put(b, { consent: true, answers: { wellness: "like" } });
    expect(events).toEqual(["preferences", "preferences"]);
    const all = log.join("\n");
    for (const s of ["wellness", "byPlane"]) expect(all).not.toContain(s);
    const row = db.prepare("SELECT answers_enc FROM preference LIMIT 1").get() as { answers_enc: Buffer };
    expect(row.answers_enc.toString("latin1")).not.toContain("wellness");

    const exp = (await call("GET", "/api/export", a)).json() as { preferences: unknown };
    expect(exp.preferences).toEqual({ wellness: "like", byPlane: "no" });

    expect((await view(a)).together).toEqual(["wellness"]);
    expect((await call("DELETE", "/api/preferences", b)).statusCode).toBe(200);
    expect(await view(a)).toMatchObject({ partnerIn: false, together: [], travel: null, travelTogether: null });
    expect((db.prepare("SELECT COUNT(*) AS n FROM preference").get() as { n: number }).n).toBe(1);

    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect((db.prepare("SELECT COUNT(*) AS n FROM preference").get() as { n: number }).n).toBe(0);
  });
});
