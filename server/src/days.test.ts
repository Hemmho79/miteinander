// M27 (F-104): important shared days and the own birthday. A day applies only once the other
// person agreed (F-82); the proposer cannot agree alone; either removes it for both; titles are
// encrypted, never logged; unpairing deletes them (F-42).
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { validDayOfYear } from "./shared/config.js";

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
const TITLE = "Erster-Kuss-geheim";

describe("important days", () => {
  it("validates dates of the year", () => {
    for (const ok of ["02-29", "12-31", "2019-06-15", "01-01"]) expect(validDayOfYear(ok)).toBe(true);
    for (const bad of ["2023-02-29", "13-01", "00-10", "1-1", "1800-01-01", "x", 5]) expect(validDayOfYear(bad)).toBe(false);
  });

  it("applies only once the other agreed (F-82); either removes it for both; encrypted and not logged", async () => {
    const { a, b } = await pair();
    for (const bad of [{ title: "", date: "06-15" }, { title: TITLE, date: "06-31" }, { title: "x".repeat(61), date: "06-15" }])
      expect((await call("POST", "/api/days", a, bad)).statusCode).toBe(400);
    const id = ((await call("POST", "/api/days", a, { title: ` ${TITLE} `, date: "2019-06-15" })).json() as { days: Day[] }).days[0]!.id;
    expect((await list(a))[0]).toMatchObject({ title: TITLE, date: "2019-06-15", agreed: false, proposedByMe: true });
    expect((await list(b))[0]).toMatchObject({ agreed: false, proposedByMe: false });
    // The proposer alone is never enough.
    expect((await call("POST", `/api/days/${id}/agree`, a)).statusCode).toBe(409);
    expect((await list(b))[0]!.agreed).toBe(false);
    await call("POST", `/api/days/${id}/agree`, b);
    expect((await list(a))[0]!.agreed).toBe(true);
    expect(JSON.stringify(db.prepare("SELECT * FROM special_day").all())).not.toContain(TITLE);
    expect(log.join("\n")).not.toContain(TITLE);
    await call("DELETE", `/api/days/${id}`, b);
    expect(await list(a)).toEqual([]);
  });

  it("the own birthday is set by each person alone, with or without the year, and the other sees it", async () => {
    const { a, b } = await pair();
    expect((await call("PUT", "/api/config/profile", a, { patch: { birthday: "1990-02-30" } })).statusCode).toBe(400);
    expect((await call("PUT", "/api/config/profile", a, { patch: { birthday: "02-29" } })).statusCode).toBe(200);
    const vb = (await call("GET", "/api/config", b)).json() as { partner: { profile: { birthday?: string } } };
    expect(vb.partner.profile.birthday).toBe("02-29");
  });

  it("unpairing deletes the days (F-42)", async () => {
    const { a, b } = await pair();
    await call("POST", "/api/days", a, { title: TITLE, date: "06-15" });
    expect((await call("DELETE", "/api/couple", b)).statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM special_day").get()).toEqual({ n: 0 });
  });
});
