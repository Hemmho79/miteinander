import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import type { ConfigView } from "./config.service.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");

let db: DB;
let app: FastifyInstance;
let log: string[];
let clock: number;

beforeEach(async () => {
  db = openDb(":memory:");
  log = [];
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
    db,
    questions,
    version: "test",
    now: () => clock,
    logStream: { write: (l: string) => void log.push(l) },
  }));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "PUT" | "POST", url: string, token: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });
const view = async (token: string) => (await call("GET", "/api/config", token)).json() as ConfigView;

async function pair() {
  const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  return { a, b: (j.json() as { token: string }).token };
}

describe("own data (F-82, A-23)", () => {
  it("each person sets only their own name and profile; the other only sees it", async () => {
    const { a, b } = await pair();
    expect((await call("PUT", "/api/config/name", a, { name: "Alexandra" })).statusCode).toBe(200);
    expect((await call("PUT", "/api/config/profile", a, { patch: { nickname: "Lexi", petName: "Bärchen" } })).statusCode).toBe(200);

    const vb = await view(b);
    expect(vb.partner?.name).toBe("Alexandra");
    expect(vb.partner?.profile).toEqual({ nickname: "Lexi", petName: "Bärchen" });
    expect(vb.me.name).toBe("Sam");
    // There is no parameter that addresses another member: whatever B sends changes B only.
    await call("PUT", "/api/config/profile", b, { patch: { nickname: "Sammy" }, memberId: "anything" });
    expect((await view(a)).me.profile.nickname).toBe("Lexi");
    expect((await call("PUT", "/api/config/profile", b, { patch: { memberId: "x" } })).statusCode).toBe(400);
  });

  it("the pet name can be hidden by the person it is meant for, on their side only", async () => {
    const { a, b } = await pair();
    await call("PUT", "/api/config/profile", a, { patch: { petName: "Schatz" } });
    await call("PUT", "/api/config/profile", b, { patch: { hidePetName: true } });
    expect((await view(b)).me.profile.hidePetName).toBe(true);
    expect((await view(a)).partner?.profile).not.toHaveProperty("hidePetName");
  });

  it("optional steps need consent; without it nothing is stored, revoking deletes (N-01)", async () => {
    const { a, b } = await pair();
    const r = await call("PUT", "/api/config/profile", a, { patch: { pronouns: "they" } });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toEqual({ error: "consent_required" });
    expect((await view(a)).me.profile).toEqual({});

    await call("PUT", "/api/config/consent", a, { step: "pronouns", granted: true });
    await call("PUT", "/api/config/profile", a, { patch: { pronouns: "they", salutation: "neutral", nickname: "Lexi" } });
    expect((await view(b)).partner?.profile).toEqual({ pronouns: "they", salutation: "neutral", nickname: "Lexi" });

    await call("PUT", "/api/config/consent", a, { step: "pronouns", granted: false });
    expect((await view(b)).partner?.profile).toEqual({ nickname: "Lexi" });
    const consents = db.prepare("SELECT step, granted FROM consent_log").all();
    expect(consents).toEqual([
      { step: "pronouns", granted: 1 },
      { step: "pronouns", granted: 0 },
    ]);
  });
});

describe("shared data (F-82, A-13)", () => {
  async function consentAll(...tokens: string[]) {
    for (const t of tokens) for (const step of ["relationship", "dynamic", "rituals"]) await call("PUT", "/api/config/consent", t, { step, granted: true });
  }

  it("applies only after both agreed, and both agreements are logged before", async () => {
    const { a, b } = await pair();
    await consentAll(a, b);
    await call("POST", "/api/config/propose", a, { field: "relationship", value: { form: "queerCouple", text: "Wir zwei" } });
    let va = await view(a);
    expect(va.shared.relationship).toBeUndefined();
    expect(va.proposals.relationship).toMatchObject({ byMe: true, ackedByMe: true, ackedByPartner: false });
    const vb = await view(b);
    expect(vb.proposals.relationship).toMatchObject({ byMe: false, ackedByMe: false, ackedByPartner: true, value: { form: "queerCouple", text: "Wir zwei" } });

    // A agreeing again does not apply it: one side alone is never enough.
    await call("POST", "/api/config/accept", a, { field: "relationship" });
    expect((await view(a)).shared.relationship).toBeUndefined();

    await call("POST", "/api/config/accept", b, { field: "relationship" });
    va = await view(a);
    expect(va.shared.relationship).toEqual({ form: "queerCouple", text: "Wir zwei" });
    expect(va.proposals.relationship).toBeUndefined();

    const entries = db.prepare("SELECT member_id, field, action FROM config_log WHERE field = 'relationship' ORDER BY id").all() as { member_id: string | null; action: string }[];
    const actions = entries.map((e) => e.action);
    expect(actions.indexOf("applied")).toBeGreaterThan(actions.lastIndexOf("agree"));
    const agreeing = new Set(entries.filter((e) => e.action === "agree").map((e) => e.member_id));
    expect(agreeing.size).toBe(2);
    // Logs hold no content.
    const raw = JSON.stringify(db.prepare("SELECT * FROM config_log").all()) + log.join("\n");
    expect(raw).not.toContain("Wir zwei");
    expect(raw).not.toContain("queerCouple");
  });

  it("a changed proposal resets the other agreement; decline and withdraw work", async () => {
    const { a, b } = await pair();
    await consentAll(a, b);
    await call("POST", "/api/config/propose", a, { field: "rituals", value: { time: "21:00" } });
    await call("POST", "/api/config/propose", b, { field: "rituals", value: { time: "21:30", since: "2020-05-01" } });
    expect((await view(a)).proposals.rituals).toMatchObject({ byMe: false, ackedByMe: false, ackedByPartner: true });
    await call("POST", "/api/config/reject", a, { field: "rituals" });
    expect((await view(b)).proposals.rituals).toBeUndefined();
    expect((await view(b)).shared.rituals).toBeUndefined();
  });

  it("needs consent to propose or agree; revoking removes the shared value for both", async () => {
    const { a, b } = await pair();
    expect((await call("POST", "/api/config/propose", a, { field: "dynamic", value: { kind: "equal" } })).statusCode).toBe(409);
    await consentAll(a);
    await call("POST", "/api/config/propose", a, { field: "dynamic", value: { kind: "equal" } });
    expect((await call("POST", "/api/config/accept", b, { field: "dynamic" })).statusCode).toBe(409);
    await consentAll(b);
    await call("POST", "/api/config/accept", b, { field: "dynamic" });
    expect((await view(a)).shared.dynamic).toEqual({ kind: "equal" });
    await call("PUT", "/api/config/consent", b, { step: "dynamic", granted: false });
    expect((await view(a)).shared.dynamic).toBeUndefined();
  });

  it("either person can remove a shared value alone", async () => {
    const { a, b } = await pair();
    await call("POST", "/api/config/propose", a, { field: "lock", value: { place: "cologne", hands: "mixed" } });
    await call("POST", "/api/config/accept", b, { field: "lock" });
    expect((await view(a)).shared.lock).toEqual({ place: "cologne", hands: "mixed" });
    await call("POST", "/api/config/remove", b, { field: "lock" });
    expect((await view(a)).shared.lock).toBeUndefined();
  });

  it("rejects invalid values and shared data before pairing", async () => {
    const { a } = await pair();
    await consentAll(a);
    for (const value of [{ time: "25:00" }, { since: "gestern" }, {}, { time: "20:00", extra: 1 }]) {
      expect((await call("POST", "/api/config/propose", a, { field: "rituals", value })).statusCode).toBe(400);
    }
    expect((await call("POST", "/api/config/propose", a, { field: "lock", value: { place: "moon", hands: "mixed" } })).statusCode).toBe(400);
    const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Solo", tz: "UTC", personalAuth: personal() } });
    const lonely = (c.json() as { token: string }).token;
    expect((await call("POST", "/api/config/propose", lonely, { field: "lock", value: { place: "cologne", hands: "neutral" } })).statusCode).toBe(409);
  });
});

describe("topic exclusion (F-81 step 5)", () => {
  it("one person is enough, applies to both, and the other never sees it", async () => {
    const { a, b } = await pair();
    await call("PUT", "/api/config/consent", a, { step: "rituals", granted: true });
    const all = ["everyday", "memories", "appreciation", "future", "fun", "values"];
    await call("PUT", "/api/config/profile", a, { patch: { excludedTopics: all } });
    // B sees nothing of it, not even that a topic is excluded.
    const vb = await view(b);
    expect(JSON.stringify(vb)).not.toContain("excluded");
    for (const t of all) expect(JSON.stringify(vb)).not.toContain(t);
    // Today's question for both comes only from the remaining topic.
    for (let d = 0; d < 5; d++) {
      const qa = (await call("GET", "/api/today", a)).json() as { questionId: string };
      const qb = (await call("GET", "/api/today", b)).json() as { questionId: string };
      expect(qb.questionId).toBe(qa.questionId);
      const q = questions.find((x) => x.id === qa.questionId)!;
      expect(q.tags.some((t) => all.includes(t))).toBe(false);
      clock += 24 * 60 * 60 * 1000;
    }
  });

  it("an untouched question of today is replaced when its topic gets excluded", async () => {
    const { a } = await pair();
    const before = (await call("GET", "/api/today", a)).json() as { questionId: string };
    const tag = questions.find((q) => q.id === before.questionId)!.tags[0]!;
    await call("PUT", "/api/config/consent", a, { step: "rituals", granted: true });
    await call("PUT", "/api/config/profile", a, { patch: { excludedTopics: [tag] } });
    const after = (await call("GET", "/api/today", a)).json() as { questionId: string };
    expect(questions.find((q) => q.id === after.questionId)!.tags).not.toContain(tag);
  });
});

describe("dialog end and history (F-81, F-83, F-84)", () => {
  it("records who finished; versions only when the lock changes", async () => {
    const { a, b } = await pair();
    await call("POST", "/api/config/finish", a);
    expect((await view(b)).partner?.done).toBe(true);
    expect((await view(b)).me.done).toBe(false);
    await call("POST", "/api/config/finish", b);
    let v = await view(a);
    expect(v.versions).toHaveLength(1);
    expect(v.versions[0]!.names).toEqual(["Alex", "Sam"]);
    await call("PUT", "/api/config/profile", b, { patch: { nickname: "Sammy" } });
    await call("PUT", "/api/config/profile", b, { patch: { petName: "Schatz" } }); // not on the lock
    v = await view(a);
    expect(v.versions.map((x) => x.names)).toEqual([
      ["Alex", "Sammy"],
      ["Alex", "Sam"],
    ]);
  });

  it("stores profiles, shared values and versions only encrypted", async () => {
    const { a, b } = await pair();
    await call("PUT", "/api/config/profile", a, { patch: { nickname: "GEHEIM-NICK" } });
    await call("POST", "/api/config/propose", a, { field: "lock", value: { place: "harbor", hands: "neutral" } });
    await call("POST", "/api/config/accept", b, { field: "lock" });
    // Buffers as raw text, so plaintext would be found.
    const dump = [db.prepare("SELECT * FROM member").all(), db.prepare("SELECT * FROM shared_value").all(), db.prepare("SELECT * FROM config_version").all()]
      .flat()
      .flatMap((row) => Object.values(row as Record<string, unknown>))
      .map((v) => (Buffer.isBuffer(v) ? v.toString("latin1") : String(v)))
      .join("|");
    expect(dump.length).toBeGreaterThan(100);
    expect(dump).not.toContain("GEHEIM-NICK");
    expect(dump).not.toContain("harbor");
    expect(log.join("\n")).not.toContain("GEHEIM-NICK");
  });
});

describe("distance mode (F-21, M13)", () => {
  it("own time zone and hours are set alone and only shown to the other person", async () => {
    const { a, b } = await pair();
    // No consent step needed: a time zone is no special category (N-01).
    expect((await call("PUT", "/api/config/profile", a, { patch: { timeZone: "America/New_York", reachableFrom: "18:00", reachableTo: "22:30" } })).statusCode).toBe(200);
    expect((await view(b)).partner?.profile).toMatchObject({ timeZone: "America/New_York", reachableFrom: "18:00", reachableTo: "22:30" });
    for (const bad of [{ timeZone: "Mars/Olympus" }, { reachableFrom: "25:00" }, { timeZone: 7 }, { location: "52.5,13.4" }]) {
      expect((await call("PUT", "/api/config/profile", a, { patch: bad })).statusCode).toBe(400);
    }
    await call("PUT", "/api/config/profile", a, { patch: { timeZone: null, reachableFrom: null, reachableTo: null } });
    expect((await view(b)).partner?.profile.timeZone).toBeUndefined();
  });

  it("the next meeting and the rough distance apply only after both agreed (F-82)", async () => {
    const { a, b } = await pair();
    expect((await call("POST", "/api/config/propose", a, { field: "meeting", value: { date: "2026-12-24", time: "18:00", tz: "Europe/Berlin" } })).statusCode).toBe(200);
    expect((await view(a)).shared.meeting).toBeUndefined();
    await call("POST", "/api/config/accept", b, { field: "meeting" });
    expect((await view(a)).shared.meeting).toEqual({ date: "2026-12-24", time: "18:00", tz: "Europe/Berlin" });

    await call("POST", "/api/config/propose", b, { field: "distance", value: { range: "500to2000" } });
    expect((await view(a)).shared.distance).toBeUndefined();
    await call("POST", "/api/config/accept", a, { field: "distance" });
    expect((await view(b)).shared.distance).toEqual({ range: "500to2000" });

    for (const [field, value] of [
      ["meeting", { date: "2026-02-30", tz: "Europe/Berlin" }],
      ["meeting", { date: "2026-12-24", tz: "Nowhere/City" }],
      ["meeting", { date: "2026-12-24", tz: "Europe/Berlin", place: "Bahnhof" }],
      ["distance", { range: "123km" }],
      ["distance", { range: "under100", lat: 52.5 }],
    ] as const) {
      expect((await call("POST", "/api/config/propose", a, { field, value })).statusCode).toBe(400);
    }
    // No content of these values in the log.
    expect(log.join("\n")).not.toMatch(/2026-12-24|500to2000|New_York/);
  });
});
