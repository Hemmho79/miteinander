// App lock with a PIN (F-41). The PIN never leaves the device and is stored only as a
// PBKDF2 hash. M13: optionally also with fingerprint or face, through a passkey that lives on this
// device only. The browser asks the device; we keep the public key here and check the signature
// here. Nothing of it goes to the server. The PIN always stays as the way back.

const KEY = "mt.lock";
const ITERATIONS = 200_000;
export const LOCK_AFTER_MS = 5 * 60_000;
export const PIN_PATTERN = /^\d{4,8}$/;

interface Stored {
  salt: string;
  hash: string;
  iterations: number;
  failures?: number;
  blockedUntil?: number;
  /** M13: device credential for fingerprint or face (id and SPKI public key, base64url). */
  bio?: { id: string; key: string };
}

const b64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function read(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}
function write(s: Stored | null): void {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

async function derive(pin: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<string> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, 256);
  return b64(bits);
}

export function hasLock(): boolean {
  return read() !== null;
}

export async function setPin(pin: string): Promise<void> {
  if (!PIN_PATTERN.test(pin)) throw new Error("invalid pin");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  write({ salt: b64(salt), hash: await derive(pin, salt, ITERATIONS), iterations: ITERATIONS });
}

export function removeLock(): void {
  write(null);
}

// ---------- fingerprint or face (M13) ----------

const b64u = (bytes: ArrayBuffer | Uint8Array) => b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => unb64(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));

export function hasBio(): boolean {
  return Boolean(read()?.bio);
}

/** Whether this device can unlock with fingerprint or face. A relying party needs a domain. */
export async function bioSupported(): Promise<boolean> {
  if (typeof PublicKeyCredential === "undefined" || !window.isSecureContext) return false;
  if (/^[\d.]+$|^\[/.test(location.hostname)) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/** Sets up the device credential. Needs the PIN lock to be on. */
export async function enableBio(): Promise<void> {
  const s = read();
  if (!s) throw new Error("no lock");
  const cred = (await navigator.credentials.create({
    publicKey: {
      rp: { name: "miteinander" },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "miteinander", displayName: "miteinander" },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
      attestation: "none",
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  const res = cred?.response as AuthenticatorAttestationResponse | undefined;
  const key = res?.getPublicKey?.();
  if (!cred || !res || !key || res.getPublicKeyAlgorithm() !== -7) throw new Error("unsupported");
  write({ ...s, bio: { id: b64u(cred.rawId), key: b64u(key) } });
}

export function disableBio(): void {
  const s = read();
  if (s) write({ salt: s.salt, hash: s.hash, iterations: s.iterations, failures: s.failures, blockedUntil: s.blockedUntil });
}

/** Asks the device for fingerprint or face and checks the answer here. */
export async function unlockBio(): Promise<boolean> {
  const s = read();
  if (!s?.bio) return false;
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const cred = (await navigator.credentials.get({
    publicKey: { challenge, allowCredentials: [{ type: "public-key", id: unb64u(s.bio.id) }], userVerification: "required", timeout: 60_000 },
  })) as PublicKeyCredential | null;
  const res = cred?.response as AuthenticatorAssertionResponse | undefined;
  if (!cred || !res) return false;
  const ok = await verifyAssertion({
    authData: new Uint8Array(res.authenticatorData),
    clientDataJSON: new Uint8Array(res.clientDataJSON),
    signature: new Uint8Array(res.signature),
    spki: unb64u(s.bio.key),
    challenge: b64u(challenge),
    origin: location.origin,
    rpId: location.hostname,
  });
  if (ok) write({ ...s, failures: undefined, blockedUntil: undefined });
  return ok;
}

/** Checks a WebAuthn assertion: our challenge, our site, user verified, valid ES256 signature. */
export async function verifyAssertion(a: {
  authData: Uint8Array<ArrayBuffer>;
  clientDataJSON: Uint8Array<ArrayBuffer>;
  signature: Uint8Array<ArrayBuffer>;
  spki: Uint8Array<ArrayBuffer>;
  challenge: string;
  origin: string;
  rpId: string;
}): Promise<boolean> {
  try {
    const cd = JSON.parse(new TextDecoder().decode(a.clientDataJSON)) as { type?: string; challenge?: string; origin?: string };
    if (cd.type !== "webauthn.get" || cd.challenge !== a.challenge || cd.origin !== a.origin) return false;
    if (a.authData.length < 37) return false;
    const rpHash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(a.rpId)));
    if (!rpHash.every((v, i) => v === a.authData[i])) return false;
    const flags = a.authData[32]!;
    if (!(flags & 0x01) || !(flags & 0x04)) return false; // user present and verified
    const key = await crypto.subtle.importKey("spki", a.spki, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const cdHash = new Uint8Array(await crypto.subtle.digest("SHA-256", a.clientDataJSON));
    const data = new Uint8Array(a.authData.length + cdHash.length);
    data.set(a.authData);
    data.set(cdHash, a.authData.length);
    const raw = derToRaw(a.signature);
    return raw ? await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, raw, data) : false;
  } catch {
    return false;
  }
}

/** WebAuthn signs ES256 in DER; WebCrypto wants r and s as two 32-byte numbers. */
export function derToRaw(der: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (der[0] !== 0x30) return null;
  let i = 2;
  const out = new Uint8Array(64);
  for (let part = 0; part < 2; part++) {
    if (der[i] !== 0x02) return null;
    let len = der[i + 1]!;
    let start = i + 2;
    i = start + len;
    while (len > 32 && der[start] === 0) {
      start++;
      len--;
    }
    if (len > 32) return null;
    out.set(der.subarray(start, start + len), part * 32 + (32 - len));
  }
  return out;
}

/** Wait time after wrong PINs: none for the first four, then growing up to 15 minutes (N-06). */
export function blockedFor(now = Date.now()): number {
  const s = read();
  return s?.blockedUntil && s.blockedUntil > now ? s.blockedUntil - now : 0;
}

export async function checkPin(pin: string, now = Date.now()): Promise<"ok" | "wrong" | "blocked"> {
  const s = read();
  if (!s) return "ok";
  if (blockedFor(now) > 0) return "blocked";
  const hash = await derive(pin, unb64(s.salt), s.iterations);
  if (hash === s.hash) {
    write({ salt: s.salt, hash: s.hash, iterations: s.iterations });
    return "ok";
  }
  const failures = (s.failures ?? 0) + 1;
  const wait = failures < 5 ? 0 : Math.min(15 * 60_000, 30_000 * 2 ** (failures - 5));
  write({ ...s, failures, blockedUntil: wait ? now + wait : undefined });
  return "wrong";
}
