// Daily reminder (F-12, E-07, N-11): own time and zone, once a day, not after answering,
// only to known push services, no payload, nothing personal in the request.
import { createPublicKey, verify } from "node:crypto";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { loadVapid, newVapidPrivateKey, validEndpoint, vapidHeader } from "./push.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");
const EP = "https://push.invalid/sub/";

let db: DB;
let app: FastifyInstance;
let clock: number;
let sent: string[];
let status: number;

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 7, 17, 0, 0); // 18:00 in Berlin
  sent = [];
  status = 201;
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
    db,
    questions,
    version: "test",
    now: () => clock,
    logger: false,
    push: {
      mode: "fake",
      vapidPrivateKey: newVapidPrivateKey(),
      sender: async (e) => {
        sent.push(e);
        return status;
      },
    },
  }));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, token?: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
const tick = async () => ((await call("POST", "/api/push/fake-tick")).json() as { sent: number }).sent;

async function pair() {
  const c = await call("POST", "/api/pair/create", undefined, { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await call("POST", "/api/pair/join", undefined, { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() });
  return { a, b: (j.json() as { token: string }).token };
}
const remind = (t: string, time = "18:00", timeZone = "Europe/Berlin", enabled = true) => call("PUT", "/api/reminder", t, { enabled, time, timeZone, quiet: false });

describe("reminder", () => {
  it("is off by default and validates its settings", async () => {
    const { a } = await pair();
    const v = (await call("GET", "/api/reminder", a)).json();
    expect(v).toMatchObject({ enabled: false, thisDevice: false, push: { available: true } });
    expect((await call("PUT", "/api/reminder", a, { enabled: true, time: "25:00", timeZone: "Europe/Berlin", quiet: false })).statusCode).toBe(400);
    expect((await call("PUT", "/api/reminder", a, { enabled: true, time: "18:00", timeZone: "Mars/Base", quiet: false })).statusCode).toBe(400);
    expect((await remind(a)).json()).toMatchObject({ enabled: true, time: "18:00", quiet: false });
  });

  it("refuses endpoints that are not push services", async () => {
    const { a } = await pair();
    for (const e of ["http://push.invalid/x", "https://127.0.0.1/x", "https://evil.example/x", "https://push.invalid:8443/x", "x"])
      expect((await call("PUT", "/api/push/subscription", a, { endpoint: e })).statusCode).toBe(400);
    expect(validEndpoint("https://fcm.googleapis.com/fcm/send/abc", "on")).toBe(true);
    expect(validEndpoint("https://web.push.apple.com/abc", "on")).toBe(true);
    expect(validEndpoint("https://fcm.googleapis.com.evil.example/x", "on")).toBe(false);
    expect(validEndpoint("https://push.invalid/x", "on")).toBe(false);
  });

  it("sends once at the chosen time in the person's own zone, not before, not twice (E-07)", async () => {
    const { a, b } = await pair();
    await call("PUT", "/api/push/subscription", a, { endpoint: `${EP}a` });
    await call("PUT", "/api/push/subscription", b, { endpoint: `${EP}b` });
    await remind(a, "18:30");
    await remind(b, "12:30", "America/New_York"); // 18:30 in Berlin
    expect(await tick()).toBe(0);
    clock += 30 * 60_000;
    expect(await tick()).toBe(2);
    expect(sent.sort()).toEqual([`${EP}a`, `${EP}b`]);
    clock += 5 * 60_000;
    expect(await tick()).toBe(0);
    // Next day again.
    clock += 24 * 3600_000 - 5 * 60_000;
    expect(await tick()).toBe(2);
  });

  it("memorial mode (F-47): one person alone stops their own reminders, the other never sees it, ending restores them", async () => {
    const { a, b } = await pair();
    await call("PUT", "/api/push/subscription", a, { endpoint: `${EP}a` });
    await call("PUT", "/api/push/subscription", b, { endpoint: `${EP}b` });
    await remind(a);
    await remind(b);
    expect((await call("PUT", "/api/memorial", a, { memorial: "yes" })).statusCode).toBe(400);
    expect((await call("PUT", "/api/memorial", a, { memorial: true })).json()).toEqual({ memorial: true });
    expect((await call("GET", "/api/me", a)).json()).toMatchObject({ memorial: true });
    // The other person: no trace, and their own reminder still comes.
    const meB = (await call("GET", "/api/me", b)).body;
    expect(meB).toContain('"memorial":false');
    expect(await tick()).toBe(1);
    expect(sent).toEqual([`${EP}b`]);
    // Data stays: the reminder settings are kept and apply again once it ends.
    expect((await call("GET", "/api/reminder", a)).json()).toMatchObject({ enabled: true, time: "18:00" });
    expect((await call("PUT", "/api/memorial", a, { memorial: false })).json()).toEqual({ memorial: false });
    clock += 24 * 3600_000;
    sent = [];
    expect(await tick()).toBe(2);
  });

  it("does not remind who already answered, and not after the catch-up window", async () => {
    const { a, b } = await pair();
    await call("PUT", "/api/push/subscription", a, { endpoint: `${EP}a` });
    await call("PUT", "/api/push/subscription", b, { endpoint: `${EP}b` });
    await remind(a, "18:00");
    await remind(b, "16:00");
    const today = (await call("GET", "/api/today", a)).json() as { questionId: string };
    const q = questions.find((x) => x.id === today.questionId)!;
    const value = q.type === "text" ? { kind: "text", text: "x" } : q.type === "choice" ? { kind: "choice", index: 1 } : { kind: "scale", value: 3 };
    await call("PUT", "/api/today/answer", a, { value });
    expect(await tick()).toBe(0); // a answered, b's time is two hours ago
    expect(sent).toEqual([]);
  });

  it("reminds of an important day also after answering: a week before, the day before, on the day; never of the own birthday (F-104)", async () => {
    const { a, b } = await pair();
    await call("PUT", "/api/push/subscription", a, { endpoint: `${EP}a` });
    await remind(a, "18:00");
    const today = (await call("GET", "/api/today", a)).json() as { questionId: string };
    const q = questions.find((x) => x.id === today.questionId)!;
    const value = q.type === "text" ? { kind: "text", text: "x" } : q.type === "choice" ? { kind: "choice", index: 1 } : { kind: "scale", value: 3 };
    await call("PUT", "/api/today/answer", a, { value });
    // Today is 7 December. Alex's own birthday tomorrow brings nothing.
    await call("PUT", "/api/config/profile", a, { patch: { birthday: "12-08" } });
    expect(await tick()).toBe(0);
    // Sam's birthday a week ahead (14 December) does, once a day, without payload.
    await call("PUT", "/api/config/profile", b, { patch: { birthday: "1992-12-14" } });
    await remind(a, "18:01");
    clock += 60_000;
    expect(await tick()).toBe(1);
    expect(await tick()).toBe(0);
    // 9 December: 5 days before; a proposed but not yet agreed day on 10 December brings nothing.
    const answer = async () => {
      const t = (await call("GET", "/api/today", a)).json() as { questionId: string };
      const qq = questions.find((x) => x.id === t.questionId)!;
      const v = qq.type === "text" ? { kind: "text", text: "x" } : qq.type === "choice" ? { kind: "choice", index: 1 } : { kind: "scale", value: 3 };
      expect((await call("PUT", "/api/today/answer", a, { value: v })).statusCode).toBe(200);
    };
    const id = ((await call("POST", "/api/days", b, { title: "Tag-geheim", date: "12-10" })).json() as { days: { id: string }[] }).days[0]!.id;
    clock += 2 * 86_400_000;
    await answer();
    expect(await tick()).toBe(0);
    // 10 December: agreed, on the day itself.
    clock += 86_400_000;
    await call("POST", `/api/days/${id}/agree`, a);
    await answer();
    expect(await tick()).toBe(1);
    expect(sent.length).toBe(2);
  });

  it("each device decides for itself; signing out and unpairing remove subscriptions", async () => {
    const { a, b } = await pair();
    await remind(a);
    expect(await tick()).toBe(0); // no device subscribed
    expect((await call("PUT", "/api/push/subscription", a, { endpoint: `${EP}a` })).json()).toMatchObject({ thisDevice: true });
    expect((await call("DELETE", "/api/push/subscription", a)).json()).toMatchObject({ thisDevice: false });
    await call("PUT", "/api/push/subscription", a, { endpoint: `${EP}a` });
    await call("DELETE", "/api/device", a);
    expect(db.prepare("SELECT COUNT(*) AS n FROM push_sub").get()).toEqual({ n: 0 });
    await call("PUT", "/api/push/subscription", b, { endpoint: `${EP}b` });
    await call("DELETE", "/api/couple", b);
    expect(db.prepare("SELECT COUNT(*) AS n FROM push_sub").get()).toEqual({ n: 0 });
  });

  it("drops a subscription the push service no longer knows", async () => {
    const { a } = await pair();
    await call("PUT", "/api/push/subscription", a, { endpoint: `${EP}a` });
    await remind(a);
    status = 410;
    expect(await tick()).toBe(0);
    expect(db.prepare("SELECT COUNT(*) AS n FROM push_sub").get()).toEqual({ n: 0 });
  });

  it("stores the endpoint encrypted", async () => {
    const { a } = await pair();
    await call("PUT", "/api/push/subscription", a, { endpoint: `${EP}secretpart` });
    const row = db.prepare("SELECT endpoint_enc FROM push_sub").get() as { endpoint_enc: Buffer };
    expect(row.endpoint_enc.toString("latin1")).not.toContain("secretpart");
  });
});

describe("VAPID", () => {
  it("signs an ES256 token for the push service's origin, with the server's address as subject", () => {
    const v = loadVapid(newVapidPrivateKey());
    expect(Buffer.from(v.publicKey, "base64url")).toHaveLength(65);
    const h = vapidHeader(v, "https://fcm.googleapis.com/fcm/send/x", "https://example.test", Date.UTC(2026, 11, 7));
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)!;
    const claims = JSON.parse(Buffer.from(m[2]!, "base64url").toString()) as { aud: string; sub: string; exp: number };
    expect(claims).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "https://example.test" });
    const pub = createPublicKey(v.key);
    expect(verify("sha256", Buffer.from(`${m[1]}.${m[2]}`), { key: pub, dsaEncoding: "ieee-p1363" }, Buffer.from(m[3]!, "base64url"))).toBe(true);
    expect(m[4]).toBe(v.publicKey);
  });
});
