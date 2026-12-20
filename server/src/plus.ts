// Plus per couple (F-50 to F-55, A-05, A-21). One person pays for both; the license belongs to
// the payer and survives unpairing (F-53). Shared use is free during the trial after pairing
// (F-55); solo mode, privacy and safety functions are never gated.
// Privacy: no method logs. Stripe sees an email address and a random license id only.
import type { Auth } from "./couples.js";
import { keyedHash, newId } from "./crypto.js";
import type { DB } from "./db.js";
import type { EventHub } from "./events.js";
import { PLANS, type Payments, type Plan, type Price } from "./payments.js";
import { PLAY_PRODUCTS, type PlayVerifier } from "./play.js";
import { giftHash } from "./gifts.js";
import { GIFT_VALID_DAYS, normalizeGift } from "./shared/gift.js";

const PRODUCT_OF: Record<Plan, string> = { month: "plus_month", year: "plus_year", lifetime: "plus_lifetime" };

const DAY = 86_400_000;
export const REMINDER_MS = 2 * DAY; // F-51: reminder 2 days before the end
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/;

export interface PlusConfig {
  hashKey: Buffer;
  trialDays: number;
}

export interface PlusState {
  paired: boolean;
  plus: boolean;
  via: "trial" | "license" | "grace" | null;
  /** When shared use ends without renewal; null for lifetime or while not paired. */
  endsAt: number | null;
  /** A subscription that renews by itself. */
  renews: boolean;
  /** F-51: shown from 2 days before the end. */
  reminder: "ending" | "renewing" | null;
  license: { plan: Plan; mine: boolean; cancelAtPeriodEnd: boolean; periodEnd: number | null; ref: string | null } | null;
  claimRegistered: boolean;
  offer: { mode: "stripe" | "fake"; publishableKey: string | null; prices: Price[] } | null;
  /** M9: purchases through Google Play are possible (inside the Android app only). */
  play: boolean;
  /** Where the license was bought; a Play subscription is resumed in the Play Store. */
  source: "stripe" | "fake" | "play" | "gift" | null;
}

interface LicenseRow {
  id: string;
  owner_claim: string;
  source: string;
  plan: Plan;
  status: "incomplete" | "active" | "ended";
  ref: string | null;
  period_end: number | null;
  cancel_at_period_end: number;
}

export type PlusFail = { error: "invalid" | "not_found" | "already" | "claim_required" | "not_owner" | "unavailable" | "locked" };

export class PlusService {
  constructor(
    private db: DB,
    private cfg: PlusConfig,
    private payments: Payments | null,
    private hub: EventHub,
    private now: () => number,
    private play: PlayVerifier | null = null,
  ) {}

  private claimHash(claim: string): string {
    return keyedHash(this.cfg.hashKey, "claim", claim);
  }

  /** The device's random id (F-53). Set once per member; later devices of the same person keep the first. */
  registerClaim(auth: Auth, claim: unknown): PlusFail | { ok: true } {
    if (typeof claim !== "string" || !/^[A-Za-z0-9_-]{32,64}$/.test(claim)) return { error: "invalid" };
    this.db.prepare("UPDATE member SET claim_hash = ? WHERE id = ? AND claim_hash IS NULL").run(this.claimHash(claim), auth.memberId);
    return { ok: true };
  }

  private members(groupId: string) {
    return this.db.prepare("SELECT id, slot, claim_hash, joined_at FROM member WHERE grp_id = ? ORDER BY slot").all(groupId) as {
      id: string;
      slot: number;
      claim_hash: string | null;
      joined_at: number;
    }[];
  }

  /** The active license of any member of the couple, if there is one. */
  private activeLicense(claims: string[]): LicenseRow | undefined {
    if (claims.length === 0) return undefined;
    const t = this.now();
    return this.db
      .prepare(
        `SELECT * FROM license WHERE owner_claim IN (${claims.map(() => "?").join(",")}) AND status = 'active'
         AND (period_end IS NULL OR period_end > ?) ORDER BY period_end IS NULL DESC, period_end DESC LIMIT 1`,
      )
      .get(...claims, t) as LicenseRow | undefined;
  }

  private status(groupId: string, memberId: string) {
    const g = this.db.prepare("SELECT status FROM grp WHERE id = ?").get(groupId) as { status: "open" | "paired" };
    const ms = this.members(groupId);
    const me = ms.find((m) => m.id === memberId)!;
    const claims = ms.map((m) => m.claim_hash).filter((c): c is string => Boolean(c));
    const t = this.now();
    const second = ms.find((m) => m.slot === 2);
    const trialEnd = second ? second.joined_at + this.cfg.trialDays * DAY : null;
    const license = this.activeLicense(claims);
    const grace =
      claims.length > 0
        ? (
            this.db.prepare(`SELECT MAX(until) AS until FROM grace WHERE claim IN (${claims.map(() => "?").join(",")}) AND until > ?`).get(...claims, t) as {
              until: number | null;
            }
          ).until
        : null;
    return { paired: g.status === "paired", me, license, grace, trialEnd, t };
  }

  /** May this couple use the shared Plus parts right now? Open invitations are not gated. */
  /** Sharing and exports (M11, Entscheidung des Auftraggebers): only with paid Plus, not in the
   *  trial. A running paid period after a separation (grace) still counts as paid. */
  paid(auth: Auth): boolean {
    const s = this.status(auth.groupId, auth.memberId);
    return s.paired && (Boolean(s.license) || (s.grace ?? 0) > s.t);
  }

  allowed(auth: Auth): boolean {
    const s = this.status(auth.groupId, auth.memberId);
    if (!s.paired) return true;
    return Boolean(s.license) || (s.grace ?? 0) > s.t || (s.trialEnd !== null && s.trialEnd > s.t);
  }

  async state(auth: Auth): Promise<PlusState> {
    const s = this.status(auth.groupId, auth.memberId);
    const trial = s.trialEnd !== null && s.trialEnd > s.t;
    const grace = (s.grace ?? 0) > s.t;
    const via = s.license ? "license" : grace ? "grace" : trial ? "trial" : null;
    const renews = Boolean(s.license && s.license.period_end !== null && !s.license.cancel_at_period_end);
    // The latest end of everything that grants Plus; lifetime has none.
    const ends = [s.license?.period_end, grace ? s.grace : null, s.trialEnd].filter((e): e is number => typeof e === "number");
    const endsAt = !s.paired || (s.license && s.license.period_end === null) || ends.length === 0 ? null : Math.max(...ends);
    const soon = endsAt !== null && endsAt > s.t && endsAt - s.t <= REMINDER_MS;
    let prices: Price[] = [];
    if (this.payments) {
      try {
        prices = await this.payments.prices();
      } catch {
        prices = [];
      }
    }
    return {
      paired: s.paired,
      plus: !s.paired || via !== null,
      via: s.paired ? via : null,
      endsAt,
      renews,
      reminder: s.paired && soon ? (renews && endsAt === s.license?.period_end ? "renewing" : "ending") : null,
      license: s.license
        ? {
            plan: s.license.plan,
            mine: s.license.owner_claim === s.me.claim_hash,
            cancelAtPeriodEnd: Boolean(s.license.cancel_at_period_end),
            periodEnd: s.license.period_end,
            ref: s.license.owner_claim === s.me.claim_hash ? s.license.ref : null,
          }
        : null,
      claimRegistered: Boolean(s.me.claim_hash),
      offer: this.payments && prices.length ? { mode: this.payments.mode, publishableKey: this.payments.publishableKey, prices } : null,
      play: this.play !== null,
      source: s.license ? (s.license.source as PlusState["source"]) : null,
    };
  }

  /** Starts a purchase. The email goes to Stripe only, for receipts and renewal reminders. */
  async checkout(auth: Auth, plan: unknown, email: unknown): Promise<PlusFail | { licenseId: string; clientSecret: string; ref: string }> {
    if (!this.payments) return { error: "unavailable" };
    if (!PLANS.includes(plan as Plan)) return { error: "invalid" };
    if (typeof email !== "string" || email.length > 254 || !EMAIL.test(email.trim())) return { error: "invalid" };
    const s = this.status(auth.groupId, auth.memberId);
    if (!s.paired) return { error: "locked" };
    if (!s.me.claim_hash) return { error: "claim_required" };
    if (s.license) return { error: "already" };
    // Unfinished purchases of this person are replaced, not piled up.
    this.db.prepare("DELETE FROM license WHERE owner_claim = ? AND status = 'incomplete'").run(s.me.claim_hash);
    const licenseId = newId();
    const t = this.now();
    let c;
    try {
      c = await this.payments.checkout(plan as Plan, email.trim(), licenseId);
    } catch {
      return { error: "unavailable" };
    }
    this.db
      .prepare(
        `INSERT INTO license (id, owner_claim, source, plan, status, customer, ref, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'incomplete', ?, ?, ?, ?)`,
      )
      .run(licenseId, s.me.claim_hash, this.payments.mode, plan, c.customer, c.ref, t, t);
    return { licenseId, clientSecret: c.clientSecret, ref: c.ref };
  }

  /** Cancel (or resume) at the end of the period; only the payer (A-05: two clicks in the app). */
  async setCancel(auth: Auth, cancel: boolean): Promise<PlusFail | PlusState> {
    const s = this.status(auth.groupId, auth.memberId);
    if (!s.license) return { error: "not_found" };
    if (s.license.owner_claim !== s.me.claim_hash) return { error: "not_owner" };
    if (s.license.period_end === null || !s.license.ref) return { error: "invalid" };
    if (s.license.source === "play") return this.cancelPlay(auth, s.license, cancel);
    if (!this.payments) return { error: "unavailable" };
    let r;
    try {
      r = await this.payments.setCancelAtPeriodEnd(s.license.ref, cancel);
    } catch {
      return { error: "unavailable" };
    }
    this.db
      .prepare("UPDATE license SET cancel_at_period_end = ?, period_end = ?, updated_at = ? WHERE id = ?")
      .run(r.cancelAtPeriodEnd ? 1 : 0, r.periodEnd || s.license.period_end, this.now(), s.license.id);
    this.hub.publish(auth.groupId, "plus");
    return this.state(auth);
  }

  // ---------- gifts (M18b, F-94) ----------

  /**
   * Redeems a gift code for the couple. It becomes a license of the person who redeems it, so
   * the rules of a purchase apply (F-53). A year runs from now and does not renew. Codes are
   * single use; a couple with a running license keeps the code for later ("already").
   * Returns "invalid" for every unknown, used or expired code, so a guess learns nothing.
   */
  redeemGift(auth: Auth, code: unknown): PlusFail | { ok: true } {
    const c = normalizeGift(code);
    if (!c) return { error: "invalid" };
    const s = this.status(auth.groupId, auth.memberId);
    if (!s.paired) return { error: "locked" };
    if (!s.me.claim_hash) return { error: "claim_required" };
    const hash = giftHash(this.cfg.hashKey, c);
    const t = this.now();
    const gift = this.db.prepare("SELECT id, plan, status, expires_at FROM gift WHERE code_hash = ?").get(hash) as
      | { id: string; plan: "year" | "lifetime"; status: string; expires_at: number | null }
      | undefined;
    if (!gift || gift.status !== "paid" || (gift.expires_at !== null && gift.expires_at <= t)) return { error: "invalid" };
    if (s.license) return { error: "already" };
    const licenseId = newId();
    const ok = this.db.transaction(() => {
      // The encrypted copy for the buyer is not needed any more.
      const taken = this.db
        .prepare("UPDATE gift SET status = 'redeemed', redeemed_at = ?, license_id = ?, code_enc = NULL WHERE id = ? AND status = 'paid'")
        .run(t, licenseId, gift.id);
      if (taken.changes !== 1) return false;
      this.db
        .prepare(
          `INSERT INTO license (id, owner_claim, source, plan, status, ref, period_end, cancel_at_period_end, created_at, updated_at)
           VALUES (?, ?, 'gift', ?, 'active', ?, ?, ?, ?, ?)`,
        )
        .run(licenseId, s.me.claim_hash, gift.plan, `gift_${gift.id}`, gift.plan === "year" ? t + 365 * DAY : null, gift.plan === "year" ? 1 : 0, t, t);
      return true;
    })();
    if (!ok) return { error: "invalid" };
    this.hub.publish(auth.groupId, "plus");
    return { ok: true };
  }

  // ---------- Google Play (M9, F-52) ----------

  /** The app reports a Play purchase; it counts only after Google confirms it. */
  async playPurchase(auth: Auth, productId: unknown, token: unknown): Promise<PlusFail | PlusState> {
    if (!this.play) return { error: "unavailable" };
    if (typeof productId !== "string" || !PLAY_PRODUCTS[productId] || typeof token !== "string" || token.length < 10 || token.length > 512) return { error: "invalid" };
    const s = this.status(auth.groupId, auth.memberId);
    if (!s.paired) return { error: "locked" };
    if (!s.me.claim_hash) return { error: "claim_required" };
    const known = this.db.prepare("SELECT owner_claim FROM license WHERE ref = ?").get(token) as { owner_claim: string } | undefined;
    if (known) return known.owner_claim === s.me.claim_hash ? this.state(auth) : { error: "already" };
    if (s.license) return { error: "already" };
    let p;
    try {
      p = await this.play.verify(productId, token);
    } catch {
      return { error: "unavailable" };
    }
    if (!p) return { error: "invalid" };
    // Play refunds purchases that are not acknowledged within three days; a failure is retried later.
    if (!p.acknowledged) await this.play.acknowledge(productId, token).catch(() => undefined);
    const t = this.now();
    this.db
      .prepare(
        `INSERT INTO license (id, owner_claim, source, plan, status, ref, period_end, cancel_at_period_end, created_at, updated_at)
         VALUES (?, ?, 'play', ?, 'active', ?, ?, ?, ?, ?)`,
      )
      .run(newId(), s.me.claim_hash, PLAY_PRODUCTS[productId], token, p.periodEnd, p.periodEnd !== null && !p.autoRenewing ? 1 : 0, t, t);
    this.hub.publish(auth.groupId, "plus");
    return this.state(auth);
  }

  private async cancelPlay(auth: Auth, l: LicenseRow, cancel: boolean): Promise<PlusFail | PlusState> {
    // Google's API can end the renewal, not restart it: that happens in the Play Store.
    if (!this.play || !cancel) return { error: "invalid" };
    try {
      await this.play.cancel(PRODUCT_OF[l.plan], l.ref!);
    } catch {
      return { error: "unavailable" };
    }
    this.db.prepare("UPDATE license SET cancel_at_period_end = 1, updated_at = ? WHERE id = ?").run(this.now(), l.id);
    this.hub.publish(auth.groupId, "plus");
    return this.state(auth);
  }

  /** Runs regularly: renewals, cancellations and refunds at Play, and late acknowledgements. */
  async refreshPlay(): Promise<void> {
    if (!this.play) return;
    const t = this.now();
    const rows = this.db
      .prepare("SELECT * FROM license WHERE source = 'play' AND status = 'active' AND period_end IS NOT NULL AND period_end < ? AND period_end > ?")
      .all(t + DAY, t - 30 * DAY) as LicenseRow[];
    for (const l of rows) {
      let p;
      try {
        p = await this.play.verify(PRODUCT_OF[l.plan], l.ref!);
      } catch {
        continue;
      }
      if (p) {
        if (!p.acknowledged) await this.play.acknowledge(PRODUCT_OF[l.plan], l.ref!).catch(() => undefined);
        this.db
          .prepare("UPDATE license SET period_end = ?, cancel_at_period_end = ?, updated_at = ? WHERE id = ?")
          .run(p.periodEnd, p.autoRenewing ? 0 : 1, t, l.id);
      } else if ((l.period_end ?? 0) <= t) {
        this.db.prepare("UPDATE license SET status = 'ended', updated_at = ? WHERE id = ?").run(t, l.id);
      } else continue;
      this.notifyOwner(l.owner_claim);
    }
  }

  /** Verified provider events change the license; the couple gets a signal without content. */
  webhook(raw: Buffer, signature: string | undefined): "ok" | "bad_signature" {
    if (!this.payments) return "bad_signature";
    let event;
    try {
      event = this.payments.parseWebhook(raw, signature);
    } catch {
      return "bad_signature";
    }
    const t = this.now();
    if (event.kind === "gift_paid") {
      // M18b: the gift becomes redeemable; the buyer's page picks up the code.
      this.db
        .prepare("UPDATE gift SET status = 'paid', paid_at = ?, expires_at = ?, ref = ? WHERE id = ? AND status = 'pending'")
        .run(t, t + GIFT_VALID_DAYS * DAY, event.ref, event.giftId);
      return "ok";
    }
    let row: LicenseRow | undefined;
    if (event.kind === "paid") {
      row = (this.db.prepare("SELECT * FROM license WHERE id = ?").get(event.licenseId) ??
        this.db.prepare("SELECT * FROM license WHERE ref = ?").get(event.ref)) as LicenseRow | undefined;
      if (row)
        this.db
          .prepare("UPDATE license SET status = 'active', ref = ?, period_end = ?, cancel_at_period_end = ?, updated_at = ? WHERE id = ?")
          .run(event.ref, event.periodEnd, event.cancelAtPeriodEnd ? 1 : 0, t, row.id);
    } else if (event.kind === "ended" || event.kind === "failed") {
      row = this.db.prepare("SELECT * FROM license WHERE ref = ?").get(event.ref) as LicenseRow | undefined;
      if (row && event.kind === "ended") this.db.prepare("UPDATE license SET status = 'ended', updated_at = ? WHERE id = ?").run(t, row.id);
    }
    if (row) this.notifyOwner(row.owner_claim);
    return "ok";
  }

  private notifyOwner(claim: string): void {
    const g = this.db.prepare("SELECT grp_id FROM member WHERE claim_hash = ?").all(claim) as { grp_id: string }[];
    for (const x of g) this.hub.publish(x.grp_id, "plus");
  }

  /**
   * Before unpairing (F-53): with a running subscription the other person keeps Plus until the
   * end of the paid period (for a new pairing); afterwards it stays with the payer. Deleting the
   * account (F-43) also ends the payer's subscription at once and removes the license and grace.
   */
  async beforeUnpair(auth: Auth, deleteAccount: boolean): Promise<void> {
    const s = this.status(auth.groupId, auth.memberId);
    const ms = this.members(auth.groupId);
    if (s.license && s.license.period_end !== null) {
      for (const m of ms)
        if (m.claim_hash && m.claim_hash !== s.license.owner_claim)
          this.db
            .prepare("INSERT INTO grace (claim, until) VALUES (?, ?) ON CONFLICT (claim) DO UPDATE SET until = MAX(until, excluded.until)")
            .run(m.claim_hash, s.license.period_end);
    }
    if (deleteAccount && s.me.claim_hash) {
      const own = this.db.prepare("SELECT * FROM license WHERE owner_claim = ? AND status != 'ended'").all(s.me.claim_hash) as LicenseRow[];
      for (const l of own) {
        if (!l.ref || l.source === "gift") continue; // a redeemed gift has nothing to cancel at a provider
        // Play: renewal ends; a refund for the running period is up to Google's rules.
        if (l.source === "play") await this.play?.cancel(PRODUCT_OF[l.plan], l.ref).catch(() => undefined);
        else if (this.payments) await this.payments.cancelNow(l.ref).catch(() => undefined);
      }
      this.db.prepare("DELETE FROM license WHERE owner_claim = ?").run(s.me.claim_hash);
      this.db.prepare("DELETE FROM grace WHERE claim = ?").run(s.me.claim_hash);
    }
    // Expired grace entries are not kept.
    this.db.prepare("DELETE FROM grace WHERE until <= ?").run(this.now());
  }
}
