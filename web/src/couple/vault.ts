// Personal vault (M21, F-07): own details that otherwise live only on this device (preferences,
// region, home, own ideas, vetoes, the solo vacation plan, gift ideas, chosen traditions) are backed up to our
// server, encrypted here with a random vault key K. The server never sees K. K is stored on this
// device and, wrapped (AES-GCM) by this device, on the server:
//   - with the key from the personal passphrase (the same key Google sign-in may keep, M8),
//   - per passkey with its PRF output (WebAuthn PRF extension).
// A new device gets K back by unwrapping one of them, then restores the records.
import { useEffect, useState } from "react";
import { deleteRecord, getRecord, onRecordChange, putRecord } from "../solo/db";
import { api, getToken } from "./api";
import { dataKeyRaw, personalAuth } from "./personal";

/** IndexedDB records (settings store) that the vault backs up. */
export const VAULT_RECORDS = ["preferences", "prefRegion", "prefHome", "ideaLikes", "ownIdeas", "ideaVetoes", "vacation", "giftIdeas"] as const;
/** localStorage keys that the vault backs up. */
export const VAULT_LOCAL = ["mt.traditions"] as const;
const KEY_RECORD = "vaultKey";

export type VaultState = "off" | "checking" | "open" | "locked";
let state: VaultState = "off";
let personalWrap = false;
const listeners = new Set<() => void>();
const set = (s: VaultState) => {
  state = s;
  for (const fn of listeners) fn();
};
export const vaultState = () => ({ state, personalWrap });
export function onVaultChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---------- bytes and AES-GCM ----------

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const unb64url = (s: string) => unb64(s.replace(/-/g, "+").replace(/_/g, "/"));

async function aes(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw as Uint8Array<ArrayBuffer>, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(raw: Uint8Array, plain: Uint8Array): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aes(raw), plain as Uint8Array<ArrayBuffer>));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv, 0);
  out.set(ct, 12);
  return b64(out);
}

export async function unseal(raw: Uint8Array, sealed: string): Promise<Uint8Array> {
  const bytes = unb64(sealed);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, await aes(raw), bytes.slice(12)));
}

/** Key from a passkey's PRF output: HKDF-SHA-256, bound to this purpose. */
export async function prfKey(prf: ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  const base = await crypto.subtle.importKey("raw", prf as ArrayBuffer, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode("miteinander/vault/prf/v1"), info: new Uint8Array() },
    base,
    256,
  );
  return new Uint8Array(bits);
}

/** Fixed PRF input: the same passkey always yields the same output for us. */
const PRF_SALT = new TextEncoder().encode("miteinander vault key, version 1".padEnd(32, "."));

// ---------- passkey PRF ----------

type WithExtensions = { extensions?: Record<string, unknown> };

/** Asks the passkey for its PRF output along with the sign-in or registration. */
export function withPrf<T extends object>(options: T, create = false): T {
  const ext = (options as WithExtensions).extensions ?? {};
  // At registration some authenticators only report "enabled"; the output then comes with a sign-in.
  void create;
  return { ...options, extensions: { ...ext, prf: { eval: { first: PRF_SALT } } } } as T;
}

/** Takes the PRF output out of a response, so it never reaches the server. */
export function takePrf(response: { clientExtensionResults?: object }): { output?: Uint8Array; enabled: boolean } {
  const ext = (response.clientExtensionResults ?? {}) as Record<string, unknown>;
  const prf = ext["prf"] as { enabled?: boolean; results?: { first?: ArrayBuffer | Uint8Array } } | undefined;
  delete ext["prf"];
  const first = prf?.results?.first;
  return { output: first ? new Uint8Array(first as ArrayBuffer) : undefined, enabled: Boolean(prf?.enabled || first) };
}

// ---------- unlock material handed over by the sign-in flows ----------

let pending: { personal?: string; prf?: Uint8Array; prfWrap?: string | null } = {};

/** Create, join or recover with the personal passphrase: it can open (and later wrap) the vault key. */
export function offerPersonal(passphrase: string): void {
  pending = { ...pending, personal: passphrase };
}

/** Passkey sign-in: its PRF output and the wrap the server handed back. */
export function offerPrf(output: Uint8Array | undefined, wrap: string | null): void {
  pending = { ...pending, prf: output, prfWrap: wrap };
}

async function localKey(): Promise<Uint8Array | null> {
  const k = await getRecord<string>(KEY_RECORD).catch(() => undefined);
  return k ? unb64(k) : null;
}

// ---------- backup and restore ----------

type Snapshot = { v: 1; records: Record<string, unknown>; local: Record<string, string> };

async function collect(): Promise<Snapshot> {
  const records: Record<string, unknown> = {};
  for (const k of VAULT_RECORDS) {
    const v = await getRecord(k).catch(() => undefined);
    if (v !== undefined) records[k] = v;
  }
  const local: Record<string, string> = {};
  for (const k of VAULT_LOCAL) {
    try {
      const v = localStorage.getItem(k);
      if (v !== null) local[k] = v;
    } catch {
      /* storage unavailable */
    }
  }
  return { v: 1, records, local };
}

/**
 * Brings the vault's state onto this device. On a device that has just got the key (new device,
 * cleared data) the vault wins: what the app wrote there at start is only defaults. On a device
 * that had the key already, only what it lacks is filled in; its own state is the newer one.
 */
async function restore(snap: Snapshot, newDevice: boolean): Promise<void> {
  for (const k of VAULT_RECORDS) {
    if (!(k in snap.records)) continue;
    if (newDevice || (await getRecord(k).catch(() => undefined)) === undefined) await putRecord(k, snap.records[k], { quiet: true });
  }
  for (const k of VAULT_LOCAL) {
    const v = snap.local[k];
    try {
      if (v !== undefined && (newDevice || localStorage.getItem(k) === null)) localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  }
  window.dispatchEvent(new Event("mt:vault-restored"));
}

let lastSent = "";
let running: Promise<void> | null = null;

let chain: Promise<void> = Promise.resolve();

/** Encrypts the records with K and stores them, one backup after the other; skips an unchanged
 *  state. A change before the vault is open goes into the backup that ends the start. */
export function backup(): Promise<void> {
  if (state !== "open") return Promise.resolve();
  chain = chain.then(backupNow, backupNow);
  return chain;
}

async function backupNow(): Promise<void> {
  if (state !== "open" || !getToken()) return;
  const k = await localKey();
  if (!k) return;
  const json = JSON.stringify(await collect());
  if (json === lastSent) return;
  await api.vaultPut(await seal(k, new TextEncoder().encode(json)));
  lastSent = json;
}

/**
 * After sign-in (and at each start while signed in): get K, restore on a new device, back up.
 * Without K and with an existing vault, the vault stays locked until the person unlocks it.
 */
export function startVault(): Promise<void> {
  running ??= run().finally(() => (running = null));
  return running;
}

/**
 * At sign-in: wait for the vault (at most a few seconds) before the app switches over, so the key
 * from the passphrase or passkey is stored before a reload could drop it with the page.
 */
export function settleVault(ms = 8000): Promise<void> {
  if (Object.keys(pending).length === 0) return Promise.resolve();
  return Promise.race([startVault().catch(() => undefined), new Promise<void>((r) => window.setTimeout(r, ms))]);
}

/** A step of the start that does not answer in time counts as failed (slow network, busy storage). */
function inTime<T>(p: Promise<T>, ms = 10_000): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => window.setTimeout(() => reject(new Error("timeout")), ms))]);
}

async function run(): Promise<void> {
  const offered = pending;
  pending = {};
  if (state === "off") set("checking");
  let v: { data: string | null; wrap: string | null };
  try {
    v = await inTime(api.vaultGet());
  } catch {
    if (state === "checking") set("off");
    return; // offline: try again at the next start
  }
  personalWrap = Boolean(v.wrap);
  // Storage that does not answer: stop here rather than take this device for a new one.
  const stored = await inTime(localKey()).catch(() => undefined);
  if (stored === undefined) {
    if (state === "checking") set("off");
    return;
  }
  let k = stored;
  const hadKey = Boolean(k);
  let fresh = false;
  if (!k && v.wrap && offered.personal) k = await unseal(unb64url(await dataKeyRaw(offered.personal)), v.wrap).catch(() => null);
  if (!k && offered.prf && offered.prfWrap) k = await unseal(await prfKey(offered.prf), offered.prfWrap).catch(() => null);
  if (!k && v.wrap) {
    // Google sign-in with the key kept by consent (M8): the same key as the passphrase's.
    const escrow = await inTime(api.googleEscrowGet()).catch(() => null);
    if (escrow) k = await unseal(unb64url(escrow.key), v.wrap).catch(() => null);
  }
  if (!k && !v.wrap && !v.data) {
    k = crypto.getRandomValues(new Uint8Array(32));
    fresh = true;
  }
  if (!k) {
    set("locked");
    return;
  }
  await putRecord(KEY_RECORD, b64(k), { quiet: true });
  if (!v.wrap && offered.personal) {
    await api.vaultWrapPut(await seal(unb64url(await dataKeyRaw(offered.personal)), k), await personalAuth(offered.personal));
    personalWrap = true;
  }
  if (!fresh && v.data) {
    try {
      await restore(JSON.parse(new TextDecoder().decode(await unseal(k, v.data))) as Snapshot, !hadKey);
    } catch {
      /* a vault from another key: leave it, the next backup replaces it */
    }
  }
  set("open");
  await backup().catch(() => undefined);
}

/** "Mehr": unlock a locked vault, or make an open one openable with the passphrase too. */
export async function unlockWithPersonal(passphrase: string): Promise<boolean> {
  const v = await api.vaultGet();
  const raw = unb64url(await dataKeyRaw(passphrase));
  if (v.wrap) {
    const k = await unseal(raw, v.wrap).catch(() => null);
    if (!k) return false;
    if (!(await localKey())) {
      offerPersonal(passphrase);
      await startVault();
    }
    return true;
  }
  // No wrap yet: the passphrase must be the person's own, which the server checks with its hash.
  const k = await localKey();
  if (!k) return false;
  const ok = await api.vaultWrapPut(await seal(raw, k), await personalAuth(passphrase)).then(
    () => true,
    () => false,
  );
  if (!ok) return false;
  personalWrap = true;
  set(state);
  return true;
}

/** After a passkey is registered: wrap K with its PRF output, asking the passkey once more if needed. */
export async function wrapForPasskey(serverId: string, prf: Uint8Array | undefined): Promise<void> {
  const k = await localKey();
  if (!k || !prf) return;
  await api.passkeyWrapPut(serverId, await seal(await prfKey(prf), k));
}

/** Sign-out and separation: this device forgets K (the records follow the existing rules). */
export async function forgetVault(): Promise<void> {
  set("off");
  lastSent = "";
  await deleteRecord(KEY_RECORD).catch(() => undefined);
}

let timer: number | undefined;
const later = () => {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void backup().catch(() => undefined), 1500);
};
onRecordChange((key) => {
  if ((VAULT_RECORDS as readonly string[]).includes(key)) later();
});
if (typeof window !== "undefined") window.addEventListener("mt:vault-dirty", later);

/** Re-reads device records once the vault has restored them (they may arrive after the page). */
export function useVaultRestored(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const on = () => setTick((n) => n + 1);
    window.addEventListener("mt:vault-restored", on);
    return () => window.removeEventListener("mt:vault-restored", on);
  }, []);
  return tick;
}

