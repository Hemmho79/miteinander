// Planning with ideas (F-97, M17b): a one-sided heart never leaves the server and sends no signal;
// matches respect vetoes and "no" answers; own ideas are encrypted, only the author edits them;
// an idea becomes the plan of a day by proposal and consent (F-82); export and unpairing (F-42, F-44).
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { FakePayments } from "./payments.js";
import type { EventHub } from "./events.js";
import { loadIdeas, type CoupleIdeasView, type IdeasView } from "./ideas.js";
import type { VacationPlanView } from "./shared/vacation.js";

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
const ideasOf = async (t: string, id: string) => ((await call("GET", `/api/vacation/${id}/ideas?day=${DAYS[0]}&round=0`, t)).json() as IdeasView).ideas;

const mine = async (t: string) => (await call("GET", "/api/ideas", t)).json() as CoupleIdeasView;
const plan = async (t: string, id: string) => ((await call("GET", "/api/vacation", t)).json() as { plans: VacationPlanView[] }).plans.find((p) => p.id === id)!;
const dayOf = async (t: string, id: string, day = DAYS[0]) => (await plan(t, id)).kinds.find((k) => k.day === day)!;
const groupOf = (id: string) => (db.prepare("SELECT grp_id FROM vacation_plan WHERE id = ?").get(id) as { grp_id: string }).grp_id;
const OWN = { area: "date", budget: 1, title: "Picknick am Fluss", text: "Mit Decke und Lieblingsessen" };

describe("ideas planning (M17b)", () => {
  it("a one-sided heart never leaves the server and sends no signal; a match does (F-97, A-02)", async () => {
    const { a, b, id } = await heartDays("date");
    const events: string[] = [];
    hub.subscribe(groupOf(id), (e) => events.push(e));
    const [x, y] = await ideasOf(a, id);
    let va = (await call("PUT", "/api/ideas/like", a, { idea: x })).json() as CoupleIdeasView;
    expect(va.liked).toEqual([x]);
    expect(va.matched).toEqual([]);
    expect(events).toEqual([]);
    // B learns nothing: not in the view, not in the plan, not in the export.
    const raw = (await call("GET", "/api/ideas", b)).body + (await call("GET", "/api/vacation", b)).body + (await call("GET", "/api/export", b)).body;
    expect(raw).not.toContain(x);
    await call("PUT", "/api/ideas/like", b, { idea: y });
    expect(events).toEqual([]);
    await call("PUT", "/api/ideas/like", b, { idea: x });
    expect(events).toEqual(["ideas"]);
    expect((await mine(a)).matched).toEqual([x]);
    const vb = await mine(b);
    expect(vb.matched).toEqual([x]);
    expect(vb.liked.sort()).toEqual([x, y].sort());
    expect(JSON.stringify(await mine(a))).not.toContain(y);
    // Taking a heart back ends the match, with a signal; a second time changes nothing.
    va = (await call("DELETE", "/api/ideas/like", a, { idea: x })).json() as CoupleIdeasView;
    expect(va.matched).toEqual([]);
    expect(events).toEqual(["ideas", "ideas"]);
    await call("DELETE", "/api/ideas/like", a, { idea: x });
    expect(events).toEqual(["ideas", "ideas"]);
    expect((await call("PUT", "/api/ideas/like", a, { idea: "nope" })).statusCode).toBe(400);
  });

  it("a match drops out with a veto or a no, without telling whose (F-93, F-97)", async () => {
    const { a, b, id } = await heartDays("date");
    const home = ideas.find((i) => i.area === "date" && i.tags.includes("atHome"))!.id;
    const other = (await ideasOf(a, id)).find((i) => !byId.get(i)!.tags.includes("atHome"))!;
    for (const t of [a, b]) for (const i of [home, other]) await call("PUT", "/api/ideas/like", t, { idea: i });
    expect((await mine(b)).matched.sort()).toEqual([home, other].sort());
    await call("PUT", "/api/preferences", a, { consent: true, answers: { atHome: "no" } });
    expect((await mine(b)).matched).toEqual([other]);
    await call("PUT", "/api/ideas/veto", b, { idea: other });
    expect((await mine(a)).matched).toEqual([]);
    expect((await call("GET", "/api/ideas", b)).body).not.toMatch(/atHome|"no"|Alex/);
  });

  it("own ideas: encrypted, both see them, only the author changes or deletes them (F-97)", async () => {
    const { a, b, id } = await heartDays("date");
    const va = (await call("POST", "/api/ideas/own", a, OWN)).json() as CoupleIdeasView;
    const own = va.own[0]!;
    expect(own).toMatchObject({ ...OWN, byMe: true });
    expect(own.id).toMatch(/^own-/);
    // The author keeps it; the other person sees it, and a heart makes it a match.
    expect(va.liked).toEqual([own.id]);
    const vb = await mine(b);
    expect(vb.own).toEqual([{ ...own, byMe: false }]);
    expect(vb.liked).toEqual([]);
    await call("PUT", "/api/ideas/like", b, { idea: own.id });
    expect((await mine(a)).matched).toEqual([own.id]);
    // Stored encrypted, never in logs.
    const rows = JSON.stringify(db.prepare("SELECT * FROM own_idea").all());
    expect(rows).not.toContain("Picknick");
    expect(Buffer.concat((db.prepare("SELECT data_enc FROM own_idea").all() as { data_enc: Buffer }[]).map((r) => r.data_enc)).toString("latin1")).not.toContain("Picknick");
    expect(log.join("\n")).not.toMatch(/Picknick|Lieblingsessen/);
    // Only the author edits or deletes.
    expect((await call("PUT", `/api/ideas/own/${own.id}`, b, { ...OWN, title: "Anders" })).statusCode).toBe(409);
    expect((await call("DELETE", `/api/ideas/own/${own.id}`, b)).statusCode).toBe(409);
    expect(((await call("PUT", `/api/ideas/own/${own.id}`, a, { ...OWN, title: "  Picknick im Park " })).json() as CoupleIdeasView).own[0]!.title).toBe("Picknick im Park");
    // Validation.
    for (const bad of [{ ...OWN, title: " " }, { ...OWN, title: "x".repeat(81) }, { ...OWN, area: "party" }, { ...OWN, budget: 7 }, { ...OWN, extra: 1 }])
      expect((await call("POST", "/api/ideas/own", a, bad)).statusCode).toBe(400);
    // Deleting takes hearts and vetoes with it.
    await call("PUT", "/api/ideas/veto", b, { idea: own.id });
    const gone = (await call("DELETE", `/api/ideas/own/${own.id}`, a)).json() as CoupleIdeasView;
    expect(gone).toEqual({ liked: [], matched: [], own: [], vetoed: [] });
    expect(db.prepare("SELECT COUNT(*) AS n FROM idea_like").get()).toEqual({ n: 0 });
  });

  it("an idea becomes the plan of a day: proposal, consent, change, removal (F-82, F-97)", async () => {
    const { a, b, id } = await heartDays("date");
    const [x, y] = await ideasOf(a, id);
    const assign = (t: string, idea: string | null, day = DAYS[0]) => call("PUT", `/api/vacation/${id}/day-idea`, t, { day, idea });
    expect((await assign(a, x!)).statusCode).toBe(200);
    expect((await dayOf(a, id)).idea).toEqual({ id: x, byMe: true, agreed: false });
    expect((await dayOf(b, id)).idea).toEqual({ id: x, byMe: false, agreed: false });
    // The proposer cannot agree alone; the other person agrees with the same idea.
    await assign(a, x!);
    expect((await dayOf(b, id)).idea!.agreed).toBe(false);
    await assign(b, x!);
    expect((await dayOf(a, id)).idea).toEqual({ id: x, byMe: true, agreed: true });
    // Another idea is a new proposal; null removes it (either person).
    await assign(b, y!);
    expect((await dayOf(a, id)).idea).toEqual({ id: y, byMe: false, agreed: false });
    await assign(a, null);
    expect((await dayOf(b, id)).idea).toBeUndefined();
    // Wrong kind, unknown idea, a day without an agreed kind: refused.
    const trip = ideas.find((i) => i.area === "trip")!.id;
    expect((await assign(a, trip)).statusCode).toBe(400);
    expect((await assign(a, "nope")).statusCode).toBe(400);
    expect((await assign(a, x!, "2027-08-06")).statusCode).toBe(409);
    // A new kind for the day drops the idea; agreeing to the kind again does not bring it back.
    await assign(a, x!);
    await assign(b, x!);
    await call("PUT", `/api/vacation/${id}/kind`, b, { day: DAYS[0], kind: "outing" });
    expect((await assign(a, x!)).statusCode).toBe(409);
    await call("PUT", `/api/vacation/${id}/kind`, a, { day: DAYS[0], kind: "outing" });
    expect((await dayOf(a, id)).idea).toBeUndefined();
    // Own ideas work too and leave the plan when deleted.
    const own = ((await call("POST", "/api/ideas/own", a, { ...OWN, area: "date" })).json() as CoupleIdeasView).own[0]!;
    expect((await call("PUT", `/api/vacation/${id}/day-idea`, a, { day: DAYS[1], idea: own.id })).statusCode).toBe(200);
    expect((await dayOf(b, id, DAYS[1])).idea!.id).toBe(own.id);
    await call("DELETE", `/api/ideas/own/${own.id}`, a);
    expect((await dayOf(b, id, DAYS[1])).idea).toBeUndefined();
  });

  it("export holds own hearts and the couple's ideas; Plus after the trial; unpairing deletes all (F-42, F-44)", async () => {
    const { a, b, id } = await heartDays("date");
    const [x, y] = await ideasOf(a, id);
    await call("PUT", "/api/ideas/like", a, { idea: x });
    await call("PUT", "/api/ideas/like", b, { idea: y });
    await call("POST", "/api/ideas/own", b, OWN);
    await call("PUT", `/api/vacation/${id}/day-idea`, a, { day: DAYS[0], idea: y });
    await call("PUT", `/api/vacation/${id}/day-idea`, b, { day: DAYS[0], idea: y });
    const exp = (await call("GET", "/api/export", a)).json() as { ideas: { liked: string[]; own: { title: string }[] }; vacation: { kinds: { idea?: string }[] }[] };
    expect(exp.ideas.liked).toEqual([x]);
    expect(exp.ideas.own.map((o) => o.title)).toEqual([OWN.title]);
    expect(exp.vacation[0]!.kinds[0]!.idea).toBe(y);
    expect(JSON.stringify(exp.ideas)).not.toContain(y);
    clock += 15 * DAY;
    expect((await call("GET", "/api/ideas", a)).statusCode).toBe(402);
    expect((await call("PUT", "/api/ideas/like", a, { idea: x })).statusCode).toBe(402);
    expect((await call("POST", "/api/ideas/own", a, OWN)).statusCode).toBe(402);
    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect(db.prepare("SELECT (SELECT COUNT(*) FROM idea_like) + (SELECT COUNT(*) FROM own_idea) AS n").get()).toEqual({ n: 0 });
  });
});

describe("budget and reviews (M17c)", () => {
  const budget = (t: string, id: string, b: { amount: number; shared: boolean } | null) => call("PUT", `/api/vacation/${id}/budget`, t, { budget: b });
  const review = (t: string, id: string, day: string, r: { rating: string; note: string } | null) => call("PUT", `/api/vacation/${id}/review`, t, { day, review: r });

  it("private: the lower amount applies; nobody sees the other amount; a pot only when both tick (F-99)", async () => {
    const { a, b, id } = await heartDays("date");
    const events: string[] = [];
    hub.subscribe(groupOf(id), (e) => events.push(e));
    // Only A: A sees the own amount; B sees nothing, not even a signal.
    expect(((await budget(a, id, { amount: 300, shared: true })).json() as VacationPlanView).budget).toEqual({ mine: { amount: 300, shared: true }, mode: "mine", applies: 300, pot: null });
    expect(events).not.toContain("vacation");
    let vb = (await plan(b, id)).budget;
    expect(vb).toEqual({ mine: null, mode: "none", applies: null, pot: null });
    expect((await call("GET", "/api/vacation", b)).body).not.toContain("300");
    // B names an amount without ticking: the lower one applies for both, shares stay hidden.
    vb = ((await budget(b, id, { amount: 500, shared: false })).json() as VacationPlanView).budget;
    expect(vb).toEqual({ mine: { amount: 500, shared: false }, mode: "lower", applies: 300, pot: null });
    expect((await plan(a, id)).budget).toEqual({ mine: { amount: 300, shared: true }, mode: "lower", applies: 300, pot: null });
    expect((await call("GET", "/api/vacation", a)).body).not.toContain("500");
    // Both tick: one pot with both shares.
    await budget(b, id, { amount: 500, shared: true });
    expect((await plan(a, id)).budget).toEqual({ mine: { amount: 300, shared: true }, mode: "pot", applies: 800, pot: { total: 800, mine: 300, partner: 500 } });
    // Unticking is one-sided and immediate.
    await budget(a, id, { amount: 300, shared: false });
    expect((await plan(b, id)).budget.mode).toBe("lower");
    expect((await call("GET", "/api/vacation", b)).body).not.toMatch(/"partner":300|800/);
    // Stored encrypted, never in logs; validation.
    expect(JSON.stringify(db.prepare("SELECT budget_enc FROM vacation_member").all())).not.toContain("300");
    expect(log.join("\n")).not.toMatch(/"amount"|\D500\D/);
    for (const bad of [{ amount: -1, shared: false }, { amount: 1.5, shared: false }, { amount: 100_001, shared: false }, { amount: 5, shared: "yes" }])
      expect((await budget(a, id, bad as never)).statusCode).toBe(400);
  });

  it("the budget filters ideas on the server, also when only the other person named it (F-99)", async () => {
    const { a, b, id } = await heartDays("date");
    const levels = async (t: string) => (await ideasOf(t, id)).map((i) => byId.get(i)!.budget);
    expect(Math.max(...(await levels(b)))).toBeGreaterThan(0);
    await budget(a, id, { amount: 0, shared: false });
    expect(Math.max(...(await levels(b)))).toBe(0);
    expect((await plan(b, id)).budget.applies).toBeNull();
    await budget(a, id, null);
    expect(Math.max(...(await levels(b)))).toBeGreaterThan(0);
  });

  it("removing the budget or unticking stays free after the trial (E-02)", async () => {
    const { a, id } = await heartDays("date");
    await budget(a, id, { amount: 200, shared: true });
    clock += 15 * DAY;
    expect((await budget(a, id, { amount: 300, shared: true })).statusCode).toBe(402);
    expect((await budget(a, id, { amount: 200, shared: false })).statusCode).toBe(200);
    expect((await budget(a, id, null)).statusCode).toBe(200);
    expect((await call("PUT", `/api/vacation/${id}/review`, a, { day: DAYS[0], review: { rating: "good", note: "" } })).statusCode).toBe(402);
  });

  it("Wie war's: only after the day; the other answer only once both answered; not again hides the idea (F-99, A-02)", async () => {
    const { a, b, id } = await heartDays("date");
    const [x] = await ideasOf(a, id);
    await call("PUT", `/api/vacation/${id}/day-idea`, a, { day: DAYS[0], idea: x });
    await call("PUT", `/api/vacation/${id}/day-idea`, b, { day: DAYS[0], idea: x });
    expect((await review(a, id, DAYS[0]!, { rating: "good", note: "" })).statusCode).toBe(409);
    // Plus for the couple (the trial is long over by August), then the day after.
    await call("POST", "/api/plus/claim", a, { claim: randomBytes(24).toString("base64url") });
    const { claim_hash } = db.prepare("SELECT claim_hash FROM member WHERE claim_hash IS NOT NULL").get() as { claim_hash: string };
    db.prepare("INSERT INTO license (id, owner_claim, source, plan, status, period_end, created_at, updated_at) VALUES ('l1', ?, 'fake', 'year', 'active', ?, ?, ?)").run(claim_hash, clock + 400 * DAY, clock, clock);
    clock = Date.UTC(2027, 7, 4, 22, 30); // after midnight in Berlin
    expect((await review(a, id, DAYS[1]!, { rating: "good", note: "" })).statusCode).toBe(409);
    await review(a, id, DAYS[0]!, { rating: "notAgain", note: "Zu laut für uns" });
    // B sees that A answered, not what; the idea is not hidden yet (that would tell).
    const rb = (await plan(b, id)).reviews;
    expect(rb).toEqual([{ day: DAYS[0], mine: null, partnerAnswered: true, partner: null }]);
    const raw = (await call("GET", "/api/vacation", b)).body + (await call("GET", "/api/ideas", b)).body + (await call("GET", "/api/export", b)).body;
    expect(raw).not.toMatch(/notAgain|Zu laut/);
    expect((await mine(b)).vetoed).toEqual([]);
    // B answers: both see both; a "not again" of one person hides the idea for both.
    await review(b, id, DAYS[0]!, { rating: "good", note: " Schön war's " });
    expect((await plan(a, id)).reviews).toEqual([{ day: DAYS[0], mine: { rating: "notAgain", note: "Zu laut für uns" }, partnerAnswered: true, partner: { rating: "good", note: "Schön war's" } }]);
    expect((await mine(b)).vetoed).toEqual([x]);
    // Encrypted, never in logs; the export holds only the own answer.
    expect(Buffer.concat((db.prepare("SELECT data_enc FROM day_review").all() as { data_enc: Buffer }[]).map((r) => r.data_enc)).toString("latin1")).not.toContain("laut");
    expect(log.join("\n")).not.toMatch(/laut|Schön war/);
    const exp = (await call("GET", "/api/export", b)).json() as { vacation: { reviews: unknown[] }[] };
    expect(exp.vacation[0]!.reviews).toEqual([{ day: DAYS[0], mine: { rating: "good", note: "Schön war's" } }]);
    expect((await review(a, id, DAYS[0]!, { rating: "great", note: "" })).statusCode).toBe(400);
    expect((await review(a, id, DAYS[0]!, { rating: "ok", note: "x".repeat(281) })).statusCode).toBe(400);
    // A new kind for the day removes the reviews; unpairing deletes everything.
    await call("PUT", `/api/vacation/${id}/kind`, a, { day: DAYS[0], kind: "outing" });
    await call("PUT", `/api/vacation/${id}/mine`, a, { wishes: [DAYS[1]] });
    expect(db.prepare("SELECT COUNT(*) AS n FROM day_review").get()).toEqual({ n: 0 });
    await review(a, id, DAYS[1]!, { rating: "ok", note: "" });
    await call("DELETE", "/api/couple", a);
    expect(db.prepare("SELECT COUNT(*) AS n FROM day_review").get()).toEqual({ n: 0 });
  });
});
