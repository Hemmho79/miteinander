// Google sign-in as a second way in (F-08, Prüfpunkt 11), behind a switch (MT_GOOGLE).
// Authorization code flow with PKCE, state and nonce; the app loads no Google script, the
// browser only visits Google's sign-in page. Scope "openid" only: no email, no name, no picture.
// Stored is a keyed hash of Google's account id ("sub") at the person, nothing else.
// Optional, with the person's own consent: the key of the personal vault, encrypted with
// MT_DATA_KEY, so personal data can come back without the personal passphrase (weaker).
// Privacy: nothing here logs; codes and ids never appear in logs (see app.ts serializers).
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Auth } from "./couples.js";
import { decrypt, encrypt, keyedHash } from "./crypto.js";
import type { DB } from "./db.js";

export interface IdClaims {
  iss: string;
  aud: string;
  sub: string;
  exp: number; // seconds
  nonce?: string;
}

export interface OidcProvider {
  readonly mode: "google" | "fake";
  authUrl(p: { state: string; nonce: string; challenge: string; redirectUri: string }): string;
  /** Exchanges the code at the provider's token endpoint (server to server, TLS). */
  exchange(code: string, verifier: string, redirectUri: string): Promise<IdClaims>;
}

export interface GoogleConfig {
  mode: "off" | "google" | "fake";
  clientId?: string;
  clientSecret?: string;
}

const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

const b64url = (b: Buffer) => b.toString("base64url");

/** Claims from the id_token payload. It came straight from Google's token endpoint over TLS,
 *  which OpenID Connect Core 3.1.3.7 accepts in place of checking the signature. */
function claimsOf(idToken: string): IdClaims {
  const part = idToken.split(".")[1];
  if (!part) throw new Error("bad token");
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as IdClaims;
}

export class GoogleOidc implements OidcProvider {
  readonly mode = "google" as const;
  constructor(private cfg: { clientId: string; clientSecret: string }) {}

  authUrl(p: { state: string; nonce: string; challenge: string; redirectUri: string }): string {
    const q = new URLSearchParams({
      client_id: this.cfg.clientId,
      response_type: "code",
      scope: "openid",
      redirect_uri: p.redirectUri,
      state: p.state,
      nonce: p.nonce,
      code_challenge: p.challenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
  }

  async exchange(code: string, verifier: string, redirectUri: string): Promise<IdClaims> {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: this.cfg.clientId,
        client_secret: this.cfg.clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error("token endpoint");
    const body = (await res.json()) as { id_token?: string };
    if (!body.id_token) throw new Error("no id_token");
    return claimsOf(body.id_token);
  }
}

/** Development and tests: a stand-in sign-in page on this server. Never calls Google. */
export class FakeOidc implements OidcProvider {
  readonly mode = "fake" as const;
  readonly clientId = "fake-client";
  private secret = randomBytes(32);
  private challenges = new Map<string, string>();

  constructor(private now: () => number) {}

  authUrl(p: { state: string; nonce: string; challenge: string; redirectUri: string }): string {
    const q = new URLSearchParams({ state: p.state, nonce: p.nonce, challenge: p.challenge, redirect_uri: p.redirectUri });
    return `/api/google/fake-authorize?${q.toString()}`;
  }

  /** What the fake sign-in page hands back: a signed code for the chosen test account. */
  issueCode(account: string, nonce: string, challenge: string): string {
    const payload = b64url(Buffer.from(JSON.stringify({ sub: `fake-${account}`, nonce, exp: Math.floor(this.now() / 1000) + 300 })));
    const code = `${payload}.${b64url(createHmac("sha256", this.secret).update(payload).digest())}`;
    this.challenges.set(code, challenge);
    return code;
  }

  async exchange(code: string, verifier: string): Promise<IdClaims> {
    const [payload, sig] = code.split(".");
    if (!payload || !sig) throw new Error("bad code");
    const expected = createHmac("sha256", this.secret).update(payload).digest();
    const given = Buffer.from(sig, "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error("bad code");
    // PKCE as Google does it: the verifier must match the challenge of this code, once.
    const challenge = this.challenges.get(code);
    this.challenges.delete(code);
    if (!challenge || challenge !== b64url(createHash("sha256").update(verifier).digest())) throw new Error("pkce");
    const c = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub: string; nonce: string; exp: number };
    return { iss: "https://accounts.google.com", aud: this.clientId, sub: c.sub, exp: c.exp, nonce: c.nonce };
  }
}

export function createOidc(cfg: GoogleConfig, now: () => number): { provider: OidcProvider; clientId: string } | null {
  if (cfg.mode === "fake") {
    const f = new FakeOidc(now);
    return { provider: f, clientId: f.clientId };
  }
  if (cfg.mode === "google") {
    if (!cfg.clientId || !cfg.clientSecret) throw new Error("MT_GOOGLE=google needs MT_GOOGLE_CLIENT_ID and MT_GOOGLE_CLIENT_SECRET");
    return { provider: new GoogleOidc({ clientId: cfg.clientId, clientSecret: cfg.clientSecret }), clientId: cfg.clientId };
  }
  return null;
}

// ---------- the flow ----------

const STATE_TTL_MS = 10 * 60_000;
const CODE_TTL_MS = 2 * 60_000;
const MAX_PENDING = 2000;

interface Pending {
  intent: "link" | "signin";
  memberId: string | null;
  nonce: string;
  verifier: string;
  expires: number;
}

export type GoogleResult = "linked" | "taken" | "unknown" | "failed" | { code: string };
export type GoogleFail = { error: "invalid" | "not_found" | "locked" | "unavailable" };

export class GoogleService {
  private pending = new Map<string, Pending>();
  private codes = new Map<string, { memberId: string; expires: number }>();

  constructor(
    private db: DB,
    private keys: { hashKey: Buffer; dataKey: Buffer },
    private oidc: { provider: OidcProvider; clientId: string } | null,
    private redirectUri: string,
    private now: () => number,
    private addDevice: (memberId: string) => string,
    private checkPersonal: (memberId: string, personalAuth: unknown) => boolean,
  ) {}

  get available(): boolean {
    return this.oidc !== null;
  }

  get fake(): FakeOidc | null {
    return this.oidc?.provider instanceof FakeOidc ? this.oidc.provider : null;
  }

  private subHash(sub: string): string {
    return keyedHash(this.keys.hashKey, "google", sub);
  }

  private sweep(): void {
    const t = this.now();
    for (const [k, v] of this.pending) if (v.expires <= t) this.pending.delete(k);
    for (const [k, v] of this.codes) if (v.expires <= t) this.codes.delete(k);
  }

  /** Starts a sign-in; for "link" the person is already signed in on this device. */
  start(intent: unknown, auth: Auth | null): GoogleFail | { url: string } {
    if (!this.oidc) return { error: "unavailable" };
    if (intent !== "link" && intent !== "signin") return { error: "invalid" };
    if (intent === "link" && !auth) return { error: "invalid" };
    this.sweep();
    if (this.pending.size >= MAX_PENDING) return { error: "unavailable" };
    const state = b64url(randomBytes(24));
    const nonce = b64url(randomBytes(24));
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash("sha256").update(verifier).digest());
    this.pending.set(state, { intent, memberId: intent === "link" ? auth!.memberId : null, nonce, verifier, expires: this.now() + STATE_TTL_MS });
    return { url: this.oidc.provider.authUrl({ state, nonce, challenge, redirectUri: this.redirectUri }) };
  }

  /** Google sends the browser back here. Every state works once. */
  async callback(code: unknown, state: unknown): Promise<GoogleResult> {
    if (!this.oidc || typeof state !== "string") return "failed";
    const p = this.pending.get(state);
    this.pending.delete(state);
    if (!p || p.expires <= this.now() || typeof code !== "string" || code.length > 2048) return "failed";
    let c: IdClaims;
    try {
      c = await this.oidc.provider.exchange(code, p.verifier, this.redirectUri);
    } catch {
      return "failed";
    }
    if (!ISSUERS.includes(c.iss) || c.aud !== this.oidc.clientId || typeof c.sub !== "string" || !c.sub) return "failed";
    if (typeof c.exp !== "number" || c.exp * 1000 <= this.now() || c.nonce !== p.nonce) return "failed";
    const hash = this.subHash(c.sub);
    const owner = this.db.prepare("SELECT id FROM member WHERE google_hash = ?").get(hash) as { id: string } | undefined;
    if (p.intent === "link") {
      // The person may have unpaired meanwhile.
      if (!p.memberId || !this.db.prepare("SELECT 1 FROM member WHERE id = ?").get(p.memberId)) return "failed";
      if (owner && owner.id !== p.memberId) return "taken";
      // A new account replaces an old link; a stored key stays bound to the person, not the account.
      this.db.prepare("UPDATE member SET google_hash = ? WHERE id = ?").run(hash, p.memberId);
      return "linked";
    }
    if (!owner) return "unknown";
    this.sweep();
    const one = b64url(randomBytes(24));
    this.codes.set(one, { memberId: owner.id, expires: this.now() + CODE_TTL_MS });
    return { code: one };
  }

  /** The app trades the one-time code for its own device token (the token never is in a URL). */
  redeem(code: unknown): GoogleFail | { token: string; escrow: boolean } {
    if (typeof code !== "string") return { error: "invalid" };
    const c = this.codes.get(code);
    this.codes.delete(code);
    if (!c || c.expires <= this.now()) return { error: "invalid" };
    const m = this.db.prepare("SELECT key_escrow FROM member WHERE id = ?").get(c.memberId) as { key_escrow: Buffer | null } | undefined;
    if (!m) return { error: "invalid" };
    return { token: this.addDevice(c.memberId), escrow: m.key_escrow !== null };
  }

  status(auth: Auth): { available: boolean; linked: boolean; escrow: boolean } {
    const m = this.db.prepare("SELECT google_hash, key_escrow FROM member WHERE id = ?").get(auth.memberId) as { google_hash: string | null; key_escrow: Buffer | null };
    return { available: this.available, linked: m.google_hash !== null, escrow: m.key_escrow !== null };
  }

  /** Unlinking also removes the stored key: without Google it would only weaken the protection. */
  unlink(auth: Auth) {
    this.db.prepare("UPDATE member SET google_hash = NULL, key_escrow = NULL WHERE id = ?").run(auth.memberId);
    return this.status(auth);
  }

  /** Consent: store the vault key. The personal passphrase is proven, so the key is the right one. */
  setEscrow(auth: Auth, personalAuth: unknown, key: unknown): GoogleFail | ReturnType<GoogleService["status"]> {
    const s = this.status(auth);
    if (!s.linked) return { error: "locked" };
    if (typeof key !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(key)) return { error: "invalid" };
    if (!this.checkPersonal(auth.memberId, personalAuth)) return { error: "invalid" };
    this.db.prepare("UPDATE member SET key_escrow = ? WHERE id = ?").run(encrypt(this.keys.dataKey, key, `escrow:${auth.memberId}`), auth.memberId);
    return this.status(auth);
  }

  removeEscrow(auth: Auth) {
    this.db.prepare("UPDATE member SET key_escrow = NULL WHERE id = ?").run(auth.memberId);
    return this.status(auth);
  }

  getEscrow(auth: Auth): GoogleFail | { key: string } {
    const m = this.db.prepare("SELECT key_escrow FROM member WHERE id = ?").get(auth.memberId) as { key_escrow: Buffer | null };
    if (!m.key_escrow) return { error: "not_found" };
    return { key: decrypt(this.keys.dataKey, m.key_escrow, `escrow:${auth.memberId}`) };
  }
}

