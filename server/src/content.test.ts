// M12: editorial status (A-12, F-61), topic packs as a shared choice (F-20, F-82), no repeat for
// a year (F-13) and a fixed wording variant per couple (F-60).
import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { contentMode } from "./config.js";
import { openDb, type DB } from "./db.js";
import { withoutTopics } from "./shared/config.js";
import { REPEAT_AFTER_DAYS, selectQuestion, servablePool, variantFor, type ContentMode, type Question } from "./shared/logic.js";

const personal = () => randomBytes(32).toString("base64url");
const DAY = 86_400_000;

function q(id: string, extra: Partial<Question> = {}): Question {
  return {
    id,
    type: "text",
    tags: ["everyday"],
    status: "approved",
    de: { text: `Frage ${id}`, impulse: "Impuls" },
    en: { text: `Question ${id}`, impulse: "Prompt" },
    ...extra,
  } as Question;
}

const POOL: Question[] = [
  q("b1"),
  q("b2"),
  q("b3", { ab: { de: { text: "Frage b3, anders" }, en: { text: "Question b3, other" } } } as Partial<Question>),
  q("d1", { status: "draft" }),
  q("r1", { status: "retired" }),
  q("p1", { pack: "distance" }),
  q("p2", { pack: "distance" }),
  q("p3", { pack: "queer" }),
];

let db: DB;
let app: FastifyInstance | undefined;
let clock: number;

async function start(content: ContentMode, questions = POOL, trialDays = 14) {
  db = openDb(":memory:");
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
    db,
    questions,
    version: "test",
    now: () => clock,
    logger: false,
    trialDays,
    content,
  }));
}
afterEach(async () => {
  if (app) {
    await app.close();
    db.close();
    app = undefined;
  }
});

const call = (method: "GET" | "PUT" | "POST", url: string, token?: string, payload?: unknown) =>
  app!.inject({ method, url, payload: payload as object, headers: token ? { authorization: `Bearer ${token}` } : {} });

async function pair() {
  const c = await call("POST", "/api/pair/create", undefined, { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await call("POST", "/api/pair/join", undefined, { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() });
  return { a, b: (j.json() as { token: string }).token };
}
const today = async (t: string) => (await call("GET", "/api/today", t)).json() as { questionId: string; variant: string; date: string; partner: unknown };

async function choosePacks(a: string, b: string, list: string[]) {
  for (const t of [a, b]) await call("PUT", "/api/config/consent", t, { step: "relationship", granted: true });
  expect((await call("POST", "/api/config/propose", a, { field: "packs", value: { list } })).statusCode).toBe(200);
  expect((await call("POST", "/api/config/accept", b, { field: "packs" })).statusCode).toBe(200);
}

describe("served pool (A-12)", () => {
  it("approved mode serves approved base questions only; all mode adds drafts; retired never", () => {
    expect(servablePool(POOL, "approved", []).map((x) => x.id)).toEqual(["b1", "b2", "b3"]);
    expect(servablePool(POOL, "all", []).map((x) => x.id)).toEqual(["b1", "b2", "b3", "d1"]);
    expect(servablePool(POOL, "approved", ["distance"]).map((x) => x.id)).toEqual(["b1", "b2", "b3", "p1", "p2"]);
  });

  it("production defaults to approved, everything else to all; MT_CONTENT wins", () => {
    expect(contentMode(undefined, "production")).toBe("approved");
    expect(contentMode(undefined, "development")).toBe("all");
    expect(contentMode("all", "production")).toBe("all");
    expect(contentMode("approved", undefined)).toBe("approved");
    expect(contentMode("bogus", "production")).toBe("approved");
  });

  it("the server never hands out a draft or retired question in approved mode, and says its mode", async () => {
    await start("approved");
    expect(((await call("GET", "/api/health")).json() as { content: string }).content).toBe("approved");
    const seen = new Set<string>();
    const { a } = await pair();
    for (let d = 0; d < 30; d++) {
      seen.add((await today(a)).questionId);
      clock += DAY;
    }
    expect([...seen].every((id) => ["b1", "b2", "b3"].includes(id))).toBe(true);
  });
});

describe("topic packs (F-20, F-82)", () => {
  it("count only after both agreed, need the relationship consent, and then join the pool", async () => {
    await start("approved", POOL, 3650);
    const { a, b } = await pair();
    expect((await call("POST", "/api/config/propose", a, { field: "packs", value: { list: ["distance"] } })).statusCode).toBe(409);
    await call("PUT", "/api/config/consent", a, { step: "relationship", granted: true });
    for (const bad of [{ list: [] }, { list: ["moon"] }, { list: ["queer", "queer"] }, { list: ["queer"], extra: 1 }, ["queer"]]) {
      expect((await call("POST", "/api/config/propose", a, { field: "packs", value: bad })).statusCode).toBe(400);
    }
    await call("POST", "/api/config/propose", a, { field: "packs", value: { list: ["distance"] } });
    // Proposed only: still the base pool.
    const seen = new Set<string>();
    for (let d = 0; d < 20; d++) {
      seen.add((await today(a)).questionId);
      clock += DAY;
    }
    expect([...seen].some((id) => id.startsWith("p"))).toBe(false);
    await call("PUT", "/api/config/consent", b, { step: "relationship", granted: true });
    await call("POST", "/api/config/accept", b, { field: "packs" });
    for (let d = 0; d < 60; d++) {
      seen.add((await today(a)).questionId);
      clock += DAY;
    }
    expect(seen.has("p1") || seen.has("p2")).toBe(true);
    expect(seen.has("p3")).toBe(false);
  });

  it("are Plus: usable in the trial, refused after it (402)", async () => {
    await start("approved", POOL, 14);
    const { a, b } = await pair();
    await choosePacks(a, b, ["queer"]);
    clock += 15 * DAY;
    await call("PUT", "/api/config/consent", a, { step: "relationship", granted: true });
    const r = await call("POST", "/api/config/propose", a, { field: "packs", value: { list: ["distance"] } });
    expect(r.statusCode).toBe(402);
    expect(r.json()).toEqual({ error: "plus_required" });
  });

  it("an untouched day is chosen again when its pack is turned off; an answered one stays", async () => {
    const only = [q("b1"), q("p1", { pack: "distance" })];
    await start("approved", only, 3650);
    const { a, b } = await pair();
    await choosePacks(a, b, ["distance"]);
    // Find a day that got the pack question.
    let found = false;
    for (let d = 0; d < 10 && !found; d++) {
      if ((await today(a)).questionId === "p1") found = true;
      else clock += DAY;
    }
    expect(found).toBe(true);
    await call("POST", "/api/config/remove", a, { field: "packs" });
    expect((await today(a)).questionId).toBe("b1");
  });

  it("excluded topics still apply inside packs", async () => {
    const pool = [q("b1"), q("p1", { pack: "distance", tags: ["future"] }), q("p2", { pack: "distance", tags: ["fun"] })];
    expect(withoutTopics(servablePool(pool, "approved", ["distance"]), ["future"]).map((x) => x.id)).toEqual(["b1", "p2"]);
  });
});

describe("no repeat for a year (F-13)", () => {
  it("a question comes back only after 365 days, packs included", () => {
    const pool = servablePool(POOL, "approved", ["distance", "queer"]);
    const history: { date: string; questionId: string }[] = [];
    const start = Date.UTC(2027, 0, 1);
    for (let d = 0; d < pool.length; d++) {
      const date = new Date(start + d * DAY).toISOString().slice(0, 10);
      history.push({ date, questionId: selectQuestion(pool, history, date, "seed").id });
    }
    expect(new Set(history.map((h) => h.questionId)).size).toBe(pool.length);
    expect(REPEAT_AFTER_DAYS).toBe(365);
  });
});

describe("wording variants (F-60)", () => {
  it("stay fixed per couple and question, and never reveal anything before the reveal (A-02)", async () => {
    await start("approved", [q("b3", { ab: { de: { text: "Frage b3, anders" }, en: { text: "Question b3, other" } } } as Partial<Question>)]);
    const { a, b } = await pair();
    const va = await today(a);
    expect(va.variant).toMatch(/^[ab]$/);
    expect((await today(b)).variant).toBe(va.variant);
    clock += DAY;
    expect((await today(a)).variant).toBe(va.variant);
    await call("PUT", "/api/today/answer", a, { value: { kind: "text", text: "Geheim" } });
    const vb = await call("GET", "/api/today", b);
    expect(vb.body).not.toContain("Geheim");
    // Across many couples both variants occur.
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) seen.add(variantFor(POOL[2]!, `seed-${i}`));
    expect(seen).toEqual(new Set(["a", "b"]));
    expect(variantFor(POOL[0]!, "x")).toBe("a");
  });
});

describe("pack suggestions (F-20)", () => {
  it("come only from agreed values: queer from the relationship form, long-term from ten years on, fresh in the first year", async () => {
    const { suggestPacks } = await import("./shared/config.js");
    expect(suggestPacks({}, "2026-12-07")).toEqual([]);
    expect(suggestPacks({ relationship: { form: "queerCouple" } }, "2026-12-07")).toEqual(["queer"]);
    expect(suggestPacks({ relationship: { form: "heteroCouple" }, rituals: { since: "2016-12-07" } }, "2026-12-07")).toEqual(["longterm"]);
    expect(suggestPacks({ rituals: { since: "2016-12-08" } }, "2026-12-07")).toEqual([]);
    expect(suggestPacks({ rituals: { since: "2026-03-01" } }, "2026-12-07")).toEqual(["fresh"]);
    expect(suggestPacks({ rituals: { since: "2025-12-07" } }, "2026-12-07")).toEqual([]);
    expect(suggestPacks({ rituals: { since: "2027-01-01" } }, "2026-12-07")).toEqual([]);
  });
});
