// Plus as a gift (F-94, M18b). Test codes from the server command (only the hash is kept, the
// code is printed once) and bought gifts: the server makes the code, keeps it encrypted until it
// is redeemed and hands it out only after payment, to whoever holds the secret of the purchase.
// No buyer data is stored; the email goes to Stripe only, for the receipt.
import { randomBytes } from "node:crypto";
import { decrypt, encrypt, keyedHash, newId, newToken, sameHash } from "./crypto.js";
import type { DB } from "./db.js";
import type { Payments, Price } from "./payments.js";
import { GIFT_PLANS, GIFT_VALID_DAYS, formatGift, giftFromBytes, type GiftPlan } from "./shared/gift.js";

const DAY = 86_400_000;

export function giftHash(hashKey: Buffer, code: string): string {
  return keyedHash(hashKey, "gift", code);
}

/** A paid code marked as test; redeeming it gives real Plus until the test codes are removed. */
export function createTestGift(db: DB, hashKey: Buffer, plan: GiftPlan, now = Date.now()): string {
  for (;;) {
    const code = giftFromBytes(randomBytes(16));
    const r = db
      .prepare(
        `INSERT OR IGNORE INTO gift (id, code_hash, plan, source, status, created_at, paid_at, expires_at)
         VALUES (?, ?, ?, 'test', 'paid', ?, ?, ?)`,
      )
      .run(newId(), giftHash(hashKey, code), plan, now, now, now + GIFT_VALID_DAYS * DAY);
    if (r.changes === 1) return code;
  }
}

/** Removes every test code and the Plus redeemed with one. Returns what was removed. */
export function removeTestGifts(db: DB): { gifts: number; licenses: number } {
  return db.transaction(() => {
    const licenses = db.prepare("DELETE FROM license WHERE id IN (SELECT license_id FROM gift WHERE source = 'test' AND license_id IS NOT NULL)").run().changes;
    const gifts = db.prepare("DELETE FROM gift WHERE source = 'test'").run().changes;
    return { gifts, licenses };
  })();
}

/** Counts per source and status; never a code. */
export function giftSummary(db: DB): { source: string; status: string; n: number }[] {
  return db.prepare("SELECT source, status, COUNT(*) AS n FROM gift GROUP BY source, status ORDER BY source, status").all() as {
    source: string;
    status: string;
    n: number;
  }[];
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/;
// Long enough for payment methods the bank confirms later (zu prüfen: which ones Stripe offers).
const PENDING_MS = 7 * DAY;

export type GiftFail = { error: "invalid" | "unavailable" | "not_found" };
export interface GiftStatus {
  status: "pending" | "paid" | "redeemed";
  plan: GiftPlan;
  /** Only once paid and until it is redeemed. */
  code: string | null;
  expiresAt: number | null;
}

export class GiftService {
  constructor(
    private db: DB,
    private keys: { hashKey: Buffer; dataKey: Buffer },
    private payments: Payments | null,
    private now: () => number,
  ) {}

  async offer(): Promise<{ mode: "stripe" | "fake"; publishableKey: string | null; prices: Price[] } | null> {
    if (!this.payments) return null;
    try {
      const prices = (await this.payments.prices()).filter((p) => (GIFT_PLANS as string[]).includes(p.plan));
      return prices.length ? { mode: this.payments.mode, publishableKey: this.payments.publishableKey, prices } : null;
    } catch {
      return null;
    }
  }

  async checkout(plan: unknown, email: unknown): Promise<GiftFail | { id: string; secret: string; clientSecret: string; ref: string }> {
    if (!this.payments) return { error: "unavailable" };
    if (!GIFT_PLANS.includes(plan as GiftPlan)) return { error: "invalid" };
    if (typeof email !== "string" || email.length > 254 || !EMAIL.test(email.trim())) return { error: "invalid" };
    const t = this.now();
    // Unpaid purchases do not stay.
    this.db.prepare("DELETE FROM gift WHERE status = 'pending' AND created_at < ?").run(t - PENDING_MS);
    const id = newId();
    const secret = newToken();
    let code = "";
    for (;;) {
      code = giftFromBytes(randomBytes(16));
      if (!this.db.prepare("SELECT 1 FROM gift WHERE code_hash = ?").get(giftHash(this.keys.hashKey, code))) break;
    }
    let c;
    try {
      c = await this.payments.giftCheckout(plan as GiftPlan, email.trim(), id);
    } catch {
      return { error: "unavailable" };
    }
    this.db
      .prepare(
        `INSERT INTO gift (id, code_hash, plan, source, status, ref, created_at, code_enc, secret_hash)
         VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
      )
      .run(id, giftHash(this.keys.hashKey, code), plan, this.payments.mode, c.ref, t, encrypt(this.keys.dataKey, code, `gift:${id}`), this.secretHash(secret));
    return { id, secret, clientSecret: c.clientSecret, ref: c.ref };
  }

  private secretHash(secret: string): string {
    return keyedHash(this.keys.hashKey, "gift-secret", secret);
  }

  /** The buyer's view: only with the secret of the purchase; the code only once it is paid. */
  status(id: unknown, secret: unknown): GiftFail | GiftStatus {
    if (typeof id !== "string" || id.length > 64 || typeof secret !== "string" || secret.length > 100) return { error: "not_found" };
    const row = this.db.prepare("SELECT plan, status, expires_at, code_enc, secret_hash, ref FROM gift WHERE id = ?").get(id) as
      | { plan: GiftPlan; status: GiftStatus["status"]; expires_at: number | null; code_enc: Buffer | null; secret_hash: string | null; ref: string | null }
      | undefined;
    if (!row || !row.secret_hash || !sameHash(row.secret_hash, this.secretHash(secret))) return { error: "not_found" };
    const code = row.status === "paid" && row.code_enc ? formatGift(decrypt(this.keys.dataKey, row.code_enc, `gift:${id}`)) : null;
    return { status: row.status, plan: row.plan, code, expiresAt: row.expires_at };
  }

  /** The payment reference of a purchase the caller holds the secret of (fake payments only). */
  refFor(id: unknown, secret: unknown): string | null {
    if (typeof id !== "string" || typeof secret !== "string") return null;
    const row = this.db.prepare("SELECT ref, secret_hash FROM gift WHERE id = ?").get(id) as { ref: string | null; secret_hash: string | null } | undefined;
    return row?.ref && row.secret_hash && sameHash(row.secret_hash, this.secretHash(secret)) ? row.ref : null;
  }
}
