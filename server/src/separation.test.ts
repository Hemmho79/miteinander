// Unpairing, account deletion and export (F-42, F-43, F-44, A-03, A-04).
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import type { EventHub } from "./events.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");

let dir: string;
let db: DB;
let app: FastifyInstance;
let hub: EventHub;
let log: string[];

beforeEach(async () => {
  // A real file, so the test can look at the bytes on disk.
  dir = mkdtempSync(path.join(os.tmpdir(), "mt-sep-"));
  db = openDb(dir);
  log = [];
  ({ app, hub } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
    db,
    questions,
    version: "test",
    logStream: { write: (l: string) => void log.push(l) },
  }));
});
afterEach(async () => {
  await app.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, token: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });

async function answerFor(token: string, marker: string) {
  const today = (await call("GET", "/api/today", token)).json() as { questionId: string };
  const q = questions.find((x) => x.id === today.questionId)!;
  if (q.type === "text") return { kind: "text", text: marker };
  if (q.type === "choice") return { kind: "choice", index: 1 };
  return { kind: "scale", value: 4 };
}

async function pairWithData() {
  const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await app.inject({ method: "POST", url: "/api/pair/join", payload: { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() } });
  const b = (j.json() as { token: string }).token;
  await call("PUT", "/api/today/answer", a, { value: await answerFor(a, "ANSWER-A-5k") });
  await call("PUT", "/api/config/profile", a, { patch: { nickname: "Lexi" } });
  await call("PUT", "/api/config/consent", a, { step: "relationship", granted: true });
  await call("PUT", "/api/config/consent", b, { step: "relationship", granted: true });
  await call("POST", "/api/config/propose", a, { field: "relationship", value: { form: "queerCouple" } });
  await call("POST", "/api/config/accept", b, { field: "relationship" });
  await app.inject({
    method: "PUT",
    url: "/api/today/voice",
    payload: Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 7)]),
    headers: { authorization: `Bearer ${b}`, "content-type": "audio/webm", "x-duration-ms": "3000" },
  });
  await call("PUT", "/api/today/answer", b, { value: await answerFor(b, "ANSWER-B-9q") });
  return { a, b };
}

const TABLES = ["grp", "member", "device", "daily", "answer", "voice", "consent_log", "shared_value", "proposal", "proposal_ack", "config_log", "config_version"];
const counts = () => Object.fromEntries(TABLES.map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n]));
/** Pieces of every encrypted value, to look for them in the files afterwards. */
function cipherSamples(): Buffer[] {
  const out: Buffer[] = [];
  for (const [t, col] of [["member", "name_enc"], ["member", "profile_enc"], ["answer", "value_enc"], ["voice", "data_enc"], ["shared_value", "value_enc"], ["config_version", "snapshot_enc"]] as const)
    for (const r of db.prepare(`SELECT ${col} AS v FROM ${t} WHERE ${col} IS NOT NULL`).all() as { v: Buffer }[]) out.push(r.v.subarray(12, 40));
  return out;
}
const fileBytes = () =>
  Buffer.concat(["miteinander.db", "miteinander.db-wal"].map((f) => path.join(dir, f)).filter(existsSync).map((f) => readFileSync(f)));

describe("unpairing (F-42, A-03)", () => {
  it("one person alone deletes everything shared for both, at once, without a trace in the file", async () => {
    const { a, b } = await pairWithData();
    const before = counts();
    for (const t of ["member", "device", "daily", "answer", "voice", "consent_log", "shared_value", "config_log", "config_version"]) expect(before[t], t).toBeGreaterThan(0);
    const samples = cipherSamples();
    expect(samples.length).toBeGreaterThanOrEqual(6);
    for (const s of samples) expect(fileBytes().includes(s)).toBe(true);

    const events: string[] = [];
    hub.subscribe((db.prepare("SELECT id FROM grp").get() as { id: string }).id, (e) => events.push(e));
    // No reason, no confirmation by the other person, no waiting time.
    const res = await call("DELETE", "/api/couple", b);
    expect(res.statusCode).toBe(204);
    expect(events).toEqual(["unpaired"]);

    expect(Object.values(counts()).every((n) => n === 0)).toBe(true);
    // Both people's devices are signed out.
    for (const t of [a, b]) expect((await call("GET", "/api/today", t)).statusCode).toBe(401);
    // Overwritten, not just unlinked: no encrypted piece is left in the database or its log.
    const bytes = fileBytes();
    for (const s of samples) expect(bytes.includes(s)).toBe(false);
    // Nothing about the couple in the logs.
    expect(log.join("\n")).not.toMatch(/Alex|Sam|Lexi|ANSWER-/);
  });

  it("works for an open invitation as well (account deletion before pairing, F-43)", async () => {
    const c = await app.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() } });
    const { token } = c.json() as { token: string };
    expect((await call("DELETE", "/api/couple", token)).statusCode).toBe(204);
    expect(Object.values(counts()).every((n) => n === 0)).toBe(true);
    expect((await call("DELETE", "/api/couple", token)).statusCode).toBe(401);
  });
});

describe("export of own content (F-44)", () => {
  it("contains my answers, profile and voice notes, never the other person's", async () => {
    const { a, b } = await pairWithData();
    const res = await call("GET", "/api/export", b);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const ex = res.json() as {
      me: { name: string };
      answers: { questionId: string; answer: unknown }[];
      voiceNotes: { durationMs: number; base64: string }[];
      sharedAgreed: { relationship?: unknown };
    };
    expect(ex.me.name).toBe("Sam");
    expect(ex.answers).toHaveLength(1);
    expect(ex.voiceNotes).toHaveLength(1);
    expect(Buffer.from(ex.voiceNotes[0]!.base64, "base64").subarray(0, 4)).toEqual(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    expect(ex.sharedAgreed.relationship).toBeTruthy();
    const text = res.body;
    expect(text).not.toContain("ANSWER-A-5k");
    expect(text).not.toContain("Lexi");
    expect(text).not.toContain("Alex");
    // A's export holds A's answer only.
    const exA = (await call("GET", "/api/export", a)).json() as { answers: unknown[]; voiceNotes: unknown[] };
    expect(exA.answers).toHaveLength(1);
    expect(exA.voiceNotes).toHaveLength(0);
  });
});
