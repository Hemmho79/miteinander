// M13: passkey sign-in on a new device (F-01). A small software authenticator (ES256, "none"
// attestation) stands in for a real device; the server checks everything with its own code.
import { createHash, createSign, generateKeyPairSync, randomBytes, type KeyObject } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { openDb, type DB } from "./db.js";
import type { Question } from "./shared/logic.js";

const ORIGIN = "https://paare.example.org";
const RP_ID = "paare.example.org";
const personal = () => randomBytes(32).toString("base64url");
const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");

const QUESTIONS = [
  { id: "q1", type: "text", tags: ["everyday"], status: "approved", de: { text: "Frage eins", impulse: "I" }, en: { text: "Question one", impulse: "P" } },
] as unknown as Question[];

// ---------- minimal CBOR (only what an attestation object needs) ----------
function head(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  const b = Buffer.alloc(3);
  b[0] = (major << 5) | 25;
  b.writeUInt16BE(n, 1);
  return b;
}
type Cbor = number | string | Buffer | Map<Cbor, Cbor>;
function cbor(v: Cbor): Buffer {
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === "string") return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  const parts = [head(5, v.size)];
  for (const [k, x] of v) parts.push(cbor(k), cbor(x));
  return Buffer.concat(parts);
}

/** A passkey on a simulated device. */
class Authenticator {
  readonly credId = randomBytes(16);
  private key: KeyObject;
  private pub: KeyObject;
  counter = 0;
  constructor(private origin = ORIGIN, private rpId = RP_ID) {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.key = privateKey;
    this.pub = publicKey;
  }
  private cose(): Buffer {
    const jwk = this.pub.export({ format: "jwk" }) as { x: string; y: string };
    return cbor(new Map<Cbor, Cbor>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]));
  }
  private clientData(type: string, challenge: string): Buffer {
    return Buffer.from(JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false }));
  }
  private authData(flags: number, attested?: Buffer): Buffer {
    const cnt = Buffer.alloc(4);
    cnt.writeUInt32BE(this.counter);
    return Buffer.concat([createHash("sha256").update(this.rpId).digest(), Buffer.from([flags]), cnt, attested ?? Buffer.alloc(0)]);
  }
  register(options: { challenge: string }) {
    const len = Buffer.alloc(2);
    len.writeUInt16BE(this.credId.length);
    const attested = Buffer.concat([Buffer.alloc(16), len, this.credId, this.cose()]);
    const authData = this.authData(0x45, attested); // UP, UV, AT
    const att = cbor(new Map<Cbor, Cbor>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
    return {
      id: b64u(this.credId),
      rawId: b64u(this.credId),
      type: "public-key",
      clientExtensionResults: {},
      response: { clientDataJSON: b64u(this.clientData("webauthn.create", options.challenge)), attestationObject: b64u(att), transports: ["internal"] },
    };
  }
  login(options: { challenge: string }, signWith?: Authenticator) {
    this.counter++;
    const authData = this.authData(0x05); // UP, UV
    const cd = this.clientData("webauthn.get", options.challenge);
    const signer = createSign("SHA256");
    signer.update(Buffer.concat([authData, createHash("sha256").update(cd).digest()]));
    const signature = signer.sign((signWith ?? this).key);
    return {
      id: b64u(this.credId),
      rawId: b64u(this.credId),
      type: "public-key",
      clientExtensionResults: {},
      response: { clientDataJSON: b64u(cd), authenticatorData: b64u(authData), signature: b64u(signature) },
    };
  }
}

let db: DB;
let app: FastifyInstance | undefined;
const logs: string[] = [];

async function start(publicUrl = ORIGIN) {
  db = openDb(":memory:");
  logs.length = 0;
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "debug" },
    db,
    questions: QUESTIONS,
    version: "test",
    publicUrl,
    logStream: { write: (l) => void logs.push(l) },
  }));
}
afterEach(async () => {
  if (app) {
    await app.close();
    db.close();
    app = undefined;
  }
});

const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token?: string, payload?: unknown, ip = "203.0.113.5") =>
  app!.inject({ method, url, payload: payload as object, remoteAddress: ip, headers: token ? { authorization: `Bearer ${token}` } : {} });

async function pair() {
  const c = await call("POST", "/api/pair/create", undefined, { name: "Alex", tz: "Europe/Berlin", personalAuth: personal() });
  const { token: a, passphrase } = c.json() as { token: string; passphrase: string[] };
  const j = await call("POST", "/api/pair/join", undefined, { passphrase: passphrase.join(" "), name: "Sam", personalAuth: personal() });
  return { a, b: (j.json() as { token: string }).token };
}

async function register(token: string, dev = new Authenticator()) {
  const o = await call("POST", "/api/passkeys/register/options", token);
  expect(o.statusCode).toBe(200);
  const r = await call("POST", "/api/passkeys/register/verify", token, { response: dev.register(o.json()) });
  return { dev, res: r };
}

async function login(dev: Authenticator, signWith?: Authenticator, ip?: string) {
  const o = await call("POST", "/api/passkeys/login/options", undefined, undefined, ip);
  return call("POST", "/api/passkeys/login/verify", undefined, { response: dev.login(o.json(), signWith) }, ip);
}

describe("passkeys (F-01)", () => {
  it("registers a passkey and signs in on a new device with an own token", async () => {
    await start();
    const { a } = await pair();
    const opts = (await call("POST", "/api/passkeys/register/options", a)).json() as { rp: { id: string }; user: { name: string; displayName: string } };
    // No name of the person reaches the device's passkey list.
    expect(opts.rp.id).toBe(RP_ID);
    expect(JSON.stringify(opts.user)).not.toMatch(/Alex/);
    const { dev, res } = await register(a);
    expect(res.statusCode).toBe(200);

    const list = (await call("GET", "/api/passkeys", a)).json() as { available: boolean; passkeys: { id: string }[] };
    expect(list.available).toBe(true);
    expect(list.passkeys).toHaveLength(1);

    const r = await login(dev);
    expect(r.statusCode).toBe(200);
    const token = (r.json() as { token: string; wrap: string | null }).token;
    expect((r.json() as { wrap: string | null }).wrap).toBeNull();
    expect(token).not.toBe(a);
    const me = (await call("GET", "/api/me", token)).json() as { name: string; partnerName: string };
    expect(me.name).toBe("Alex");
    // Only the id and the public key are kept; no name in the table and nothing in the log.
    const row = db.prepare("SELECT * FROM passkey").get() as Record<string, unknown>;
    expect(Object.keys(row).sort()).toEqual(["counter", "created_at", "credential_id", "id", "last_used_at", "member_id", "public_key", "transports", "vault_wrap"]);
    expect(logs.join("\n")).not.toMatch(/Alex|Sam|clientDataJSON|signature/);
  });

  it("rejects a wrong signature, a reused challenge and an unknown passkey", async () => {
    await start();
    const { a } = await pair();
    const { dev } = await register(a);
    expect((await login(dev, new Authenticator())).statusCode).toBe(400);
    expect((await login(new Authenticator())).statusCode).toBe(400);

    // A challenge counts once.
    const o = (await call("POST", "/api/passkeys/login/options")).json();
    const resp = dev.login(o);
    expect((await call("POST", "/api/passkeys/login/verify", undefined, { response: resp })).statusCode).toBe(200);
    expect((await call("POST", "/api/passkeys/login/verify", undefined, { response: resp })).statusCode).toBe(400);
  });

  it("rejects a response from another site", async () => {
    await start();
    const { a } = await pair();
    const o = (await call("POST", "/api/passkeys/register/options", a)).json();
    const evil = new Authenticator("https://evil.example.com", "evil.example.com");
    expect((await call("POST", "/api/passkeys/register/verify", a, { response: evil.register(o) })).statusCode).toBe(400);
  });

  it("keeps passkeys per person: the other person can neither use nor remove them", async () => {
    await start();
    const { a, b } = await pair();
    const o = (await call("POST", "/api/passkeys/register/options", a)).json();
    // B cannot finish A's registration.
    expect((await call("POST", "/api/passkeys/register/verify", b, { response: new Authenticator().register(o) })).statusCode).toBe(400);

    await register(a);
    const id = ((await call("GET", "/api/passkeys", a)).json() as { passkeys: { id: string }[] }).passkeys[0]!.id;
    expect(((await call("GET", "/api/passkeys", b)).json() as { passkeys: unknown[] }).passkeys).toHaveLength(0);
    // M21: only the owner can store a wrapped vault key on a passkey; sign-in hands it back.
    const wrap = Buffer.alloc(60, 7).toString("base64");
    expect((await call("PUT", `/api/passkeys/${id}/wrap`, b, { wrap })).statusCode).toBe(404);
    expect((await call("PUT", `/api/passkeys/${id}/wrap`, a, { wrap: "short" })).statusCode).toBe(400);
    expect((await call("PUT", `/api/passkeys/${id}/wrap`, a, { wrap })).statusCode).toBe(200);
    expect((await call("DELETE", `/api/passkeys/${id}`, b)).statusCode).toBe(404);
    expect((await call("DELETE", `/api/passkeys/${id}`, a)).statusCode).toBe(200);
    expect(((await call("GET", "/api/passkeys", a)).json() as { passkeys: unknown[] }).passkeys).toHaveLength(0);
  });

  it("a removed passkey and unpairing end the sign-in (F-42)", async () => {
    await start();
    const { a } = await pair();
    const { dev } = await register(a);
    expect((await call("DELETE", "/api/couple", a)).statusCode).toBe(204);
    expect(db.prepare("SELECT COUNT(*) AS n FROM passkey").get()).toEqual({ n: 0 });
    expect((await login(dev)).statusCode).toBe(400);
  });

  it("limits failed sign-ins per address (N-06)", async () => {
    await start();
    const ip = "198.51.100.77";
    for (let i = 0; i < 10; i++) expect((await login(new Authenticator(), undefined, ip)).statusCode).toBe(400);
    expect((await call("POST", "/api/passkeys/login/options", undefined, undefined, ip)).statusCode).toBe(429);
  });

  it("is off without a domain: an IP address cannot be a relying party", async () => {
    await start("http://127.0.0.1:3100");
    const { a } = await pair();
    expect(((await call("GET", "/api/passkeys", a)).json() as { available: boolean }).available).toBe(false);
    expect((await call("POST", "/api/passkeys/register/options", a)).statusCode).toBe(503);
    expect((await call("POST", "/api/passkeys/login/options")).statusCode).toBe(503);
  });
});
