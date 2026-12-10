// M20 (F-101): the plan as a calendar. One calendar per couple; events proposed on a day apply
// after the other person agreed (F-82); own days off whole or half; the other person sees only
// "has the day off" on event days, never the quota (A-25); either person can remove an event.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { FakePayments } from "./payments.js";
import type { VacationPlanView } from "./shared/vacation.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");

let db: DB;
let app: FastifyInstance;
let clock: number;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  log = [];
  ({ app } = await buildApp({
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

const call = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, token: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });

async function pair() {
  const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  return { a, b: (j.json() as { token: string }).token };
}

const plans = async (t: string) => ((await call("GET", "/api/vacation", t)).json() as { plans: VacationPlanView[] }).plans;
const main = async (t: string) => (await plans(t)).find((p) => p.main)!;
const BY = { region: "DE-BY", workdays: [1, 2, 3, 4, 5], halfDays: false };

describe("calendar (M20, F-101)", () => {
  it("one calendar per couple, from the current month, reaching 12 months ahead", async () => {
    const { a, b } = await pair();
    const r = await call("POST", "/api/vacation/main", a, {});
    expect(r.statusCode).toBe(200);
    const m = r.json() as VacationPlanView;
    expect(m).toMatchObject({ main: true, from: "2026-12", to: "2027-12" });
    // The other person gets the same calendar, not a second one.
    expect(((await call("POST", "/api/vacation/main", b, {})).json() as VacationPlanView).id).toBe(m.id);
    expect((await plans(b)).filter((p) => p.main)).toHaveLength(1);
    // Time passes: the range grows.
    clock += 100 * 86_400_000;
    expect((await main(a)).to).toBe("2028-03");
  });

  it("an older plan becomes the calendar and keeps its days", async () => {
    const { a } = await pair();
    const id = ((await call("POST", "/api/vacation", a, { from: "2027-01", to: "2027-06" })).json() as VacationPlanView).id;
    await call("PUT", `/api/vacation/${id}/mine`, a, { wishes: ["2027-03-01"] });
    const m = await main(a);
    expect(m.id).toBe(id);
    expect(m.to).toBe("2027-12");
    expect(m.me.wishes).toEqual(["2027-03-01"]);
  });

  it("an event applies after the other person agreed; the other kind is a new proposal; either removes it", async () => {
    const { a, b } = await pair();
    const id = ((await call("POST", "/api/vacation/main", a, {})).json() as VacationPlanView).id;
    const ev = (t: string, e: object) => call("PUT", `/api/vacation/${id}/event`, t, e);

    let v = (await ev(a, { from: "2027-03-05", to: "2027-03-05", kind: "date", leave: null })).json() as VacationPlanView;
    expect(v.kinds).toEqual([{ day: "2027-03-05", kind: "date", byMe: true, agreed: false, direct: true }]);
    expect(v.matches).toEqual([]);
    // Sam sees the proposal, not yet a shared day.
    let w = await main(b);
    expect(w.kinds).toEqual([{ day: "2027-03-05", kind: "date", byMe: false, agreed: false, direct: true }]);
    expect(w.matches).toEqual([]);
    // Agreeing makes it a shared day: ideas and reviews hang on it like on a heart.
    w = (await ev(b, { from: "2027-03-05", to: "2027-03-05", kind: "date", leave: null })).json() as VacationPlanView;
    expect(w.kinds[0]).toMatchObject({ agreed: true, direct: true });
    expect(w.matches).toEqual(["2027-03-05"]);
    // Another kind is a new proposal, the day is not shared until agreed again.
    w = (await ev(b, { from: "2027-03-05", to: "2027-03-05", kind: "outing", leave: null })).json() as VacationPlanView;
    expect(w.kinds[0]).toMatchObject({ kind: "outing", byMe: true, agreed: false });
    expect(w.matches).toEqual([]);
    // Either person removes it.
    v = (await ev(a, { from: "2027-03-05", to: "2027-03-05", kind: null, leave: null })).json() as VacationPlanView;
    expect(v.kinds).toEqual([]);
  });

  it("a start time is part of the proposal: agreeing keeps it, another time is a new proposal", async () => {
    const { a, b } = await pair();
    const id = ((await call("POST", "/api/vacation/main", a, {})).json() as VacationPlanView).id;
    const ev = (t: string, e: object) => call("PUT", `/api/vacation/${id}/event`, t, e);
    expect((await ev(a, { from: "2027-03-05", to: "2027-03-05", kind: "date", leave: null, time: "25:00" })).statusCode).toBe(400);
    expect((await ev(a, { from: "2027-03-05", to: "2027-03-05", kind: "date", leave: null, time: 1930 })).statusCode).toBe(400);
    await ev(a, { from: "2027-03-05", to: "2027-03-05", kind: "date", leave: null, time: "19:30" });
    expect((await main(b)).kinds[0]).toMatchObject({ time: "19:30", agreed: false });
    // Agreeing without a time keeps it.
    let w = (await ev(b, { from: "2027-03-05", to: "2027-03-05", kind: "date", leave: null })).json() as VacationPlanView;
    expect(w.kinds[0]).toMatchObject({ time: "19:30", agreed: true });
    // Another time is a new proposal by Sam.
    w = (await ev(b, { from: "2027-03-05", to: "2027-03-05", kind: "date", leave: null, time: "20:00" })).json() as VacationPlanView;
    expect(w.kinds[0]).toMatchObject({ time: "20:00", byMe: true, agreed: false });
    // A trip keeps its time on the first day only.
    const v = (await ev(a, { from: "2027-04-05", to: "2027-04-06", kind: "outing", leave: null, time: "08:00" })).json() as VacationPlanView;
    expect(v.kinds.filter((k) => k.day >= "2027-04-05").map((k) => k.time ?? null)).toEqual(["08:00", null]);
    expect(log.join("\n")).not.toContain("19:30");
  });

  it("a trip over several days; own days off whole or half; the other person sees only 'has the day off' on event days", async () => {
    const { a, b } = await pair();
    const id = ((await call("POST", "/api/vacation/main", a, {})).json() as VacationPlanView).id;
    await call("PUT", `/api/vacation/${id}/mine`, a, { settings: BY, quota: { total: 30, used: 0 }, wishes: ["2027-09-01"] });
    const ev = (t: string, e: object) => call("PUT", `/api/vacation/${id}/event`, t, e);
    let v = (await ev(a, { from: "2027-07-05", to: "2027-07-09", kind: "trip", leave: "full" })).json() as VacationPlanView;
    expect(v.kinds.map((k) => k.day)).toEqual(["2027-07-05", "2027-07-06", "2027-07-07", "2027-07-08", "2027-07-09"]);
    expect(v.me.wishes).toEqual(["2027-07-05", "2027-07-06", "2027-07-07", "2027-07-08", "2027-07-09", "2027-09-01"]);
    // Half a day for a date night.
    v = (await ev(a, { from: "2027-03-05", to: "2027-03-05", kind: "date", leave: "half" })).json() as VacationPlanView;
    expect(v.me.halves).toEqual(["2027-03-05"]);

    // Sam has not seen any submitted days, and never the quota: only the event days off.
    const w = await main(b);
    expect(w.partner.wishes).toBeNull();
    expect(w.partner.free).toEqual(["2027-03-05", "2027-07-05", "2027-07-06", "2027-07-07", "2027-07-08", "2027-07-09"]);
    expect(JSON.stringify(w)).not.toContain("2027-09-01");
    expect(JSON.stringify(w)).not.toContain('"total"');

    // Sam agrees and takes the days off as well; the trip is shared, both are off.
    const s = (await ev(b, { from: "2027-07-05", to: "2027-07-09", kind: "trip", leave: "full" })).json() as VacationPlanView;
    expect(s.matches).toEqual(["2027-07-05", "2027-07-06", "2027-07-07", "2027-07-08", "2027-07-09"]);
    expect((await main(a)).partner.free).toEqual(["2027-07-05", "2027-07-06", "2027-07-07", "2027-07-08", "2027-07-09"]);

    // Giving the days back is one's own decision; the event stays.
    v = (await ev(a, { from: "2027-07-08", to: "2027-07-09", kind: "trip", leave: "none" })).json() as VacationPlanView;
    expect(v.me.wishes).toEqual(["2027-07-05", "2027-07-06", "2027-07-07", "2027-09-01"]);
    expect(v.matches).toContain("2027-07-09");
  });

  it("a day off without leave (overtime): off for the calendar, private which kind of day off", async () => {
    const { a, b } = await pair();
    const id = ((await call("POST", "/api/vacation/main", a, {})).json() as VacationPlanView).id;
    await call("PUT", `/api/vacation/${id}/mine`, a, { settings: BY, quota: { total: 30, used: 0 } });
    const ev = (e: object) => call("PUT", `/api/vacation/${id}/event`, a, e);
    let v = (await ev({ from: "2027-05-03", to: "2027-05-04", kind: "outing", leave: "full", comp: true })).json() as VacationPlanView;
    expect(v.me.wishes).toEqual(["2027-05-03", "2027-05-04"]);
    expect(v.me.comp).toEqual(["2027-05-03", "2027-05-04"]);
    v = (await ev({ from: "2027-05-07", to: "2027-05-07", kind: "date", leave: "half", comp: true })).json() as VacationPlanView;
    expect(v.me.comp).toEqual(["2027-05-03", "2027-05-04", "2027-05-07"]);
    // Sam sees the days off, not how they are taken.
    const w = await main(b);
    expect(w.partner.free).toEqual(["2027-05-03", "2027-05-04", "2027-05-07"]);
    expect(JSON.stringify(w)).not.toContain('"comp":["2027');
    // Taking a day as leave again, or giving it back, drops it from the list.
    v = (await ev({ from: "2027-05-04", to: "2027-05-04", kind: "outing", leave: "full" })).json() as VacationPlanView;
    expect(v.me.comp).toEqual(["2027-05-03", "2027-05-07"]);
    v = (await call("PUT", `/api/vacation/${id}/mine`, a, { wishes: ["2027-05-04"] })).json() as VacationPlanView;
    expect(v.me.comp).toEqual(["2027-05-07"]);
    expect((await ev({ from: "2027-05-03", to: "2027-05-03", kind: "outing", leave: "full", comp: "yes" })).statusCode).toBe(400);
  });

  it("rejects what does not fit", async () => {
    const { a } = await pair();
    const id = ((await call("POST", "/api/vacation/main", a, {})).json() as VacationPlanView).id;
    const ev = (e: object) => call("PUT", `/api/vacation/${id}/event`, a, e);
    expect((await ev({ from: "2027-03-05", to: "2027-03-04", kind: "date", leave: null })).statusCode).toBe(400);
    expect((await ev({ from: "2027-01-01", to: "2027-03-01", kind: "trip", leave: null })).statusCode).toBe(400);
    expect((await ev({ from: "2030-01-01", to: "2030-01-01", kind: "trip", leave: null })).statusCode).toBe(400);
    expect((await ev({ from: "2027-03-05", to: "2027-03-05", kind: "party", leave: null })).statusCode).toBe(400);
    expect((await ev({ from: "2027-03-05", to: "2027-03-05", kind: "date", leave: "most" })).statusCode).toBe(400);
    expect((await ev({ from: "2027-03-05", to: "2027-03-05", kind: "date", leave: null, who: "Sam" })).statusCode).toBe(400);
  });

  it("unpairing deletes the calendar; nothing of it in the log", async () => {
    const { a } = await pair();
    const id = ((await call("POST", "/api/vacation/main", a, {})).json() as VacationPlanView).id;
    await call("PUT", `/api/vacation/${id}/event`, a, { from: "2027-03-05", to: "2027-03-05", kind: "date", leave: "half" });
    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect((db.prepare("SELECT COUNT(*) AS n FROM vacation_plan").get() as { n: number }).n).toBe(0);
    expect(log.join("\n")).not.toContain("2027-03-05");
  });
});
