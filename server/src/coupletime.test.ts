// M29 (F-22): couple time planner. Own times only, the other sees only the overlap; no data
// about children or anyone else (refused, not dropped).
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { overlap, validPattern } from "./shared/coupletime.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
let db: DB;
let app: FastifyInstance;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  log = [];
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "debug" },
    db,
    questions,
    version: "test",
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

type Day = { id: string; title: string; date: string; agreed: boolean; proposedByMe: boolean };
const list = async (t: string) => ((await call("GET", "/api/days", t)).json() as { days: Day[] }).days;


const week = (free: number[]) => Array.from({ length: 21 }, (_, i) => free.includes(i));
type View = { mine: unknown; partnerSet: boolean; together: { date: string; parts: string[] }[] };

describe("couple time", () => {
  it("shows only the times both are free, never the other's pattern", async () => {
    const { a, b } = await pair();
    const evenings = week([2, 5, 8, 11, 14, 17, 20]);
    expect((await call("PUT", "/api/coupletime", a, { pattern: { a: evenings } })).statusCode).toBe(200);
    let v = (await call("GET", "/api/coupletime", b)).json() as View;
    expect(v).toEqual({ mine: null, partnerSet: true, together: [] });
    // Sam: Saturday evening and Sunday morning only.
    await call("PUT", "/api/coupletime", b, { pattern: { a: week([17, 18]) } });
    v = (await call("GET", "/api/coupletime", b)).json() as View;
    expect(v.together.length).toBe(2);
    for (const d of v.together) expect(d.parts).toEqual(["evening"]);
    expect(JSON.stringify(v)).not.toContain("morning");
    const raw = JSON.stringify(db.prepare("SELECT pattern_enc FROM couple_time").all());
    expect(raw).not.toContain("true");
  });

  it("refuses anything but times: no names, ages or notes (F-22, E-12)", async () => {
    const { a } = await pair();
    for (const bad of [
      { a: week([]), child: "Mia" },
      { a: week([]), note: "Kinder beim anderen Elternteil" },
      { a: week([]).slice(1) },
      { a: week([]), b: week([]), anchor: "2026-12-08" }, // not a Monday
      { a: week([]), b: week([]) },
    ])
      expect((await call("PUT", "/api/coupletime", a, { pattern: bad })).statusCode).toBe(400);
    expect(validPattern({ a: week([0]), b: week([1]), anchor: "2026-12-07" })).not.toBeNull();
    expect(log.join("\n")).not.toContain("Mia");
  });

  it("alternates weeks A and B from the anchor Monday", () => {
    const mon = { a: week([0, 1, 2]) };
    const alt = { a: week([0]), b: week([2]), anchor: "2026-12-07" };
    const r = overlap(mon, alt, "2026-12-07", 14);
    expect(r).toEqual([
      { date: "2026-12-07", parts: ["morning"] },
      { date: "2026-12-14", parts: ["evening"] },
    ]);
  });

  it("is gone after unpairing (F-42)", async () => {
    const { a } = await pair();
    await call("PUT", "/api/coupletime", a, { pattern: { a: week([1]) } });
    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect((db.prepare("SELECT COUNT(*) AS n FROM couple_time").get() as { n: number }).n).toBe(0);
  });
});
