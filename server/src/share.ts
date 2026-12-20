// Share consent (M11, F-30, F-31, E-13; M18c). One person asks, the other agrees or declines;
// nothing can be exported before both agreed. Either person can revoke at any time: from then on
// no device of the couple can export it again. A decline or a revocation is final, so nobody is
// asked twice (no pressure, E-02). Cards are drawn on the device; the server only keeps the
// consent and when the last export happened (for the "sharing" figure, F-64). No content here.
//
// Two kinds of subject: a revealed day of the daily question (table `share`, M11), and since
// M18c a heart day of a vacation plan ("match:<plan>:<day>") or a year ("year:<YYYY>") in
// `card_share`. Each kind has its own rule for what may be shared at all.
import type { Auth } from "./couples.js";
import type { DB } from "./db.js";
import type { EventHub } from "./events.js";

export type ShareStatus = "pending" | "approved" | "declined" | "revoked";

export interface ShareView {
  date: string;
  status: ShareStatus;
  /** Whether this person asked. */
  mine: boolean;
}
export interface CardShareView {
  subject: string;
  status: ShareStatus;
  mine: boolean;
}

type Fail = { error: "invalid" | "not_found" | "locked" };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The consent rules, independent of what is shared. */
class Consent {
  constructor(
    private db: DB,
    private hub: EventHub,
    private now: () => number,
    private table: "share" | "card_share",
    private col: "date" | "subject",
    private valid: (key: string) => boolean,
    /** May this be shared now? Checked when asking and again before every export. */
    private shareable: (auth: Auth, key: string) => boolean,
  ) {}

  list(auth: Auth): { key: string; status: ShareStatus; mine: boolean }[] {
    const rows = this.db.prepare(`SELECT ${this.col} AS k, status, requested_by FROM ${this.table} WHERE grp_id = ? ORDER BY ${this.col} DESC`).all(auth.groupId) as {
      k: string;
      status: ShareStatus;
      requested_by: string;
    }[];
    return rows.map((r) => ({ key: r.k, status: r.status, mine: r.requested_by === auth.memberId }));
  }

  private row(auth: Auth, key: string) {
    return this.db.prepare(`SELECT status, requested_by FROM ${this.table} WHERE grp_id = ? AND ${this.col} = ?`).get(auth.groupId, key) as
      | { status: ShareStatus; requested_by: string }
      | undefined;
  }

  private view(auth: Auth, key: string) {
    const r = this.row(auth, key)!;
    return { key, status: r.status, mine: r.requested_by === auth.memberId };
  }

  private set(auth: Auth, key: string, status: ShareStatus) {
    this.db.prepare(`UPDATE ${this.table} SET status = ?, decided_at = ? WHERE grp_id = ? AND ${this.col} = ?`).run(status, this.now(), auth.groupId, key);
    this.hub.publish(auth.groupId, "share");
  }

  private ok(key: unknown): key is string {
    return typeof key === "string" && key.length <= 100 && this.valid(key);
  }

  request(auth: Auth, key: unknown) {
    if (!this.ok(key)) return { error: "invalid" } as Fail;
    if (!this.shareable(auth, key)) return { error: "not_found" } as Fail;
    const r = this.row(auth, key);
    if (r) return r.status === "pending" || r.status === "approved" ? this.view(auth, key) : ({ error: "locked" } as Fail);
    this.db
      .prepare(`INSERT INTO ${this.table} (grp_id, ${this.col}, requested_by, requested_at, status) VALUES (?, ?, ?, ?, 'pending')`)
      .run(auth.groupId, key, auth.memberId, this.now());
    this.hub.publish(auth.groupId, "share");
    return this.view(auth, key);
  }

  /** The other person answers the request. */
  decide(auth: Auth, key: unknown, approve: unknown) {
    if (!this.ok(key) || typeof approve !== "boolean") return { error: "invalid" } as Fail;
    const r = this.row(auth, key);
    if (!r) return { error: "not_found" } as Fail;
    if (r.status !== "pending" || r.requested_by === auth.memberId) return { error: "locked" } as Fail;
    this.set(auth, key, approve ? "approved" : "declined");
    return this.view(auth, key);
  }

  /** Either person, at any time, also while still pending; final (F-31). */
  revoke(auth: Auth, key: unknown) {
    if (!this.ok(key)) return { error: "invalid" } as Fail;
    const r = this.row(auth, key);
    if (!r) return { error: "not_found" } as Fail;
    if (r.status === "pending" || r.status === "approved") this.set(auth, key, "revoked");
    return this.view(auth, key);
  }

  /** Called right before the device draws and hands out the card; refused unless both agreed. */
  exported(auth: Auth, key: unknown) {
    if (!this.ok(key)) return { error: "invalid" } as Fail;
    const r = this.row(auth, key);
    if (!r) return { error: "not_found" } as Fail;
    if (r.status !== "approved" || !this.shareable(auth, key)) return { error: "locked" } as Fail;
    this.db.prepare(`UPDATE ${this.table} SET last_export_at = ? WHERE grp_id = ? AND ${this.col} = ?`).run(this.now(), auth.groupId, key);
    return this.view(auth, key);
  }
}

const isFail = (r: object): r is Fail => "error" in r;

/** The share card of a revealed day (M11). */
export class ShareService {
  private c: Consent;
  constructor(db: DB, hub: EventHub, now: () => number) {
    // Both answered and the day is revealed (A-02).
    const shareable = (auth: Auth, date: string) => {
      const d = db.prepare("SELECT revealed_at FROM daily WHERE grp_id = ? AND date = ?").get(auth.groupId, date) as { revealed_at: number | null } | undefined;
      if (!d?.revealed_at) return false;
      const n = db.prepare("SELECT COUNT(*) AS n FROM answer WHERE grp_id = ? AND date = ?").get(auth.groupId, date) as { n: number };
      return n.n === 2;
    };
    this.c = new Consent(db, hub, now, "share", "date", (k) => DATE.test(k), shareable);
  }
  private out(r: Fail | { key: string; status: ShareStatus; mine: boolean }): Fail | ShareView {
    return isFail(r) ? r : { date: r.key, status: r.status, mine: r.mine };
  }
  list(auth: Auth): ShareView[] {
    return this.c.list(auth).map((r) => ({ date: r.key, status: r.status, mine: r.mine }));
  }
  request(auth: Auth, date: unknown) {
    return this.out(this.c.request(auth, date));
  }
  decide(auth: Auth, date: unknown, approve: unknown) {
    return this.out(this.c.decide(auth, date, approve));
  }
  revoke(auth: Auth, date: unknown) {
    return this.out(this.c.revoke(auth, date));
  }
  exported(auth: Auth, date: unknown) {
    return this.out(this.c.exported(auth, date));
  }
}

const SUBJECT = /^(match:[A-Za-z0-9_-]{1,64}:\d{4}-\d{2}-\d{2}|year:\d{4})$/;

/** M18c: the date-match card of a heart day and "Euer Jahr in Herzen". */
export class CardShareService {
  private c: Consent;
  constructor(db: DB, hub: EventHub, now: () => number, shareable: (auth: Auth, subject: string) => boolean) {
    this.c = new Consent(db, hub, now, "card_share", "subject", (k) => SUBJECT.test(k), shareable);
  }
  private out(r: Fail | { key: string; status: ShareStatus; mine: boolean }): Fail | CardShareView {
    return isFail(r) ? r : { subject: r.key, status: r.status, mine: r.mine };
  }
  list(auth: Auth): CardShareView[] {
    return this.c.list(auth).map((r) => ({ subject: r.key, status: r.status, mine: r.mine }));
  }
  request(auth: Auth, subject: unknown) {
    return this.out(this.c.request(auth, subject));
  }
  decide(auth: Auth, subject: unknown, approve: unknown) {
    return this.out(this.c.decide(auth, subject, approve));
  }
  revoke(auth: Auth, subject: unknown) {
    return this.out(this.c.revoke(auth, subject));
  }
  exported(auth: Auth, subject: unknown) {
    return this.out(this.c.exported(auth, subject));
  }
}
