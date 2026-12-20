import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { INVITE_TTL_MS } from "./couples.js";
import type { FastifyInstance } from "fastify";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");

let db: DB;
let app: FastifyInstance;
let clock: number;
let log: string[];

beforeEach(async () => {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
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

const post = (url: string, payload: unknown, token?: string) =>
  app.inject({ method: "POST", url, payload: payload as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
const put = (url: string, payload: unknown, token: string) =>
  app.inject({ method: "PUT", url, payload: payload as object, headers: { authorization: `Bearer ${token}` } });
const get = (url: string, token: string) => app.inject({ method: "GET", url, headers: { authorization: `Bearer ${token}` } });

async function pair() {
  const aKey = personal();
  const bKey = personal();
  const created = await post("/api/pair/create", { name: "Alex Secretname", tz: "Europe/Berlin", personalAuth: aKey });
  expect(created.statusCode).toBe(200);
  const { token: a, passphrase } = created.json() as { token: string; passphrase: string[] };
  const joined = await post("/api/pair/join", { passphrase: passphrase.join(" "), name: "Sam Hiddenname", personalAuth: bKey });
  expect(joined.statusCode).toBe(200);
  return { a, b: (joined.json() as { token: string }).token, passphrase: passphrase.join(" "), aKey, bKey };
}

/** An answer that fits today's question, carrying a unique marker where the type allows it. */
async function answerFor(token: string, marker: string) {
  const today = (await get("/api/today", token)).json() as { questionId: string };
  const q = questions.find((x) => x.id === today.questionId)!;
  if (q.type === "text") return { kind: "text", text: marker };
  if (q.type === "choice") return { kind: "choice", index: 1 };
  return { kind: "scale", value: 4 };
}

describe("pairing (F-02, F-07, E-10)", () => {
  it("creates a six-word passphrase and stores only its hash", async () => {
    const res = await post("/api/pair/create", { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() });
    const { passphrase } = res.json() as { passphrase: string[] };
    expect(passphrase).toHaveLength(6);
    const dump = JSON.stringify(db.prepare("SELECT * FROM grp").all());
    // The phrase in any joined form; single short words can turn up by chance inside random ids.
    for (const sep of [" ", "-", ""]) expect(dump.toLowerCase()).not.toContain(passphrase.join(sep).toLowerCase());
    for (const w of passphrase) expect(dump).not.toMatch(new RegExp(`(^|[^A-Za-z0-9])${w}([^A-Za-z0-9]|$)`, "i"));
  });

  it("preview shows the creator's name before joining, then nothing once full", async () => {
    const created = (await post("/api/pair/create", { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() })).json() as {
      passphrase: string[];
    };
    const p = created.passphrase.join(" ");
    expect((await post("/api/pair/preview", { passphrase: p.toUpperCase() })).json()).toMatchObject({ creatorName: "Alex" });
    await post("/api/pair/join", { passphrase: p, name: "Sam", personalAuth: personal() });
    const again = await post("/api/pair/preview", { passphrase: p });
    expect(again.statusCode).toBe(409);
    expect(again.body).not.toContain("Alex");
  });

  it("the invitation can be used once; a third person cannot join", async () => {
    const { passphrase } = await pair();
    const third = await post("/api/pair/join", { passphrase, name: "Eve", personalAuth: personal() });
    expect(third.statusCode).toBe(409);
  });

  it("the invitation expires after 24 hours and can be renewed", async () => {
    const created = (await post("/api/pair/create", { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() })).json() as {
      token: string;
      passphrase: string[];
    };
    clock += INVITE_TTL_MS + 1;
    const late = await post("/api/pair/join", { passphrase: created.passphrase.join(" "), name: "Sam", personalAuth: personal() });
    expect(late.statusCode).toBe(410);
    const renewed = (await post("/api/pair/renew", {}, created.token)).json() as { passphrase: string[] };
    expect(renewed.passphrase.join(" ")).not.toBe(created.passphrase.join(" "));
    const ok = await post("/api/pair/join", { passphrase: renewed.passphrase.join(" "), name: "Sam", personalAuth: personal() });
    expect(ok.statusCode).toBe(200);
  });

  it("each device gets its own token; only the token hash is stored", async () => {
    const { a, b } = await pair();
    expect(a).not.toBe(b);
    const dump = JSON.stringify(db.prepare("SELECT * FROM device").all());
    expect(dump).not.toContain(a);
    expect(dump).not.toContain(b);
    expect((await get("/api/me", a)).json()).toMatchObject({ name: "Alex Secretname", partnerName: "Sam Hiddenname", status: "paired" });
  });

  it("names are encrypted at rest (N-04)", async () => {
    await pair();
    const raw = db.prepare("SELECT name_enc FROM member").all() as { name_enc: Buffer }[];
    for (const r of raw) expect(r.name_enc.toString("latin1")).not.toMatch(/Secretname|Hiddenname/);
  });

  it("rejects invalid names and keys", async () => {
    expect((await post("/api/pair/create", { name: " ", tz: "Europe/Berlin", personalAuth: personal() })).statusCode).toBe(400);
    expect((await post("/api/pair/create", { name: "x".repeat(41), tz: "Europe/Berlin", personalAuth: personal() })).statusCode).toBe(400);
    expect((await post("/api/pair/create", { name: "Alex", tz: "Europe/Berlin", personalAuth: "short" })).statusCode).toBe(400);
  });
});

describe("new device (F-07)", () => {
  it("needs the shared and the own personal passphrase", async () => {
    const { passphrase, aKey, bKey } = await pair();
    expect((await post("/api/pair/recover", { passphrase, personalAuth: personal() })).statusCode).toBe(400);
    const asA = (await post("/api/pair/recover", { passphrase, personalAuth: aKey })).json() as { token: string };
    expect((await get("/api/me", asA.token)).json()).toMatchObject({ name: "Alex Secretname" });
    const asB = (await post("/api/pair/recover", { passphrase, personalAuth: bKey })).json() as { token: string };
    expect((await get("/api/me", asB.token)).json()).toMatchObject({ name: "Sam Hiddenname" });
  });

  it("signs in with the own personal passphrase alone (M21)", async () => {
    const { aKey, bKey } = await pair();
    const asA = (await post("/api/pair/recover", { personalAuth: aKey })).json() as { token: string };
    expect((await get("/api/me", asA.token)).json()).toMatchObject({ name: "Alex Secretname" });
    const asB = (await post("/api/pair/recover", { passphrase: "", personalAuth: bKey })).json() as { token: string };
    expect((await get("/api/me", asB.token)).json()).toMatchObject({ name: "Sam Hiddenname" });
    expect((await post("/api/pair/recover", { personalAuth: personal() })).statusCode).toBe(400);
    expect((await post("/api/pair/recover", { personalAuth: "short" })).statusCode).toBe(400);
  });

  it("logging out a device invalidates only that token", async () => {
    const { a, passphrase, aKey } = await pair();
    const second = ((await post("/api/pair/recover", { passphrase, personalAuth: aKey })).json() as { token: string }).token;
    await app.inject({ method: "DELETE", url: "/api/device", headers: { authorization: `Bearer ${a}` } });
    expect((await get("/api/me", a)).statusCode).toBe(401);
    expect((await get("/api/me", second)).statusCode).toBe(200);
  });
});

describe("rate limiting (N-06)", () => {
  it("blocks an IP after 10 wrong passphrases for 15 minutes", async () => {
    for (let i = 0; i < 10; i++) {
      expect((await post("/api/pair/preview", { passphrase: `wrong words ${i} a b c` })).statusCode).toBe(400);
    }
    expect((await post("/api/pair/preview", { passphrase: "anything" })).statusCode).toBe(429);
    expect((await post("/api/pair/recover", { passphrase: "anything", personalAuth: personal() })).statusCode).toBe(429);
    clock += 15 * 60 * 1000 + 1;
    expect((await post("/api/pair/preview", { passphrase: "anything" })).statusCode).toBe(400);
  });

  it("cannot be bypassed with a forged X-Forwarded-For entry", async () => {
    // nginx appends the real address; the client controls only the entries before it.
    const attempt = (i: number) =>
      app.inject({
        method: "POST",
        url: "/api/pair/preview",
        payload: { passphrase: `wrong words ${i} a b c` },
        headers: { "x-forwarded-for": `10.0.0.${i}, 203.0.113.7` },
      });
    for (let i = 0; i < 10; i++) expect((await attempt(i)).statusCode).toBe(400);
    expect((await attempt(99)).statusCode).toBe(429);
  });
});

describe("daily question (F-10, F-13)", () => {
  it("both members get the same question", async () => {
    const { a, b } = await pair();
    const qa = (await get("/api/today", a)).json() as { questionId: string };
    const qb = (await get("/api/today", b)).json() as { questionId: string };
    expect(qa.questionId).toBe(qb.questionId);
  });

  it("rejects answers that do not fit the question", async () => {
    const { a } = await pair();
    expect((await put("/api/today/answer", { value: { kind: "nope" } }, a)).statusCode).toBe(400);
  });

  it("an answer can change until both answered, then it is locked", async () => {
    const { a, b } = await pair();
    await put("/api/today/answer", { value: await answerFor(a, "first") }, a);
    expect((await put("/api/today/answer", { value: await answerFor(a, "second") }, a)).statusCode).toBe(200);
    await put("/api/today/answer", { value: await answerFor(b, "b") }, b);
    expect((await put("/api/today/answer", { value: await answerFor(a, "third") }, a)).statusCode).toBe(409);
  });
});

describe("reveal principle (A-02)", () => {
  it("the partner's answer is in no response and no log line before the reveal", async () => {
    const { a, b } = await pair();
    const marker = "SECRET-ANSWER-7f3a";
    const valueA = await answerFor(a, marker);
    await put("/api/today/answer", { value: valueA }, a);

    // Everything B can ask for before answering:
    const responses = await Promise.all(["/api/today", "/api/history", "/api/me", "/api/vault"].map((u) => get(u, b)));
    for (const r of responses) {
      expect(r.statusCode).toBe(200);
      expect(r.body).not.toContain(marker);
      expect(r.body).not.toContain(JSON.stringify(valueA));
    }
    const todayB = responses[0]!.json() as { partner: unknown; partnerAnswered: boolean; revealed: boolean };
    expect(todayB.partner).toBeNull();
    expect(todayB.partnerAnswered).toBe(true);
    expect(todayB.revealed).toBe(false);
    // Reaction before the reveal is refused
    expect((await put("/api/today/reaction", { emoji: "❤️" }, b)).statusCode).toBe(409);

    // Database holds the answer only encrypted (N-04)
    const raw = db.prepare("SELECT value_enc FROM answer").all() as { value_enc: Buffer }[];
    for (const r of raw) expect(r.value_enc.toString("latin1")).not.toContain(marker);

    // After B answers, both see both answers
    await put("/api/today/answer", { value: await answerFor(b, "B-ANSWER") }, b);
    const after = (await get("/api/today", b)).json() as { partner: unknown; revealed: boolean; revealedBy: string };
    expect(after.revealed).toBe(true);
    expect(after.revealedBy).toBe("both");
    expect(after.partner).toEqual(valueA);

    // The log never contains answers or names
    const all = log.join("\n");
    expect(all.length).toBeGreaterThan(0);
    expect(all).not.toContain(marker);
    expect(all).not.toContain("Secretname");
    expect(all).not.toContain("Hiddenname");
  });

  it("when the day is over, a one-sided answer is revealed without a partner answer", async () => {
    const { a, b } = await pair();
    await put("/api/today/answer", { value: await answerFor(a, "lonely") }, a);
    clock += 24 * 60 * 60 * 1000;
    const hist = (await get("/api/history", b)).json() as { revealed: boolean; revealedBy: string; partner: unknown; mine: unknown }[];
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ revealed: true, revealedBy: "timeout", mine: null });
    expect(hist[0]!.partner).not.toBeNull();
  });

  it("an outsider token sees nothing", async () => {
    await pair();
    const other = (await post("/api/pair/create", { name: "Kim", tz: "Europe/Berlin", personalAuth: personal() })).json() as { token: string };
    const hist = await get("/api/history", other.token);
    expect(hist.json()).toEqual([]);
    expect((await get("/api/today", "not-a-valid-token-at-all-xxxx")).statusCode).toBe(401);
  });
});

describe("personal vault (F-07)", () => {
  it("stores ciphertext per member; members cannot read each other's vault", async () => {
    const { a, b } = await pair();
    const data = randomBytes(100).toString("base64");
    expect((await put("/api/vault", { data }, a)).statusCode).toBe(200);
    expect(((await get("/api/vault", a)).json() as { data: string }).data).toBe(data);
    expect(((await get("/api/vault", b)).json() as { data: string | null }).data).toBeNull();
  });

  it("keeps the vault key only as wrapped by the device, per member (M21)", async () => {
    const { a, b, aKey, bKey } = await pair();
    const wrap = randomBytes(60).toString("base64");
    expect((await put("/api/vault/wrap", { wrap: randomBytes(20).toString("base64"), personalAuth: aKey }, a)).statusCode).toBe(400);
    expect((await put("/api/vault/wrap", { wrap: "not base64!", personalAuth: aKey }, a)).statusCode).toBe(400);
    // Only with the own personal passphrase: not without, not with the other person's.
    expect((await put("/api/vault/wrap", { wrap }, a)).statusCode).toBe(400);
    expect((await put("/api/vault/wrap", { wrap, personalAuth: bKey }, a)).statusCode).toBe(400);
    expect((await put("/api/vault/wrap", { wrap, personalAuth: aKey }, a)).statusCode).toBe(200);
    expect(((await get("/api/vault", a)).json() as { wrap: string }).wrap).toBe(wrap);
    expect(((await get("/api/vault", b)).json() as { wrap: string | null }).wrap).toBeNull();
  });
});

describe("voice note (F-11)", () => {
  // Minimal WebM header plus a marker that must never leak before the reveal.
  const webm = (marker: string) => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(32, 1), Buffer.from(marker)]);
  const putVoice = (token: string, data: Buffer, type = "audio/webm;codecs=opus", ms = "4200") =>
    app.inject({
      method: "PUT",
      url: "/api/today/voice",
      payload: data,
      headers: { authorization: `Bearer ${token}`, "content-type": type, "x-duration-ms": ms },
    });

  it("is stored encrypted and reaches the partner only after the reveal (A-02)", async () => {
    const { a, b } = await pair();
    const marker = "VOICE-SECRET-91c2";
    const res = await putVoice(a, webm(marker));
    expect(res.statusCode).toBe(200);
    expect((res.json() as { myVoiceMs: number }).myVoiceMs).toBe(4200);

    const raw = db.prepare("SELECT data_enc FROM voice").all() as { data_enc: Buffer }[];
    expect(raw[0]!.data_enc.toString("latin1")).not.toContain(marker);

    const today = (await get("/api/today", b)).json() as { date: string; partnerVoiceMs: unknown };
    expect(today.partnerVoiceMs).toBeNull();
    const early = await get(`/api/voice/${today.date}/partner`, b);
    expect(early.statusCode).toBe(404);
    expect(early.body).not.toContain(marker);
    // The own note is always available to its author.
    expect((await get(`/api/voice/${today.date}/mine`, a)).rawPayload.toString("latin1")).toContain(marker);

    await put("/api/today/answer", { value: await answerFor(a, "x") }, a);
    await put("/api/today/answer", { value: await answerFor(b, "y") }, b);
    const after = (await get("/api/today", b)).json() as { partnerVoiceMs: number };
    expect(after.partnerVoiceMs).toBe(4200);
    const late = await get(`/api/voice/${today.date}/partner`, b);
    expect(late.statusCode).toBe(200);
    expect(late.headers["content-type"]).toBe("audio/webm;codecs=opus");
    expect(late.rawPayload.toString("latin1")).toContain(marker);
    expect(log.join("\n")).not.toContain(marker);

    // Locked after the reveal.
    expect((await putVoice(a, webm("later"))).statusCode).toBe(409);
    expect((await app.inject({ method: "DELETE", url: "/api/today/voice", headers: { authorization: `Bearer ${a}` } })).statusCode).toBe(409);
  });

  it("can be replaced and deleted before the reveal", async () => {
    const { a } = await pair();
    await putVoice(a, webm("one"));
    expect(((await putVoice(a, webm("two"), "audio/webm", "9000")).json() as { myVoiceMs: number }).myVoiceMs).toBe(9000);
    const del = await app.inject({ method: "DELETE", url: "/api/today/voice", headers: { authorization: `Bearer ${a}` } });
    expect((del.json() as { myVoiceMs: unknown }).myVoiceMs).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM voice").get()).toEqual({ n: 0 });
  });

  it("rejects other files, wrong types, too long notes and too large uploads", async () => {
    const { a } = await pair();
    expect((await putVoice(a, Buffer.alloc(64, 7))).statusCode).toBe(400); // not WebM
    expect((await putVoice(a, webm("x"), "audio/wav")).statusCode).toBe(400);
    expect((await putVoice(a, webm("x"), "audio/webm", "90000")).statusCode).toBe(400);
    expect((await putVoice(a, webm("x"), "audio/webm", "abc")).statusCode).toBe(400);
    const ogg = Buffer.concat([Buffer.from("OggS"), Buffer.alloc(40)]);
    expect((await putVoice(a, ogg, "audio/ogg;codecs=opus")).statusCode).toBe(200);
    const mp4 = Buffer.concat([Buffer.alloc(4), Buffer.from("ftypM4A "), Buffer.alloc(40)]);
    expect((await putVoice(a, mp4, "audio/mp4")).statusCode).toBe(200);
    const big = Buffer.concat([webm("x"), Buffer.alloc(2 * 1024 * 1024)]);
    expect((await putVoice(a, big)).statusCode).toBe(413);
    expect((await get("/api/voice/2026-12-07/partner", "nope")).statusCode).toBe(401);
    expect((await get("/api/voice/../mine", a)).statusCode).toBe(404);
  });
});
