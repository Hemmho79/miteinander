// M14: findings of the security self-review before the penetration test (A-09).
import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { fakeModesInProduction } from "./config.js";
import { openDb, type DB } from "./db.js";
import type { Question } from "./shared/logic.js";

const QUESTIONS = [
  { id: "q1", type: "text", tags: ["everyday"], status: "approved", de: { text: "Frage eins", impulse: "I" }, en: { text: "Question one", impulse: "P" } },
] as unknown as Question[];

let db: DB;
let app: FastifyInstance | undefined;
afterEach(async () => {
  if (app) {
    await app.close();
    db.close();
    app = undefined;
  }
});

async function start(publicUrl = "https://paare.example.org") {
  db = openDb(":memory:");
  ({ app } = await buildApp({ cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" }, db, questions: QUESTIONS, version: "test", logger: false, publicUrl }));
}

describe("security self-review (M14, A-09)", () => {
  it("refuses development stand-ins in production", () => {
    const off = { payments: { mode: "off" }, google: { mode: "off" }, play: { mode: "off" }, push: "on" } as Parameters<typeof fakeModesInProduction>[0];
    expect(fakeModesInProduction(off, "production")).toEqual([]);
    const fake = { payments: { mode: "fake" }, google: { mode: "fake" }, play: { mode: "fake" }, push: "fake" } as Parameters<typeof fakeModesInProduction>[0];
    expect(fakeModesInProduction(fake, "production")).toEqual(["MT_PAYMENTS", "MT_GOOGLE", "MT_PLAY", "MT_PUSH"]);
    expect(fakeModesInProduction(fake, undefined)).toEqual([]);
  });

  it("limits passkey challenges handed out without sign-in", async () => {
    await start();
    const ask = () => app!.inject({ method: "POST", url: "/api/passkeys/login/options", remoteAddress: "198.51.100.9" });
    for (let i = 0; i < 60; i++) expect((await ask()).statusCode).toBe(200);
    expect((await ask()).statusCode).toBe(429);
    // Another address is not affected.
    expect((await app!.inject({ method: "POST", url: "/api/passkeys/login/options", remoteAddress: "198.51.100.10" })).statusCode).toBe(200);
  });

  it("caps live streams per person and frees a slot when one closes", async () => {
    await start();
    const c = await app!.inject({ method: "POST", url: "/api/pair/create", payload: { name: "Alex", tz: "Europe/Berlin", personalAuth: randomBytes(32).toString("base64url") } });
    const token = (c.json() as { token: string }).token;
    const address = await app!.listen({ port: 0, host: "127.0.0.1" });
    const open = async () => {
      const ctl = new AbortController();
      const res = await fetch(`${address}/api/events`, { headers: { authorization: `Bearer ${token}` }, signal: ctl.signal });
      return { res, ctl };
    };
    const live = [];
    for (let i = 0; i < 8; i++) {
      const s = await open();
      expect(s.res.status).toBe(200);
      live.push(s);
    }
    // Streams stay counted while open (the close event must not fire early).
    await new Promise((r) => setTimeout(r, 200));
    const ninth = await open();
    expect(ninth.res.status).toBe(429);
    live.pop()!.ctl.abort();
    await expect.poll(async () => {
      const s = await open();
      s.ctl.abort();
      return s.res.status;
    }, { timeout: 3000 }).toBe(200);
    for (const s of live) s.ctl.abort();
  });
});
