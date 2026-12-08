// Google sign-in (F-08, Prüfpunkt 11) against the stand-in provider: link, sign in on a new
// device, one-time codes, the opt-in key escrow, unlinking and unpairing, nothing in the logs.
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, loadQuestions } from "./app.js";
import { openDb, type DB } from "./db.js";
import { createOidc, type IdClaims, type OidcProvider } from "./google.js";

const questions = loadQuestions(path.resolve(__dirname, "../../content/questions.json"));
const personal = () => randomBytes(32).toString("base64url");

let db: DB;
let app: FastifyInstance;
let clock: number;
let log: string[];

async function setup(google: { provider: OidcProvider; clientId: string } | null) {
  db = openDb(":memory:");
  log = [];
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
    db,
    questions,
    version: "test",
    now: () => clock,
    google,
    publicUrl: "https://example.test",
    logStream: { write: (l: string) => void log.push(l) },
  }));
}

beforeEach(async () => {
  clock = Date.UTC(2026, 11, 7, 10, 0, 0);
  await setup(createOidc({ mode: "fake" }, () => clock));
});
afterEach(async () => {
  await app.close();
  db.close();
});

const call = (method: "GET" | "PUT" | "POST" | "DELETE", url: string, token?: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object, headers: token ? { authorization: `Bearer ${token}` } : {} });

async function pair() {
  const aKey = personal();
  const c = await call("POST", "/api/pair/create", undefined, { name: "Alex", tz: "Europe/Berlin", personalAuth: aKey });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await call("POST", "/api/pair/join", undefined, { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() });
  return { a, b: (j.json() as { token: string }).token, aKey };
}

/** Runs the browser part: start, the sign-in page, back to the callback. Returns the fragment. */
async function flow(intent: "link" | "signin", account: string, token?: string): Promise<string> {
  const s = await call("POST", "/api/google/start", token, { intent });
  expect(s.statusCode).toBe(200);
  const url = new URL((s.json() as { url: string }).url, "https://example.test");
  expect(url.pathname).toBe("/api/google/fake-authorize");
  const q = new URLSearchParams({ ...Object.fromEntries(url.searchParams), account });
  const approve = await call("GET", `/api/google/fake-approve?${q.toString()}`);
  expect(approve.statusCode).toBe(303);
  const cb = await call("GET", approve.headers.location as string);
  expect(cb.statusCode).toBe(303);
  return (cb.headers.location as string).replace(/^\/google#/, "");
}

describe("Google sign-in (fake provider)", () => {
  it("is off without a provider and on with one", async () => {
    expect((await call("GET", "/api/google/config")).json()).toEqual({ available: true });
    await app.close();
    db.close();
    await setup(null);
    expect((await call("GET", "/api/google/config")).json()).toEqual({ available: false });
    expect((await call("POST", "/api/google/start", undefined, { intent: "signin" })).statusCode).toBe(503);
    expect((await call("GET", "/api/google/fake-authorize")).statusCode).toBe(404);
  });

  it("asks Google for openid only, with PKCE, state and nonce", async () => {
    const real = createOidc({ mode: "google", clientId: "cid", clientSecret: "secret" }, () => clock)!;
    const u = new URL(real.provider.authUrl({ state: "s", nonce: "n", challenge: "c", redirectUri: "https://example.test/api/google/callback" }));
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u.searchParams.get("scope")).toBe("openid");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("client_secret")).toBeNull();
    expect(() => createOidc({ mode: "google" }, () => clock)).toThrow();
  });

  it("links a person, then signs in on a new device with a one-time code", async () => {
    const { a } = await pair();
    expect((await call("POST", "/api/google/start", undefined, { intent: "link" })).statusCode).toBe(400);
    expect(await flow("link", "alex", a)).toBe("result=linked");
    expect((await call("GET", "/api/google/status", a)).json()).toEqual({ available: true, linked: true, escrow: false });
    // Only a keyed hash is stored, not Google's id.
    const row = db.prepare("SELECT google_hash FROM member WHERE google_hash IS NOT NULL").get() as { google_hash: string };
    expect(row.google_hash).not.toContain("fake-alex");

    const frag = await flow("signin", "alex");
    expect(frag).toMatch(/^code=[A-Za-z0-9_-]{32}$/);
    const code = frag.slice(5);
    const r = await call("POST", "/api/google/redeem", undefined, { code });
    expect(r.statusCode).toBe(200);
    const { token, escrow } = r.json() as { token: string; escrow: boolean };
    expect(escrow).toBe(false);
    expect(((await call("GET", "/api/me", token)).json() as { name: string }).name).toBe("Alex");
    // The code works once.
    expect((await call("POST", "/api/google/redeem", undefined, { code })).statusCode).toBe(400);
  });

  it("does not sign in an unknown account, and one account links one person only", async () => {
    const { a, b } = await pair();
    expect(await flow("signin", "nobody")).toBe("error=unknown");
    expect(await flow("link", "alex", a)).toBe("result=linked");
    expect(await flow("link", "alex", b)).toBe("error=taken");
    expect((await call("GET", "/api/google/status", b)).json()).toMatchObject({ linked: false });
  });

  it("rejects a replayed or unknown state and an expired one-time code", async () => {
    const { a } = await pair();
    const s = await call("POST", "/api/google/start", a, { intent: "link" });
    const url = new URL((s.json() as { url: string }).url, "https://example.test");
    const q = new URLSearchParams({ ...Object.fromEntries(url.searchParams), account: "alex" });
    const cbUrl = (await call("GET", `/api/google/fake-approve?${q.toString()}`)).headers.location as string;
    expect((await call("GET", cbUrl)).headers.location).toBe("/google#result=linked");
    expect((await call("GET", cbUrl)).headers.location).toBe("/google#error=failed");
    expect((await call("GET", "/api/google/callback?code=x&state=y")).headers.location).toBe("/google#error=failed");

    const code = (await flow("signin", "alex")).slice(5);
    clock += 3 * 60_000;
    expect((await call("POST", "/api/google/redeem", undefined, { code })).statusCode).toBe(400);
  });

  it("rejects a state after ten minutes", async () => {
    const { a } = await pair();
    const s = await call("POST", "/api/google/start", a, { intent: "link" });
    const url = new URL((s.json() as { url: string }).url, "https://example.test");
    const q = new URLSearchParams({ ...Object.fromEntries(url.searchParams), account: "alex" });
    const cbUrl = (await call("GET", `/api/google/fake-approve?${q.toString()}`)).headers.location as string;
    clock += 11 * 60_000;
    expect((await call("GET", cbUrl)).headers.location).toBe("/google#error=failed");
  });

  it("limits wrong one-time codes per address", async () => {
    for (let i = 0; i < 10; i++) expect((await call("POST", "/api/google/redeem", undefined, { code: `wrong${i}` })).statusCode).toBe(400);
    expect((await call("POST", "/api/google/redeem", undefined, { code: "wrong" })).statusCode).toBe(429);
  });

  it("stores the vault key only with consent and the personal passphrase; unlinking removes it", async () => {
    const { a, aKey } = await pair();
    const key = randomBytes(32).toString("base64url");
    expect((await call("PUT", "/api/google/escrow", a, { personalAuth: aKey, key })).statusCode).toBe(409); // not linked
    await flow("link", "alex", a);
    expect((await call("PUT", "/api/google/escrow", a, { personalAuth: personal(), key })).statusCode).toBe(400);
    expect((await call("PUT", "/api/google/escrow", a, { personalAuth: aKey, key: "short" })).statusCode).toBe(400);
    expect((await call("GET", "/api/google/escrow", a)).statusCode).toBe(404);
    const ok = await call("PUT", "/api/google/escrow", a, { personalAuth: aKey, key });
    expect(ok.json()).toMatchObject({ linked: true, escrow: true });
    // Encrypted at rest.
    const row = db.prepare("SELECT key_escrow FROM member WHERE key_escrow IS NOT NULL").get() as { key_escrow: Buffer };
    expect(row.key_escrow.toString("latin1")).not.toContain(key);

    // New device via Google gets the key back.
    const { token, escrow } = (await call("POST", "/api/google/redeem", undefined, { code: (await flow("signin", "alex")).slice(5) })).json() as { token: string; escrow: boolean };
    expect(escrow).toBe(true);
    expect((await call("GET", "/api/google/escrow", token)).json()).toEqual({ key });

    // Revoking deletes the key; the link stays.
    expect((await call("DELETE", "/api/google/escrow", a)).json()).toMatchObject({ linked: true, escrow: false });
    await call("PUT", "/api/google/escrow", a, { personalAuth: aKey, key });
    // Unlinking removes link and key.
    expect((await call("DELETE", "/api/google", a)).json()).toMatchObject({ linked: false, escrow: false });
    expect(db.prepare("SELECT COUNT(*) AS n FROM member WHERE google_hash IS NOT NULL OR key_escrow IS NOT NULL").get()).toEqual({ n: 0 });
    expect(await flow("signin", "alex")).toBe("error=unknown");
  });

  it("unpairing removes link and key for both (F-42), the account can link again later", async () => {
    const { a, b, aKey } = await pair();
    await flow("link", "alex", a);
    await flow("link", "sam", b);
    await call("PUT", "/api/google/escrow", a, { personalAuth: aKey, key: randomBytes(32).toString("base64url") });
    expect((await call("DELETE", "/api/couple", b)).statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM member").get()).toEqual({ n: 0 });
    expect(await flow("signin", "alex")).toBe("error=unknown");
    const again = await pair();
    expect(await flow("link", "alex", again.a)).toBe("result=linked");
  });

  it("export says whether a link and a key exist, without any id", async () => {
    const { a } = await pair();
    await flow("link", "alex", a);
    const ex = (await call("GET", "/api/export", a)).json() as { google: unknown };
    expect(ex.google).toEqual({ linked: true, keyStored: false });
    expect(JSON.stringify(ex)).not.toContain("fake-alex");
  });

  it("keeps codes, states and tokens out of the log", async () => {
    const { a } = await pair();
    await flow("link", "alex", a);
    const code = (await flow("signin", "alex")).slice(5);
    const { token } = (await call("POST", "/api/google/redeem", undefined, { code })).json() as { token: string };
    const all = log.join("\n");
    expect(all).toContain("/api/google/callback");
    expect(all).not.toMatch(/callback\?|fake-approve\?|fake-authorize\?/);
    expect(all).not.toContain(code);
    expect(all).not.toContain(token);
    expect(all).not.toContain("alex");
  });
});

describe("Google sign-in: checks on the id token", () => {
  let claims: Partial<IdClaims>;
  const provider: OidcProvider = {
    mode: "google",
    authUrl: (p) => `https://accounts.google.com/?${new URLSearchParams({ state: p.state, nonce: p.nonce }).toString()}`,
    exchange: async () => claims as IdClaims,
  };

  beforeEach(async () => {
    await app.close();
    db.close();
    await setup({ provider, clientId: "cid" });
  });

  async function signin(make: (nonce: string) => Partial<IdClaims>) {
    const url = new URL(((await call("POST", "/api/google/start", undefined, { intent: "signin" })).json() as { url: string }).url);
    claims = make(url.searchParams.get("nonce")!);
    return (await call("GET", `/api/google/callback?code=c&state=${url.searchParams.get("state")}`)).headers.location;
  }
  const good = (nonce: string): IdClaims => ({ iss: "https://accounts.google.com", aud: "cid", sub: "123", exp: clock / 1000 + 600, nonce });

  it("accepts valid claims, refuses wrong issuer, audience, nonce or an expired token", async () => {
    expect(await signin(good)).toBe("/google#error=unknown");
    expect(await signin((n) => ({ ...good(n), iss: "https://evil.example" }))).toBe("/google#error=failed");
    expect(await signin((n) => ({ ...good(n), aud: "other" }))).toBe("/google#error=failed");
    expect(await signin((n) => ({ ...good(n), nonce: `${n}x` }))).toBe("/google#error=failed");
    expect(await signin((n) => ({ ...good(n), exp: clock / 1000 - 1 }))).toBe("/google#error=failed");
    expect(await signin((n) => ({ ...good(n), sub: "" }))).toBe("/google#error=failed");
  });
});
