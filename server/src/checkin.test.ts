// M25 (F-102): weekly check-in. The other person's answers are in no answer of the server before
// both answered (A-02); the weekday applies only once both agreed (F-82); skipping a week has no
// effect; unpairing deletes everything (F-42); nothing in clear at rest or in the log.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { periodStart } from "./checkin.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const DAY = 86_400_000;
let db: DB;
let app: FastifyInstance;
let clock: number;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 13, 10, 0, 0); // Sunday 13 Dec 2026
  log = [];
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "debug" },
    db,
    questions,
    version: "test",
    now: () => clock,
    trialDays: 30,
    logStream: { write: (l: string) => void log.push(l) },
  }));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });

async function pair() {
  const personal = () => randomBytes(32).toString("base64url");
  const created = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = created.json() as { token: string; passphrase: string[] };
  const joined = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  return { a, b: (joined.json() as { token: string }).token };
}

type Week = { period: string; mine: string[] | null; partnerDone: boolean; partner: string[] | null };
type View = { day: number; period: string; next: string; current: Week; history: Week[] };
const view = async (t: string) => (await call("GET", "/api/checkin", t)).json() as View;
const A = ["Schön-A-geheim", "", "Brauche-A", "Klären-A"];
const B = ["Schön-B-geheim", "Brauche-B", "", ""];

describe("weekly check-in", () => {
  it("finds the start of the week's check-in", () => {
    expect(periodStart("2026-12-13", 0)).toBe("2026-12-13"); // Sunday
    expect(periodStart("2026-12-12", 0)).toBe("2026-12-06"); // Saturday: last Sunday
    expect(periodStart("2026-12-14", 1)).toBe("2026-12-14"); // Monday
    expect(periodStart("2026-12-13", 3)).toBe("2026-12-09"); // Wednesday before
  });

  it("hides the other answers until both answered (A-02), keeps revealed weeks, skipping has no effect", async () => {
    const { a, b } = await pair();
    expect(await view(a)).toMatchObject({ day: 0, period: "2026-12-13", next: "2026-12-20", current: { mine: null, partnerDone: false, partner: null }, history: [] });
    for (const bad of [[], ["", "", "", ""], [1, 2, 3, 4], ["x".repeat(1001), "", "", ""], "x"])
      expect((await call("PUT", "/api/checkin", a, { answers: bad })).statusCode).toBe(400);
    expect(((await call("PUT", "/api/checkin", a, { answers: A })).json() as View).current).toMatchObject({ mine: A, partnerDone: false, partner: null });
    expect((await call("PUT", "/api/checkin", a, { answers: A })).statusCode).toBe(409);
    const bBefore = await call("GET", "/api/checkin", b);
    expect(bBefore.body).not.toContain("Schön-A-geheim");
    expect((bBefore.json() as View).current).toMatchObject({ mine: null, partnerDone: true, partner: null });
    // Still the same week on Saturday.
    clock += 6 * DAY;
    expect((await call("PUT", "/api/checkin", b, { answers: B })).json()).toMatchObject({ period: "2026-12-13", current: { mine: B, partner: A } });
    expect((await view(a)).current).toMatchObject({ mine: A, partner: B });
    // Next week: open again, the last one in the look back.
    clock += DAY;
    expect(await view(a)).toMatchObject({ period: "2026-12-20", current: { mine: null, partner: null }, history: [{ period: "2026-12-13", mine: A, partner: B }] });
    // Only one person answers this week; after it, the week is not revealed and not in the look back.
    await call("PUT", "/api/checkin", a, { answers: A });
    clock += 7 * DAY;
    const later = await call("GET", "/api/checkin", b);
    expect((later.json() as View).history.map((w) => w.period)).toEqual(["2026-12-13"]);
    // At rest and in the log nothing in clear.
    const rest = JSON.stringify(db.prepare("SELECT * FROM checkin_answer").all());
    for (const s of ["Schön-A-geheim", "Schön-B-geheim"]) {
      expect(rest).not.toContain(s);
      expect(log.join("\n")).not.toContain(s);
    }
    // Export: own answers only.
    const exp = (await call("GET", "/api/export", b)).body;
    expect(exp).toContain("Schön-B-geheim");
    expect(exp).not.toContain("Schön-A-geheim");
  });

  it("the weekday applies only once both agreed (F-82)", async () => {
    const { a, b } = await pair();
    expect((await call("POST", "/api/config/propose", a, { field: "checkin", value: { day: 7 } })).statusCode).toBe(400);
    await call("POST", "/api/config/propose", a, { field: "checkin", value: { day: 3 } });
    expect((await view(a)).day).toBe(0);
    await call("POST", "/api/config/accept", b, { field: "checkin" });
    expect(await view(b)).toMatchObject({ day: 3, period: "2026-12-09" });
  });

  it("unpairing deletes all check-ins (F-42)", async () => {
    const { a, b } = await pair();
    await call("PUT", "/api/checkin", a, { answers: A });
    await call("PUT", "/api/checkin", b, { answers: B });
    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM checkin_answer").get()).toEqual({ n: 0 });
  });
});
