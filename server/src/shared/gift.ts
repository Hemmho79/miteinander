// Gift codes (F-94, M18b): 16 characters from Crockford's base32 (80 random bits), shown in four
// groups. Input is forgiving: case, spaces and dashes do not matter, O reads as 0, I and L as 1.
export const GIFT_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const GIFT_LENGTH = 16;
export type GiftPlan = "year" | "lifetime";
export const GIFT_PLANS: GiftPlan[] = ["year", "lifetime"];
/** Validity of a gift from payment on (proposal, legally to be checked). */
export const GIFT_VALID_DAYS = 3 * 365;

/** The canonical form (16 characters) or null if it cannot be a code. */
export function normalizeGift(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 40) return null;
  const s = input
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (s.length !== GIFT_LENGTH) return null;
  for (const c of s) if (!GIFT_ALPHABET.includes(c)) return null;
  return s;
}

/** XXXX-XXXX-XXXX-XXXX */
export function formatGift(code: string): string {
  return code.match(/.{1,4}/g)!.join("-");
}

/** A new code from random bytes (one byte per character, 5 bits used). */
export function giftFromBytes(bytes: Uint8Array): string {
  if (bytes.length < GIFT_LENGTH) throw new Error("not enough random bytes");
  let out = "";
  for (let i = 0; i < GIFT_LENGTH; i++) out += GIFT_ALPHABET[bytes[i]! & 31];
  return out;
}
