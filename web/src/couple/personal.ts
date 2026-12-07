// Personal passphrase (F-07, Prüfpunkt 11). Generated on the device; the server never sees it.
// Two independent values are derived from it:
//   auth key  -> sent to the server, which stores only a keyed hash of it (to identify the person)
//   data key  -> stays on the device, encrypts the personal vault (AES-GCM)

const ITERATIONS = 210_000; // PBKDF2-SHA256, OWASP 2023 recommendation
const enc = new TextEncoder();

async function wordlist(): Promise<readonly string[]> {
  // Loaded on demand so the main bundle stays small.
  return (await import("../../../server/src/shared/wordlist-en")).WORDLIST_EN;
}

/** Uniform random index without modulo bias. */
function randomIndex(n: number): number {
  const limit = Math.floor(0x1_0000_0000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0]! < limit) return buf[0]! % n;
  }
}

export async function newPersonalPassphrase(words = 6): Promise<string[]> {
  const list = await wordlist();
  return Array.from({ length: words }, () => list[randomIndex(list.length)]!);
}

export function normalize(input: string): string {
  return input
    .toLowerCase()
    .split(/[^a-zäöüß]+/)
    .filter(Boolean)
    .join(" ");
}

export function wordCount(input: string): number {
  return normalize(input).split(" ").filter(Boolean).length;
}

async function derive(passphrase: string, purpose: "auth" | "data"): Promise<ArrayBuffer> {
  const base = await crypto.subtle.importKey("raw", enc.encode(normalize(passphrase)), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(`miteinander/personal/${purpose}/v1`), iterations: ITERATIONS },
    base,
    256,
  );
}

function base64url(buf: ArrayBuffer): string {
  let s = "";
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function personalAuth(passphrase: string): Promise<string> {
  return base64url(await derive(passphrase, "auth"));
}

async function dataKey(passphrase: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", await derive(passphrase, "data"), "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** The vault key as text (base64url, 43 chars). Leaves the device only with the person's
 *  consent, for the server-side key with Google sign-in (M8, F-08). */
export async function dataKeyRaw(passphrase: string): Promise<string> {
  return base64url(await derive(passphrase, "data"));
}

function keyFromRaw(raw: string): Promise<CryptoKey> {
  const bytes = Uint8Array.from(atob(raw.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** Opens the vault with the key from the server instead of the personal passphrase. */
export async function openVaultWithKey<T>(raw: string, sealed: string): Promise<T> {
  return openWith<T>(await keyFromRaw(raw), sealed);
}

/** Encrypts personal data for the vault: base64(iv | ciphertext). */
export async function sealVault(passphrase: string, data: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await dataKey(passphrase), enc.encode(JSON.stringify(data)));
  const out = new Uint8Array(12 + ct.byteLength);
  out.set(iv, 0);
  out.set(new Uint8Array(ct), 12);
  let s = "";
  for (const b of out) s += String.fromCharCode(b);
  return btoa(s);
}

export async function openVault<T>(passphrase: string, sealed: string): Promise<T> {
  return openWith<T>(await dataKey(passphrase), sealed);
}

async function openWith<T>(key: CryptoKey, sealed: string): Promise<T> {
  const bytes = Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}
