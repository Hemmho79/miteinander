// Shared vacation planning (F-88.8, F-91, A-25): private until "submit", then live; matches are
// shared at once; the kind of a day applies after both agreed (F-82); withdrawing is one-sided
// and free (E-02); own quota never shared; Plus after the trial; nothing in logs or events.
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

const submit = (t: string, id: string, on = true) => call("PUT", `/api/vacation/${id}/submit`, t, { submitted: on });
const kind = (t: string, id: string, day: string, k: string | null) => call("PUT", `/api/vacation/${id}/kind`, t, { day, kind: k });

describe("vacation planning", () => {
  it("own days stay private until submitted, then show live; matches apply at once (A-02 rule, F-91)", async () => {
    const { a, b, id } = await planned();
    expect((await call("PUT", `/api/vacation/${id}/mine`, a, { settings: BY, quota: { total: 30, used: 2.5 }, wishes: WISH_A })).statusCode).toBe(200);

    // Before A submits, B gets nothing of it: not in the view, not in the raw response.
    let raw = (await call("GET", "/api/vacation", b)).body;
    for (const d of WISH_A) expect(raw).not.toContain(d);
    expect(raw).not.toContain("DE-BY");
    expect((await view(b, id)).partner).toEqual({ submitted: false, settings: null, wishes: null, free: [] });

    expect((await submit(a, id)).statusCode).toBe(200);
    let vb = await view(b, id);
    expect(vb.partner).toEqual({ submitted: true, settings: BY, wishes: WISH_A, free: [] });
    // B has not submitted: no matches yet, and A sees nothing of B.
    await call("PUT", `/api/vacation/${id}/mine`, b, { settings: BE, quota: { total: 28, used: 0 }, wishes: WISH_B });
    expect(vb.matches).toEqual([]);
    raw = (await call("GET", "/api/vacation", a)).body;
    expect(raw).not.toContain("2027-08-06");
    expect(raw).not.toContain("DE-BE");

    // Both submitted: matches at once, without a confirmation.
    vb = (await submit(b, id)).json() as VacationPlanView;
    expect(vb.matches).toEqual(["2027-08-04", "2027-08-05"]);
    expect((await view(a, id)).matches).toEqual(vb.matches);

    // Live: a later change of A shows to B immediately; a removed day is no longer shared.
    await call("PUT", `/api/vacation/${id}/mine`, a, { wishes: [...WISH_A.filter((d) => d !== "2027-08-05"), "2027-08-06"] });
    vb = await view(b, id);
    expect(vb.partner.wishes).toContain("2027-08-06");
    expect(vb.matches).toEqual(["2027-08-04", "2027-08-06"]);

    // A-25: the quota never reaches the other person.
    const rawA = (await call("GET", "/api/vacation", a)).body;
    expect(rawA).not.toContain('"total":28');
    expect((await view(a, id)).me.quota).toEqual({ total: 30, used: 2.5 });

    // A new plan starts with each person's last settings (not the quota), private.
    const next = ((await call("POST", "/api/vacation", b, { from: "2028-01", to: "2028-12" })).json() as VacationPlanView).id;
    expect((await view(b, next)).me).toMatchObject({ settings: BE, quota: null, wishes: [], submitted: false });
    expect((await view(a, next)).me.settings).toEqual(BY);
  });

  it("withdrawing hides the own days again, one-sided and also without Plus (E-02)", async () => {
    const { a, b, id } = await planned();
    for (const [t, w] of [
      [a, WISH_A],
      [b, WISH_B],
    ] as const) {
      await call("PUT", `/api/vacation/${id}/mine`, t, { settings: BY, wishes: w });
      await submit(t, id);
    }
    await kind(a, id, "2027-08-04", "trip");
    clock += 15 * DAY; // trial over
    expect((await submit(a, id, false)).statusCode).toBe(200);
    const raw = (await call("GET", "/api/vacation", b)).body;
    for (const d of ["2027-08-02", "2027-08-03"]) expect(raw).not.toContain(d);
    const vb = await view(b, id);
    expect(vb.partner).toEqual({ submitted: false, settings: null, wishes: null, free: [] });
    expect(vb.matches).toEqual([]);
    expect(vb.kinds).toEqual([]);
    // The kind is gone, not just hidden.
    expect((db.prepare("SELECT kinds_enc FROM vacation_plan WHERE id = ?").get(id) as { kinds_enc: Buffer | null }).kinds_enc).toBeNull();
    // Submitting again needs Plus after the trial.
    expect((await submit(a, id)).statusCode).toBe(402);
  });

  it("the kind of a shared day applies only after the other agreed; either may change or decline (F-82)", async () => {
    const { a, b, id } = await planned();
    for (const [t, w] of [
      [a, WISH_A],
      [b, WISH_B],
    ] as const) {
      await call("PUT", `/api/vacation/${id}/mine`, t, { wishes: w });
      await submit(t, id);
    }
    // Only shared days get a kind.
    expect((await kind(a, id, "2027-08-02", "trip")).statusCode).toBe(409);
    expect((await kind(a, id, "2027-08-04", "party")).statusCode).toBe(400);

    let va = (await kind(a, id, "2027-08-04", "date")).json() as VacationPlanView;
    expect(va.kinds).toEqual([{ day: "2027-08-04", kind: "date", byMe: true, agreed: false }]);
    // A cannot agree to the own proposal.
    va = (await kind(a, id, "2027-08-04", "date")).json() as VacationPlanView;
    expect(va.kinds[0]!.agreed).toBe(false);
    expect((await view(b, id)).kinds).toEqual([{ day: "2027-08-04", kind: "date", byMe: false, agreed: false }]);
    // B proposes something else instead: a new proposal by B.
    let vb = (await kind(b, id, "2027-08-04", "outing")).json() as VacationPlanView;
    expect(vb.kinds).toEqual([{ day: "2027-08-04", kind: "outing", byMe: true, agreed: false }]);
    va = (await kind(a, id, "2027-08-04", "outing")).json() as VacationPlanView;
    expect(va.kinds).toEqual([{ day: "2027-08-04", kind: "outing", byMe: false, agreed: true }]);
    // Either person may decline it again.
    vb = (await kind(b, id, "2027-08-04", null)).json() as VacationPlanView;
    expect(vb.kinds).toEqual([]);

    // A day that is no longer shared loses its kind for good.
    await kind(a, id, "2027-08-05", "trip");
    await kind(b, id, "2027-08-05", "trip");
    await call("PUT", `/api/vacation/${id}/mine`, b, { wishes: ["2027-08-04"] });
    await call("PUT", `/api/vacation/${id}/mine`, b, { wishes: WISH_B });
    expect((await view(a, id)).kinds).toEqual([]);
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
    expect((await call("PUT", `/api/vacation/${id}/submit`, a, { submitted: "yes" })).statusCode).toBe(400);
    expect((await call("POST", "/api/vacation", a, { from: "2027-01", to: "2029-02" })).statusCode).toBe(400);
    expect((await call("POST", "/api/vacation", a, { from: "2027-05", to: "2027-01" })).statusCode).toBe(400);
    // Another couple cannot see or touch the plan.
    const other = await pair();
    expect((await call("PUT", `/api/vacation/${id}/mine`, other.a, { wishes: [] })).statusCode).toBe(404);
    expect((await submit(other.a, id)).statusCode).toBe(404);
    expect((await kind(other.a, id, "2027-08-04", "trip")).statusCode).toBe(404);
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
    expect((await kind(a, id, "2027-08-04", "trip")).statusCode).toBe(402);
    expect((await call("POST", "/api/vacation", a, { from: "2027-01", to: "2027-12" })).statusCode).toBe(402);
    expect((await call("GET", "/api/vacation", a)).statusCode).toBe(200);
    expect((await call("DELETE", `/api/vacation/${id}`, a)).statusCode).toBe(200);
  });

  it("events carry no content and none while private; logs hold no days, quota or region; unpairing deletes the plans (F-42)", async () => {
    const { a, b, id } = await planned();
    const groupId = (db.prepare("SELECT grp_id FROM vacation_plan WHERE id = ?").get(id) as { grp_id: string }).grp_id;
    const events: string[] = [];
    hub.subscribe(groupId, (e) => events.push(e));
    // Private planning sends no signal at all (not even "something changed").
    await call("PUT", `/api/vacation/${id}/mine`, a, { settings: BY, quota: { total: 30, used: 0 }, wishes: WISH_A });
    expect(events).toEqual([]);
    await submit(a, id);
    await call("PUT", `/api/vacation/${id}/mine`, a, { wishes: WISH_A.slice(1) });
    await call("PUT", `/api/vacation/${id}/mine`, a, { quota: { total: 31, used: 0 } });
    expect(events).toEqual(["vacation", "vacation"]); // submit and the live change, never the quota
    await call("PUT", `/api/vacation/${id}/mine`, b, { wishes: WISH_B });
    await submit(b, id);
    await kind(a, id, "2027-08-04", "date");
    const all = log.join("\n");
    for (const s of [...WISH_A, ...WISH_B, "DE-BY", '"total"', "date"]) expect(all).not.toContain(s);
    // Stored encrypted.
    const row = db.prepare("SELECT wishes_enc FROM vacation_member WHERE plan_id = ?").get(id) as { wishes_enc: Buffer };
    expect(row.wishes_enc.toString("latin1")).not.toContain("2027-08");
    const plan = db.prepare("SELECT kinds_enc FROM vacation_plan WHERE id = ?").get(id) as { kinds_enc: Buffer };
    expect(plan.kinds_enc.toString("latin1")).not.toMatch(/date|2027/);
    // Own data in the export with the shared days, never the other person's own days.
    const exp = (await call("GET", "/api/export", a)).json() as { vacation: { wishes: string[]; confirmed: string[] | null }[] };
    expect(exp.vacation[0]!.wishes).toEqual(WISH_A.slice(1));
    expect(exp.vacation[0]!.confirmed).toEqual(["2027-08-04", "2027-08-05"]);
    expect(JSON.stringify(exp)).not.toContain("2027-08-06");

    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM vacation_plan").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM vacation_member").get()).toEqual({ n: 0 });
  });
});
