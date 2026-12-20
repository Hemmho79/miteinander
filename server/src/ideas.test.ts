// Ideas for a heart day (F-93, M17a): only on agreed heart days; a "no" of either person
// excludes without saying whose; a veto hides for both without a sender; a random share is left
// out every day; Plus after the trial; nothing in logs; unpairing deletes the vetoes.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { FakePayments } from "./payments.js";
import type { EventHub } from "./events.js";
import { loadIdeas, type IdeasView } from "./ideas.js";
import { CANDIDATES, MAX_ROUNDS, ROTATION_DROP, candidates, rank, type Idea } from "./shared/ideas.js";
import type { VacationPlanView } from "./shared/vacation.js";
import type { PreferencesView } from "./shared/preferences.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const ideas = loadIdeas(path.resolve(__dirname, "../../content/ideas.json"));
const byId = new Map(ideas.map((i) => [i.id, i]));
const personal = () => randomBytes(32).toString("base64url");
const DAY = 86_400_000;

let db: DB;
let app: FastifyInstance;
let hub: EventHub;
let clock: number;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 8, 10, 0, 0);
  log = [];
  ({ app, hub } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
    db,
    questions,
    ideas,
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

const call = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, token: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });

const DAYS = ["2027-08-04", "2027-08-05"];

/** A couple with two agreed heart days of the given kind. */
async function heartDays(kind: "trip" | "outing" | "date") {
  const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  const b = (j.json() as { token: string }).token;
  const id = ((await call("POST", "/api/vacation", a, { from: "2027-01", to: "2027-12" })).json() as VacationPlanView).id;
  for (const t of [a, b]) {
    await call("PUT", `/api/vacation/${id}/mine`, t, { wishes: DAYS });
    await call("PUT", `/api/vacation/${id}/submit`, t, { submitted: true });
  }
  for (const d of DAYS) {
    await call("PUT", `/api/vacation/${id}/kind`, a, { day: d, kind });
    await call("PUT", `/api/vacation/${id}/kind`, b, { day: d, kind });
  }
  return { a, b, id };
}
const get = (t: string, id: string, day = DAYS[0], round = 0) => call("GET", `/api/vacation/${id}/ideas?day=${day}&round=${round}`, t);
const ideasOf = async (t: string, id: string, round = 0) => ((await get(t, id, DAYS[0], round)).json() as IdeasView).ideas;
const allRounds = async (t: string, id: string) => {
  const out = new Set<string>();
  for (let r = 0; r < MAX_ROUNDS; r++) for (const i of await ideasOf(t, id, r)) out.add(i);
  return out;
};

describe("ideas", () => {
  it("only on agreed heart days, of the agreed kind, the same for both (F-93)", async () => {
    const { a, b, id } = await heartDays("outing");
    const r = await get(a, id);
    expect(r.statusCode).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    const v = r.json() as IdeasView;
    expect(v.ideas.length).toBeGreaterThan(0);
    expect(v.ideas.length).toBeLessThanOrEqual(CANDIDATES);
    for (const i of v.ideas) expect(byId.get(i)!.area).toBe("outing");
    expect(await ideasOf(b, id)).toEqual(v.ideas);
    // Other rounds, other order or ideas; the round is limited.
    expect(await ideasOf(a, id, 1)).not.toEqual(v.ideas);
    expect((await get(a, id, DAYS[0], MAX_ROUNDS)).statusCode).toBe(400);
    // Not a heart day, or the kind only proposed: nothing.
    expect((await get(a, id, "2027-08-06")).statusCode).toBe(409);
    await call("PUT", `/api/vacation/${id}/kind`, a, { day: DAYS[1], kind: "date" });
    expect((await get(a, id, DAYS[1])).statusCode).toBe(409);
  });

  it("a no of either person excludes, and nothing tells whose (F-92, F-93)", async () => {
    const { a, b, id } = await heartDays("date");
    const before = await allRounds(b, id);
    const home = [...before].filter((i) => byId.get(i)!.tags.includes("atHome"));
    expect(home.length).toBeGreaterThan(0);
    await call("PUT", "/api/preferences", a, { consent: true, answers: { atHome: "no" } });
    const after = await allRounds(b, id);
    for (const i of after) expect(byId.get(i)!.tags).not.toContain("atHome");
    // B's responses never carry an answer, a "no", a preference id or the other person.
    const raw = (await get(b, id)).body + (await call("GET", "/api/preferences", b)).body;
    expect(raw).not.toContain('"no"');
    expect(raw).not.toContain("atHome");
    expect(raw).not.toMatch(/Alex|byMe|member/);
    // A sees the same: the response does not depend on who asks.
    expect(await ideasOf(a, id)).toEqual(await ideasOf(b, id));
  });

  it("a veto hides an idea for both without a sender; either can undo it; live signal (F-93)", async () => {
    const { a, b, id } = await heartDays("date");
    const groupId = (db.prepare("SELECT grp_id FROM vacation_plan WHERE id = ?").get(id) as { grp_id: string }).grp_id;
    const events: string[] = [];
    hub.subscribe(groupId, (e) => events.push(e));
    const first = (await ideasOf(a, id))[0]!;
    const r = await call("PUT", "/api/ideas/veto", a, { idea: first });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ vetoed: [first] });
    expect(events).toEqual(["ideas"]);
    expect(await allRounds(b, id)).not.toContain(first);
    const vb = (await get(b, id)).json() as IdeasView;
    expect(vb.vetoed).toEqual([first]);
    expect(JSON.stringify(vb)).not.toMatch(/Alex|byMe|by"/);
    expect(Object.keys(db.prepare("SELECT * FROM idea_veto").get() as object).sort()).toEqual(["created_at", "grp_id", "idea_id"]);
    expect((await call("DELETE", "/api/ideas/veto", b, { idea: first })).json()).toEqual({ vetoed: [] });
    expect((await call("PUT", "/api/ideas/veto", a, { idea: "nope" })).statusCode).toBe(400);
  });

  it("Plus after the trial; nothing in logs; export and unpairing (F-42, F-44)", async () => {
    const { a, b, id } = await heartDays("outing");
    const idea = (await ideasOf(a, id))[0]!;
    await call("PUT", "/api/ideas/veto", b, { idea });
    const exp = (await call("GET", "/api/export", a)).json() as { ideas: { vetoed: string[] } };
    expect(exp.ideas.vetoed).toEqual([idea]);
    expect(log.join("\n")).not.toContain(idea);
    expect(log.join("\n")).not.toContain(DAYS[0]);
    clock += 15 * DAY;
    expect((await get(a, id)).statusCode).toBe(402);
    expect((await call("PUT", "/api/ideas/veto", a, { idea })).statusCode).toBe(402);
    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM idea_veto").get()).toEqual({ n: 0 });
  });

  it("a wrong place or an idea can be reported, only with fixed reasons (F-62)", async () => {
    const { a } = await heartDays("outing");
    expect((await call("POST", "/api/report", a, { questionId: "place:Q1001", reason: "mistake" })).statusCode).toBe(200);
    expect((await call("POST", "/api/report", a, { questionId: "date01", reason: "unsuitable" })).statusCode).toBe(200);
    expect((await call("POST", "/api/report", a, { questionId: "place:<script>", reason: "mistake" })).statusCode).toBe(400);
    expect((await call("POST", "/api/report", a, { questionId: "place:Q1", reason: "free text" })).statusCode).toBe(400);
  });

  it("travel: only the shared modes and the shorter limit, and only when both set it (F-92)", async () => {
    const { a, b } = await heartDays("outing");
    await call("PUT", "/api/preferences", a, { consent: true, travel: { modes: ["transit", "car", "walk"], maxTime: 120 } });
    let vb = (await call("GET", "/api/preferences", b)).json() as PreferencesView;
    expect(vb.travelTogether).toBeNull();
    expect(JSON.stringify(vb)).not.toMatch(/car|transit|120/);
    await call("PUT", "/api/preferences", b, { consent: true, travel: { modes: ["transit", "bike"], maxTime: 60 } });
    vb = (await call("GET", "/api/preferences", b)).json() as PreferencesView;
    expect(vb.travel).toEqual({ modes: ["transit", "bike"], maxTime: 60 });
    expect(vb.travelTogether).toEqual({ modes: ["transit"], maxTime: 60 });
    expect(JSON.stringify(vb)).not.toMatch(/car|walk|120/);
    expect((await call("PUT", "/api/preferences", a, { travel: { modes: ["plane"], maxTime: 60 } })).statusCode).toBe(400);
    expect((await call("PUT", "/api/preferences", a, { travel: { modes: [], maxTime: 45 } })).statusCode).toBe(400);
    await call("PUT", "/api/preferences", a, { travel: null });
    expect(((await call("GET", "/api/preferences", b)).json() as PreferencesView).travelTogether).toBeNull();
  });
});

describe("idea rules (pure)", () => {
  const opts = { area: "date" as const, day: "2027-08-04", seed: "g1", round: 0, nos: new Set<string>(), vetoed: new Set<string>(), blockDays: 1 };
  it("the daily drop leaves out about a quarter, the same all day, different on other days", () => {
    const dates = ideas.filter((i) => i.area === "date" && i.seasons.length === 0);
    const kept = (day: string) => new Set(Array.from({ length: MAX_ROUNDS * 5 }, (_, r) => candidates(dates, { ...opts, day, round: r })).flat());
    const k1 = kept("2027-08-04");
    expect(k1.size).toBeLessThan(dates.length);
    expect(k1.size).toBeGreaterThan(dates.length * (1 - ROTATION_DROP) * 0.6);
    expect(kept("2027-08-04")).toEqual(k1);
    expect(kept("2027-08-11")).not.toEqual(k1);
  });
  it("season and block length filter; trips of several days need two heart days", () => {
    const winter = candidates(ideas, { ...opts, area: "outing", day: "2027-01-15", round: 0 });
    for (const i of winter) expect(["", "winter"]).toContain(byId.get(i)!.seasons.length ? byId.get(i)!.seasons.find((s) => s === "winter") ?? "x" : "");
    expect(candidates(ideas, { ...opts, area: "trip", blockDays: 1 })).toEqual([]);
    expect(candidates(ideas, { ...opts, area: "trip", blockDays: 3 }).length).toBeGreaterThan(0);
  });
  it("ranks what both like first and respects the budget", () => {
    const pool: Idea[] = ideas.filter((i) => i.area === "date");
    const ids = pool.map((i) => i.id);
    const ranked = rank(ideas, ids, ["games"], 0);
    expect(ranked[0]!.tags).toContain("games");
    for (const i of ranked) expect(i.budget).toBe(0);
  });
});

describe("idea catalogue (form only; the client approves the content, A-12)", async () => {
  const { FORBIDDEN_DE, FORBIDDEN_EN } = await import("./shared/catalogue.js");
  const { PREF_IDS } = await import("./shared/preferences.js");
  const { PLACE_KINDS } = await import("./shared/ideas.js");
  it("ids unique, tags and place kinds known, plan B indoors in the same area", () => {
    expect(new Set(ideas.map((i) => i.id)).size).toBe(ideas.length);
    for (const i of ideas) {
      for (const t of i.tags) expect(PREF_IDS.has(t), `${i.id} ${t}`).toBe(true);
      for (const k of i.places ?? []) expect((PLACE_KINDS as readonly string[]).includes(k), `${i.id} ${k}`).toBe(true);
      if (i.planB) expect([byId.get(i.planB)?.setting, byId.get(i.planB)?.area]).toEqual(["indoor", i.area]);
    }
  });
  it("gender-neutral texts in both languages, nothing missing (F-85)", () => {
    for (const i of ideas) {
      for (const l of ["de", "en"] as const) {
        expect(i[l].title.length, `${i.id} ${l}`).toBeGreaterThan(3);
        expect(i[l].text.length, `${i.id} ${l}`).toBeGreaterThan(20);
      }
      expect(`${i.de.title} ${i.de.text}`, i.id).not.toMatch(FORBIDDEN_DE);
      expect(`${i.en.title} ${i.en.text}`, i.id).not.toMatch(FORBIDDEN_EN);
    }
  });
  it("ideas from 0 € in every area and ideas for a distance (F-93 checklist)", () => {
    for (const area of ["trip", "outing", "date"]) expect(ideas.some((i) => i.area === area && i.budget === 0), area).toBe(true);
    expect(ideas.filter((i) => i.remote).length).toBeGreaterThanOrEqual(8);
  });
});
