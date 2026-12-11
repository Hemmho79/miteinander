// Passkeys (M13, F-01): a person registers one or more passkeys on a paired device and later signs
// in on a new device with one of them, without the shared passphrase. The server keeps only the
// credential id and the public key. Verification runs here, with no call to any third party
// (the library's metadata service is never used).
//
// A passkey hands out a device token. Since M21 it can also carry the vault key, wrapped on the
// device with the passkey's PRF output: the server stores it but can never unwrap it.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { wrapBytes, type Auth } from "./couples.js";
import { keyedHash, newId } from "./crypto.js";
import type { DB } from "./db.js";

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_PENDING = 1000;
const MAX_PER_PERSON = 10;
const RP_NAME = "miteinander";

type Pending = { kind: "register"; memberId: string; expires: number } | { kind: "login"; expires: number };

interface PasskeyRow {
  id: string;
  member_id: string;
  credential_id: string;
  public_key: Buffer;
  counter: number;
  transports: string | null;
  created_at: number;
  last_used_at: number | null;
  vault_wrap: Buffer | null;
}

export type PasskeyFail = { error: "invalid" | "unavailable" | "full" | "not_found" };

export class PasskeyService {
  /** Challenges handed out, by challenge; kept in memory only and for five minutes. */
  private pending = new Map<string, Pending>();
  readonly rpID: string | null;
  private readonly origin: string;

  constructor(
    private db: DB,
    private hashKey: Buffer,
    publicUrl: string,
    private now: () => number,
    private addDevice: (memberId: string) => string,
  ) {
    let host: string | null = null;
    let origin = "";
    try {
      const u = new URL(publicUrl);
      origin = u.origin;
      // WebAuthn needs a domain: an IP address can never be a relying party.
      host = /^[\d.]+$|^\[/.test(u.hostname) ? null : u.hostname;
    } catch {
      host = null;
    }
    this.rpID = host;
    this.origin = origin;
  }

  get available(): boolean {
    return this.rpID !== null;
  }

  /** Stable, opaque user handle per person: no id or name of ours ever reaches the authenticator. */
  private userHandle(memberId: string): Uint8Array<ArrayBuffer> {
    return bytes(Buffer.from(keyedHash(this.hashKey, "webauthn-user", memberId), "base64url"));
  }

  private remember(challenge: string, p: Pending): void {
    const t = this.now();
    for (const [k, v] of this.pending) if (v.expires < t) this.pending.delete(k);
    while (this.pending.size >= MAX_PENDING) this.pending.delete(this.pending.keys().next().value!);
    this.pending.set(challenge, p);
  }

  /** Takes the challenge out of the client data, so each one is used at most once. */
  private take(response: { response?: { clientDataJSON?: unknown } }): { challenge: string; p: Pending } | null {
    const raw = response.response?.clientDataJSON;
    if (typeof raw !== "string" || raw.length > 4096) return null;
    let challenge: unknown;
    try {
      challenge = (JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as { challenge?: unknown }).challenge;
    } catch {
      return null;
    }
    if (typeof challenge !== "string") return null;
    const p = this.pending.get(challenge);
    if (!p) return null;
    this.pending.delete(challenge);
    if (p.expires < this.now()) return null;
    return { challenge, p };
  }

  private rows(memberId: string): PasskeyRow[] {
    return this.db.prepare("SELECT * FROM passkey WHERE member_id = ? ORDER BY created_at").all(memberId) as PasskeyRow[];
  }

  list(auth: Auth): { available: boolean; passkeys: { id: string; createdAt: number; lastUsedAt: number | null }[] } {
    return {
      available: this.available,
      passkeys: this.rows(auth.memberId).map((r) => ({ id: r.id, createdAt: r.created_at, lastUsedAt: r.last_used_at })),
    };
  }

  async registerOptions(auth: Auth): Promise<PasskeyFail | Record<string, unknown>> {
    if (!this.rpID) return { error: "unavailable" };
    const existing = this.rows(auth.memberId);
    if (existing.length >= MAX_PER_PERSON) return { error: "full" };
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: this.rpID,
      // Shown in the device's passkey list. Deliberately no name: the list may be synced elsewhere.
      userName: RP_NAME,
      userDisplayName: RP_NAME,
      userID: this.userHandle(auth.memberId),
      attestationType: "none",
      excludeCredentials: existing.map((r) => ({ id: r.credential_id, transports: transportsOf(r) })),
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    });
    this.remember(options.challenge, { kind: "register", memberId: auth.memberId, expires: this.now() + CHALLENGE_TTL_MS });
    return options as unknown as Record<string, unknown>;
  }

  async registerVerify(auth: Auth, response: unknown): Promise<PasskeyFail | { id: string }> {
    if (!this.rpID) return { error: "unavailable" };
    if (!isObject(response)) return { error: "invalid" };
    const taken = this.take(response);
    if (!taken || taken.p.kind !== "register" || taken.p.memberId !== auth.memberId) return { error: "invalid" };
    if (this.rows(auth.memberId).length >= MAX_PER_PERSON) return { error: "full" };
    let info;
    try {
      const r = await verifyRegistrationResponse({
        response: response as unknown as RegistrationResponseJSON,
        expectedChallenge: taken.challenge,
        expectedOrigin: this.origin,
        expectedRPID: this.rpID,
        requireUserVerification: false,
      });
      if (!r.verified || !r.registrationInfo) return { error: "invalid" };
      info = r.registrationInfo.credential;
    } catch {
      return { error: "invalid" };
    }
    if (this.db.prepare("SELECT 1 FROM passkey WHERE credential_id = ?").get(info.id)) return { error: "invalid" };
    const id = newId();
    this.db
      .prepare("INSERT INTO passkey (id, member_id, credential_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, auth.memberId, info.id, Buffer.from(info.publicKey), info.counter, info.transports ? JSON.stringify(info.transports) : null, this.now());
    return { id };
  }

  async loginOptions(): Promise<PasskeyFail | Record<string, unknown>> {
    if (!this.rpID) return { error: "unavailable" };
    // Discoverable credentials: the device offers its own passkeys, we name none.
    const options = await generateAuthenticationOptions({ rpID: this.rpID, userVerification: "preferred" });
    this.remember(options.challenge, { kind: "login", expires: this.now() + CHALLENGE_TTL_MS });
    return options as unknown as Record<string, unknown>;
  }

  async loginVerify(response: unknown): Promise<PasskeyFail | { token: string; wrap: string | null }> {
    if (!this.rpID) return { error: "unavailable" };
    if (!isObject(response) || typeof response["id"] !== "string" || response["id"].length > 1024) return { error: "invalid" };
    const taken = this.take(response);
    if (!taken || taken.p.kind !== "login") return { error: "invalid" };
    const row = this.db.prepare("SELECT * FROM passkey WHERE credential_id = ?").get(response["id"]) as PasskeyRow | undefined;
    if (!row) return { error: "invalid" };
    let newCounter: number;
    try {
      const r = await verifyAuthenticationResponse({
        response: response as unknown as AuthenticationResponseJSON,
        expectedChallenge: taken.challenge,
        expectedOrigin: this.origin,
        expectedRPID: this.rpID,
        credential: { id: row.credential_id, publicKey: bytes(row.public_key), counter: row.counter, transports: transportsOf(row) },
        requireUserVerification: false,
      });
      if (!r.verified) return { error: "invalid" };
      newCounter = r.authenticationInfo.newCounter;
    } catch {
      return { error: "invalid" };
    }
    this.db.prepare("UPDATE passkey SET counter = ?, last_used_at = ? WHERE id = ?").run(newCounter, this.now(), row.id);
    // M21: the vault key wrapped with this passkey's PRF output; only the device can unwrap it.
    return { token: this.addDevice(row.member_id), wrap: row.vault_wrap ? row.vault_wrap.toString("base64") : null };
  }

  /** M21: stores the vault key as wrapped on the device with the PRF output of an own passkey. */
  setWrap(auth: Auth, id: unknown, wrap: unknown): PasskeyFail | { ok: true } {
    if (typeof id !== "string") return { error: "not_found" };
    const bytes = wrapBytes(wrap);
    if (!bytes) return { error: "invalid" };
    const r = this.db.prepare("UPDATE passkey SET vault_wrap = ? WHERE id = ? AND member_id = ?").run(bytes, id, auth.memberId);
    return r.changes ? { ok: true } : { error: "not_found" };
  }

  /** Only own passkeys can be removed; another person's id reads as unknown. */
  remove(auth: Auth, id: unknown): PasskeyFail | { ok: true } {
    if (typeof id !== "string") return { error: "not_found" };
    const r = this.db.prepare("DELETE FROM passkey WHERE id = ? AND member_id = ?").run(id, auth.memberId);
    return r.changes ? { ok: true } : { error: "not_found" };
  }
}

function transportsOf(r: PasskeyRow): AuthenticatorTransportFuture[] | undefined {
  return r.transports ? (JSON.parse(r.transports) as AuthenticatorTransportFuture[]) : undefined;
}

function isObject(x: unknown): x is Record<string, unknown> & { response?: { clientDataJSON?: unknown } } {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function bytes(b: Buffer): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(b.length));
  out.set(b);
  return out;
}
