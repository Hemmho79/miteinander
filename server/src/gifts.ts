// Plus as a gift (F-94, M18b), the parts outside a request: test codes from the server command.
// Only the keyed hash of a code is stored; the code itself is printed once and never kept.
import { randomBytes } from "node:crypto";
import { keyedHash, newId } from "./crypto.js";
import type { DB } from "./db.js";
import { GIFT_VALID_DAYS, giftFromBytes, type GiftPlan } from "./shared/gift.js";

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
