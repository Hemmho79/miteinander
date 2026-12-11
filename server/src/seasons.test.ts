// M18d: seasonal packs (F-94). Only when both chose them (F-82); a seasonal day stays open for a few
// days for the person who has not answered, and the first answer stays hidden until then (A-02).
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import type { FastifyInstance } from "fastify";
import { seasonDay, seasonalQuestion, servablePool } from "./shared/logic.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");
const DAY = 86_400_000;

let db: DB;
let app: FastifyInstance;
let clock: number;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 4, 10, 0, 0); // 4 December, 11:00 in Berlin
  log = [];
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

const call = (method: "GET" | "POST" | "PUT", url: string, token: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });

interface Day {
  date: string;
  questionId: string;
  mine: unknown;
  partner: unknown;
  revealed: boolean;
  season: { name: string; day: number } | null;
  catchUp?: { date: string; questionId: string; season: { name: string; day: number } } | null;
  seasonStarts?: { name: string; date: string } | null;
}
const today = async (t: string) => (await call("GET", "/api/today", t)).json() as Day;
const history = async (t: string) => (await call("GET", "/api/history", t)).json() as Day[];

async function pair() {
  const created = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = created.json() as { token: string; passphrase: string[] };
  const joined = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  return { a, b: (joined.json() as { token: string }).token };
}

async function chooseAdvent(a: string, b: string) {
  await call("POST", "/api/config/propose", a, { field: "seasons", value: { list: ["advent"] } });
  await call("POST", "/api/config/accept", b, { field: "seasons" });
}

function valueFor(questionId: string, marker: string) {
  const q = questions.find((x) => x.id === questionId)!;
  if (q.type === "text") return { kind: "text", text: marker };
  if (q.type === "choice") return { kind: "choice", index: 1 };
  return { kind: "scale", value: 4 };
}

async function answerToday(t: string, marker: string) {
  const d = await today(t);
  const res = await call("PUT", "/api/today/answer", t, { value: valueFor(d.questionId, marker) });
  expect(res.statusCode).toBe(200);
  return d;
}

describe("season logic (M18d)", () => {
  it("knows the season days and keeps seasonal questions out of the normal pool", () => {
    expect(seasonDay("advent", "2026-12-01")).toBe(1);
    expect(seasonDay("advent", "2026-12-24")).toBe(24);
    expect(seasonDay("advent", "2026-12-25")).toBeNull();
    expect(seasonDay("valentine", "2027-02-08")).toBe(1);
    expect(seasonDay("valentine", "2027-02-14")).toBe(7);
    expect(seasonDay("valentine", "2027-02-15")).toBeNull();
    expect(servablePool(questions, "all", ["distance", "queer", "patchwork", "longterm", "fresh"]).some((q) => q.season)).toBe(false);
    expect(seasonalQuestion(questions, "all", ["advent"], "2026-12-05")?.id).toBe("adv0005");
    expect(seasonalQuestion(questions, "all", ["valentine"], "2026-12-05")).toBeNull();
    // Production serves reviewed questions only (A-12): drafts never.
    expect(seasonalQuestion(questions, "approved", ["advent"], "2026-12-05")).toBeNull();
  });
});

describe("seasonal packs (M18d, F-82)", () => {
  it("applies only once both chose the season, and only in the season", async () => {
    const { a, b } = await pair();
    await call("POST", "/api/config/propose", a, { field: "seasons", value: { list: ["advent"] } });
    expect((await today(a)).season).toBeNull();
    await call("POST", "/api/config/accept", b, { field: "seasons" });
    const d = await today(b);
    expect(d.questionId).toBe("adv0004");
    expect(d.season).toEqual({ name: "advent", day: 4 });
    expect((await today(a)).questionId).toBe("adv0004");

    clock = Date.UTC(2026, 11, 28, 10, 0, 0);
    const after = await today(a);
    expect(after.season).toBeNull();
    expect(questions.find((q) => q.id === after.questionId)?.season).toBeUndefined();
  });

  it("an unanswered question of the day switches to the season once both agree", async () => {
    const { a, b } = await pair();
    expect((await today(a)).season).toBeNull();
    await chooseAdvent(a, b);
    expect((await today(a)).questionId).toBe("adv0004");
  });

  it("an answered question of the day stays; today's view says the season starts tomorrow", async () => {
    const { a, b } = await pair();
    const before = await answerToday(a, "SCHON");
    await chooseAdvent(a, b);
    for (const t of [a, b]) {
      const d = await today(t);
      expect(d.questionId).toBe(before.questionId);
      expect(d.season).toBeNull();
      expect(d.seasonStarts).toEqual({ name: "advent", date: "2026-12-05" });
    }
    clock += 86_400_000;
    const next = await today(a);
    expect(next.season).toEqual({ name: "advent", day: 5 });
    expect(next.seasonStarts).toBeNull();
  });

  it("keeps a seasonal day open for the other person and hides the first answer until then (A-02)", async () => {
    const { a, b } = await pair();
    await chooseAdvent(a, b);
    const bodies: string[] = [];
    await answerToday(a, "Advent secret 9X");

    clock += DAY; // 5 December
    const viewB = await call("GET", "/api/today", b);
    bodies.push(viewB.body);
    const tb = viewB.json() as Day;
    expect(tb.catchUp).toMatchObject({ date: "2026-12-04", questionId: "adv0004", season: { name: "advent", day: 4 } });
    const histB = await call("GET", "/api/history", b);
    bodies.push(histB.body);
    // The one who answered sees nothing to catch up and no answer of the other person.
    expect((await today(a)).catchUp).toBeNull();
    const dayA = (await history(a)).find((d) => d.date === "2026-12-04")!;
    expect(dayA.revealed).toBe(false);
    expect(dayA.partner).toBeNull();
    for (const body of bodies) expect(body).not.toContain("Advent secret 9X");

    // A wrong date is refused.
    expect((await call("PUT", "/api/catchup/answer", b, { date: "2026-12-03", value: valueFor("adv0004", "x") })).statusCode).not.toBe(200);
    const res = await call("PUT", "/api/catchup/answer", b, { date: "2026-12-04", value: valueFor("adv0004", "Sam late 2K") });
    expect(res.statusCode).toBe(200);
    expect((res.json() as Day).catchUp).toBeNull();
    for (const t of [a, b]) {
      const d = (await history(t)).find((x) => x.date === "2026-12-04")!;
      expect(d.revealed).toBe(true);
      expect(d.partner).not.toBeNull();
    }
    // Answering twice is not possible.
    expect((await call("PUT", "/api/catchup/answer", b, { date: "2026-12-04", value: valueFor("adv0004", "again") })).statusCode).not.toBe(200);
    expect(log.join("\n")).not.toContain("Advent secret 9X");
    expect(log.join("\n")).not.toContain("Sam late 2K");
  });

  it("closes after three days, and only one day is ever open", async () => {
    const { a, b } = await pair();
    await chooseAdvent(a, b);
    await answerToday(a, "Day four A");
    clock += DAY; // 5 December: B answers today, not the open day 4
    await answerToday(b, "Day five B");
    clock += DAY; // 6 December: day 5 is the open one now (for A); day 4 reveals as usual
    expect((await today(b)).catchUp).toBeNull();
    expect((await today(a)).catchUp).toMatchObject({ date: "2026-12-05" });
    expect((await history(b)).find((d) => d.date === "2026-12-04")?.revealed).toBe(true);

    clock += 3 * DAY; // 9 December: more than three days later, nothing is open any more
    expect((await today(a)).catchUp).toBeNull();
    expect((await history(a)).find((d) => d.date === "2026-12-05")?.revealed).toBe(true);
  });

  it("normal days never stay open", async () => {
    const { a } = await pair();
    await answerToday(a, "Normal day");
    clock += DAY;
    expect((await today(a)).catchUp).toBeNull();
    expect((await history(a)).find((d) => d.date === "2026-12-04")?.revealed).toBe(true);
  });
});
