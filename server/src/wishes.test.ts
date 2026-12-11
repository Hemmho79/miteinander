// M27 (F-104): wish lists with covert reservation.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { EventHub } from "./events.js";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
let db: DB;
let app: FastifyInstance;
let log: string[];
let hub: EventHub;

beforeEach(async () => {
  db = openDb(":memory:");
  log = [];
  ({ app, hub } = await buildApp({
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

type View = { mine: { id: string; text: string }[]; partner: { id: string; text: string; reserved: boolean }[] };
const view = async (t: string) => (await call("GET", "/api/wishes", t)).json() as View;
const WISH = "Kletterkurs-geheim";

describe("wish lists", () => {
  it("the owner never learns about a reservation, not even by an event (F-104)", async () => {
    const { a, b } = await pair();
    expect((await call("POST", "/api/wishes", a, { text: "" })).statusCode).toBe(400);
    expect((await call("POST", "/api/wishes", a, { text: "x".repeat(201) })).statusCode).toBe(400);
    const id = ((await call("POST", "/api/wishes", a, { text: ` ${WISH} ` })).json() as View).mine[0]!.id;
    expect((await view(b)).partner).toEqual([{ id, text: WISH, reserved: false }]);
    expect((await view(b)).mine).toEqual([]);
    const before = (await call("GET", "/api/wishes", a)).body;
    expect(before).not.toContain("reserv");

    const grp = (db.prepare("SELECT grp_id FROM wish WHERE id = ?").get(id) as { grp_id: string }).grp_id;
    const events: string[] = [];
    hub.subscribe(grp, (e) => events.push(e));
    // The owner cannot reserve the own wish; the other person can, and release it again.
    expect((await call("PUT", `/api/wishes/${id}/reserve`, a, { reserved: true })).statusCode).toBe(409);
    expect((await call("PUT", `/api/wishes/${id}/reserve`, b, { reserved: "yes" })).statusCode).toBe(400);
    const r = await call("PUT", `/api/wishes/${id}/reserve`, b, { reserved: true });
    expect(r.statusCode).toBe(200);
    expect((r.json() as View).partner[0]!.reserved).toBe(true);
    expect(events).toEqual([]);
    expect((await call("GET", "/api/wishes", a)).body).toBe(before);
    const expA = (await call("GET", "/api/export", a)).json() as { wishes: { mine: string[]; reservedForPartner: string[] } };
    expect(expA.wishes).toEqual({ mine: [WISH], reservedForPartner: [] });
    expect(JSON.stringify(expA)).not.toContain("reserved_by");
    const expB = (await call("GET", "/api/export", b)).json() as { wishes: { mine: string[]; reservedForPartner: string[] } };
    expect(expB.wishes.reservedForPartner).toEqual([WISH]);

    // Only the owner removes a wish.
    expect((await call("DELETE", `/api/wishes/${id}`, b)).statusCode).toBe(404);
    expect((await call("DELETE", `/api/wishes/${id}`, a)).statusCode).toBe(200);
    expect(events).toEqual(["wishes"]);
    expect((await view(b)).partner).toEqual([]);

    const raw = db.prepare("SELECT text_enc FROM wish").all();
    expect(JSON.stringify(raw)).not.toContain(WISH);
    expect(log.join("\n")).not.toContain(WISH);
  });

  it("is limited per person and gone after unpairing (F-42)", async () => {
    const { a, b } = await pair();
    for (let i = 0; i < 50; i++) expect((await call("POST", "/api/wishes", a, { text: `w${i}` })).statusCode).toBe(200);
    expect((await call("POST", "/api/wishes", a, { text: "one more" })).statusCode).toBe(409);
    expect((await call("POST", "/api/wishes", b, { text: "fine" })).statusCode).toBe(200);
    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect((db.prepare("SELECT COUNT(*) AS n FROM wish").get() as { n: number }).n).toBe(0);
  });
});
