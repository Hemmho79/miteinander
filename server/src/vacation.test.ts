// Shared vacation planning (F-88.8, A-25): private marking, reveal at the same moment, proposal
// confirmed by both, own quota never shared, Plus after the trial, nothing in logs or events.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { FakePayments } from "./payments.js";
import type { EventHub } from "./events.js";
import type { VacationPlanView } from "./shared/vacation.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");
const DAY = 86_400_000;

let db: DB;
let app: FastifyInstance;
let hub: EventHub;
let clock: number;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  log = [];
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

const call = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, token: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });

async function pair() {
  const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  return { a, b: (j.json() as { token: string }).token };
}

const view = async (t: string, id: string) => ((await call("GET", "/api/vacation", t)).json() as { plans: VacationPlanView[] }).plans.find((p) => p.id === id)!;
const BY = { region: "DE-BY", workdays: [1, 2, 3, 4, 5], halfDays: false };
const BE = { region: "DE-BE", workdays: [1, 2, 3, 4, 5], halfDays: true };
const WISH_A = ["2027-08-02", "2027-08-03", "2027-08-04", "2027-08-05"];
const WISH_B = ["2027-08-04", "2027-08-05", "2027-08-06"];

async function planned() {
  const { a, b } = await pair();
  const r = await call("POST", "/api/vacation", a, { from: "2027-01", to: "2027-12" });
  expect(r.statusCode).toBe(200);
  const id = (r.json() as VacationPlanView).id;
  return { a, b, id };
}

describe("vacation planning", () => {
  it("wishes stay hidden until both are done, then are revealed at the same moment (A-02 rule)", async () => {
    const { a, b, id } = await planned();
    expect((await call("PUT", `/api/vacation/${id}/mine`, a, { settings: BY, quota: { total: 30, used: 2.5 }, wishes: WISH_A })).statusCode).toBe(200);
    expect((await call("PUT", `/api/vacation/${id}/done`, a, { done: true })).statusCode).toBe(200);

    // B sees only that A is done, nothing else: not in the view, not in the raw response.
    const raw = (await call("GET", "/api/vacation", b)).body;
    for (const d of WISH_A) expect(raw).not.toContain(d);
    expect(raw).not.toContain("DE-BY");
    const vb = await view(b, id);
    expect(vb.partner).toEqual({ done: true, settings: null, wishes: null, acked: false });
    expect(vb.proposal).toBeNull();

    await call("PUT", `/api/vacation/${id}/mine`, b, { settings: BE, quota: { total: 28, used: 0 }, wishes: WISH_B });
    const done = (await call("PUT", `/api/vacation/${id}/done`, b, { done: true })).json() as VacationPlanView;
    expect(done.phase).toBe("revealed");
    expect(done.partner.wishes).toEqual(WISH_A);
    expect(done.partner.settings).toEqual(BY);
    expect(done.proposal).toEqual(["2027-08-04", "2027-08-05"]);
    const va = await view(a, id);
    expect(va.partner.wishes).toEqual(WISH_B);

    // A-25: the quota never reaches the other person, also not after the reveal.
    const rawA = (await call("GET", "/api/vacation", a)).body;
    expect(rawA).not.toContain('"total":28');
    expect(va.me.quota).toEqual({ total: 30, used: 2.5 });
    // Wishes are fixed after the reveal.
    expect((await call("PUT", `/api/vacation/${id}/mine`, a, { wishes: [] })).statusCode).toBe(409);
    expect((await call("PUT", `/api/vacation/${id}/mine`, a, { quota: { total: 31, used: 2.5 } })).statusCode).toBe(200);

    // A new plan starts with each person's last settings (not the quota).
    const next = ((await call("POST", "/api/vacation", b, { from: "2028-01", to: "2028-12" })).json() as VacationPlanView).id;
    expect((await view(b, next)).me).toMatchObject({ settings: BE, quota: null, wishes: [] });
    expect((await view(a, next)).me.settings).toEqual(BY);
  });

  it("the proposal applies only after both confirmed; a change resets the other's consent (F-82)", async () => {
    const { a, b, id } = await planned();
    for (const [t, w] of [
      [a, WISH_A],
      [b, WISH_B],
    ] as const) {
      await call("PUT", `/api/vacation/${id}/mine`, t, { wishes: w });
      await call("PUT", `/api/vacation/${id}/done`, t, { done: true });
    }
    let v = await view(a, id);
    expect(v.confirmed).toBeNull();
    // A confirmed version 1, but B changed it before confirming: A's consent no longer counts.
    await call("POST", `/api/vacation/${id}/accept`, a, { version: v.proposalVersion });
    const changed = (await call("PUT", `/api/vacation/${id}/proposal`, b, { days: ["2027-08-04", "2027-08-05", "2027-08-06"] })).json() as VacationPlanView;
    expect(changed.me.acked).toBe(true);
    expect(changed.partner.acked).toBe(false);
    expect(changed.confirmed).toBeNull();
    // Confirming an outdated version is refused.
    expect((await call("POST", `/api/vacation/${id}/accept`, a, { version: 1 })).statusCode).toBe(400);
    v = (await call("POST", `/api/vacation/${id}/accept`, a, { version: changed.proposalVersion })).json() as VacationPlanView;
    expect(v.confirmed).toEqual(["2027-08-04", "2027-08-05", "2027-08-06"]);
    expect((await view(b, id)).confirmed).toEqual(v.confirmed);
  });

  it("checks input and keeps everything inside the couple", async () => {
    const { a, b, id } = await planned();
    const bad = [
      { wishes: ["2026-12-31"] }, // outside the plan
      { wishes: ["2027-02-30"] }, // not a real day
      { wishes: ["2027-08-02", "2027-08-02"] },
      { settings: { ...BY, region: "DE-XX" } },
      { settings: { ...BY, workdays: [] } },
      { quota: { total: -1, used: 0 } },
      { quota: { total: 30.3, used: 0 } },
      { other: 1 },
    ];
    for (const p of bad) expect((await call("PUT", `/api/vacation/${id}/mine`, a, p)).statusCode, JSON.stringify(p)).toBe(400);
    expect((await call("POST", "/api/vacation", a, { from: "2027-01", to: "2029-02" })).statusCode).toBe(400);
    expect((await call("POST", "/api/vacation", a, { from: "2027-05", to: "2027-01" })).statusCode).toBe(400);
    // Another couple cannot see or touch the plan.
    const other = await pair();
    expect((await call("PUT", `/api/vacation/${id}/mine`, other.a, { wishes: [] })).statusCode).toBe(404);
    expect((await call("GET", "/api/vacation", other.a)).json()).toEqual({ plans: [] });
    // Either person may delete it.
    expect((await call("DELETE", `/api/vacation/${id}`, b)).statusCode).toBe(200);
    expect((await call("GET", "/api/vacation", a)).json()).toEqual({ plans: [] });
  });

  it("needs a partner; after the trial changes need Plus, reading and deleting stay free (F-88.8)", async () => {
    const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
    const solo = (c.json() as { token: string }).token;
    expect((await call("POST", "/api/vacation", solo, { from: "2027-01", to: "2027-12" })).statusCode).toBe(409);

    const { a, id } = await planned();
    clock += 15 * DAY;
    expect((await call("PUT", `/api/vacation/${id}/mine`, a, { wishes: WISH_A })).statusCode).toBe(402);
    expect((await call("POST", "/api/vacation", a, { from: "2027-01", to: "2027-12" })).statusCode).toBe(402);
    expect((await call("GET", "/api/vacation", a)).statusCode).toBe(200);
    expect((await call("DELETE", `/api/vacation/${id}`, a)).statusCode).toBe(200);
  });

  it("events carry no content; logs hold no wishes, quota or region; unpairing deletes the plans (F-42)", async () => {
    const { a, b, id } = await planned();
    const groupId = (db.prepare("SELECT grp_id FROM vacation_plan WHERE id = ?").get(id) as { grp_id: string }).grp_id;
    const events: string[] = [];
    hub.subscribe(groupId, (e) => events.push(e));
    await call("PUT", `/api/vacation/${id}/mine`, a, { settings: BY, quota: { total: 30, used: 0 }, wishes: WISH_A });
    await call("PUT", `/api/vacation/${id}/done`, a, { done: true });
    expect(events).toEqual(["vacation"]); // only "done", never the wishes themselves
    const all = log.join("\n");
    for (const s of [...WISH_A, "DE-BY", '"total"']) expect(all).not.toContain(s);
    // Stored encrypted.
    const row = db.prepare("SELECT wishes_enc FROM vacation_member WHERE plan_id = ?").get(id) as { wishes_enc: Buffer };
    expect(row.wishes_enc.toString("latin1")).not.toContain("2027-08");
    // Own data in the export, never the other person's.
    await call("PUT", `/api/vacation/${id}/mine`, b, { wishes: WISH_B });
    const exp = (await call("GET", "/api/export", a)).json() as { vacation: { wishes: string[]; quota: unknown }[] };
    expect(exp.vacation[0]!.wishes).toEqual(WISH_A);
    expect(JSON.stringify(exp)).not.toContain("2027-08-06");

    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM vacation_plan").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM vacation_member").get()).toEqual({ n: 0 });
  });
});

describe("vacation planning in rounds (F-91)", () => {
  async function round(a: string, b: string, id: string, wa: string[], wb: string[]) {
    for (const [t, w] of [
      [a, wa],
      [b, wb],
    ] as const) {
      await call("PUT", `/api/vacation/${id}/mine`, t, { wishes: w });
      await call("PUT", `/api/vacation/${id}/done`, t, { done: true });
    }
  }
  async function confirmBoth(a: string, b: string, id: string) {
    const v = await view(a, id);
    await call("POST", `/api/vacation/${id}/accept`, a, { version: v.proposalVersion });
    return (await call("POST", `/api/vacation/${id}/accept`, b, { version: v.proposalVersion })).json() as VacationPlanView;
  }

  it("a new round starts only after both confirmed, keeps the confirmed days and hides the new wishes until both are done", async () => {
    const { a, b, id } = await planned();
    await round(a, b, id, WISH_A, WISH_B);
    // Not yet confirmed by both: no new round.
    expect((await call("POST", `/api/vacation/${id}/round`, a, { round: 1 })).statusCode).toBe(409);
    expect((await confirmBoth(a, b, id)).confirmed).toEqual(["2027-08-04", "2027-08-05"]);

    // A wrong round number is refused (two people starting at once start one round, not two).
    expect((await call("POST", `/api/vacation/${id}/round`, a, { round: 2 })).statusCode).toBe(400);
    const r2 = (await call("POST", `/api/vacation/${id}/round`, a, { round: 1 })).json() as VacationPlanView;
    expect(r2).toMatchObject({ round: 2, phase: "marking", proposal: null, confirmed: ["2027-08-04", "2027-08-05"] });
    expect(r2.me).toMatchObject({ wishes: [], done: false, acked: false });
    expect((await call("POST", `/api/vacation/${id}/round`, b, { round: 1 })).statusCode).toBe(400);

    // Round 2: A marks new days and is done. B sees nothing of them (A-02 rule), and no longer
    // the wishes of round 1 either: only the confirmed days.
    const A2 = ["2027-10-11", "2027-10-12", "2027-10-13", "2027-08-04"];
    await call("PUT", `/api/vacation/${id}/mine`, a, { wishes: A2 });
    await call("PUT", `/api/vacation/${id}/done`, a, { done: true });
    const raw = (await call("GET", "/api/vacation", b)).body;
    for (const d of ["2027-10-11", "2027-10-12", "2027-10-13", "2027-08-02", "2027-08-03", "2027-08-06"]) expect(raw).not.toContain(d);
    const vb = await view(b, id);
    expect(vb.partner).toMatchObject({ done: true, wishes: null, settings: null });

    // Both done: matches without the days already confirmed, then confirmed days grow.
    await call("PUT", `/api/vacation/${id}/mine`, b, { wishes: ["2027-10-12", "2027-10-13", "2027-10-14", "2027-08-04"] });
    await call("PUT", `/api/vacation/${id}/done`, b, { done: true });
    expect((await view(a, id)).proposal).toEqual(["2027-10-12", "2027-10-13"]);
    // Until both confirm, the confirmed days stay those of round 1 (F-82).
    const v = await view(a, id);
    await call("POST", `/api/vacation/${id}/accept`, a, { version: v.proposalVersion });
    expect((await view(b, id)).confirmed).toEqual(["2027-08-04", "2027-08-05"]);
    const done = (await call("POST", `/api/vacation/${id}/accept`, b, { version: v.proposalVersion })).json() as VacationPlanView;
    expect(done.confirmed).toEqual(["2027-08-04", "2027-08-05", "2027-10-12", "2027-10-13"]);
    expect((await view(a, id)).confirmed).toEqual(done.confirmed);

    // Changing the round-2 plan may drop its own days, never those of round 1.
    await call("PUT", `/api/vacation/${id}/proposal`, b, { days: ["2027-10-13"] });
    const changed = await confirmBoth(a, b, id);
    expect(changed.confirmed).toEqual(["2027-08-04", "2027-08-05", "2027-10-13"]);
  });

  it("the quota stays private in every round; nothing personal in the log; unpairing deletes the rounds", async () => {
    const { a, b, id } = await planned();
    await call("PUT", `/api/vacation/${id}/mine`, a, { quota: { total: 30, used: 4 } });
    await round(a, b, id, WISH_A, WISH_B);
    await confirmBoth(a, b, id);
    await call("POST", `/api/vacation/${id}/round`, b, { round: 1 });
    const raw = (await call("GET", "/api/vacation", b)).body;
    expect(raw).not.toContain('"total":30');
    expect((await view(a, id)).me.quota).toEqual({ total: 30, used: 4 });
    expect(log.join("\n")).not.toMatch(/2027-08|"total"/);
    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect((db.prepare("SELECT COUNT(*) AS n FROM vacation_plan").get() as { n: number }).n).toBe(0);
  });
});
