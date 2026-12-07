// Hashing and encryption helpers. Nothing here logs.
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { WORDLIST_EN } from "./shared/wordlist-en.js";

export const PASSPHRASE_WORDS = 6;

/** Six random words from the EFF list, chosen by the server (F-07). */
export function newPassphrase(words = PASSPHRASE_WORDS): string[] {
  return Array.from({ length: words }, () => WORDLIST_EN[randomInt(WORDLIST_EN.length)]!);
}

/** Lower case, words separated by single spaces; anything but letters separates words. */
export function normalizePassphrase(input: string): string {
  return input
    .toLowerCase()
    .split(/[^a-zäöüß]+/)
    .filter(Boolean)
    .join(" ");
}

/** Keyed hash for lookups. 77-bit random secrets need no slow hash; the key protects against offline guessing. */
export function keyedHash(key: Buffer, purpose: string, value: string): string {
  return createHmac("sha256", key).update(`${purpose}\u0000${value}`).digest("base64url");
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function newId(): string {
  return randomBytes(12).toString("base64url");
}

/** AES-256-GCM; output = iv(12) | tag(16) | ciphertext. `aad` binds the value to its row. */
export function encrypt(key: Buffer, plaintext: string | Buffer, aad: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([typeof plaintext === "string" ? cipher.update(plaintext, "utf8") : cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

export function decrypt(key: Buffer, blob: Buffer, aad: string): string {
  return decryptBytes(key, blob, aad).toString("utf8");
}

export function decryptBytes(key: Buffer, blob: Buffer, aad: string): Buffer {
  const iv = blob.subarray(0, 12);
  const tag = blob.subarray(12, 28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]);
}
