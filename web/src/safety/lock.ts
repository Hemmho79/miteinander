// App lock with a PIN (F-41). The PIN never leaves the device and is stored only as a
// PBKDF2 hash. Biometrics follow with the Android shell (M9).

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
