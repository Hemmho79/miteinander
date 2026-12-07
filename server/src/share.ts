// Share card consent (M11, F-30, F-31, E-13). Only for a day both answered and that is revealed
// (A-02). One person asks, the other agrees or declines; nothing can be exported before both
// agreed. Either person can revoke at any time: from then on no device of the couple can export
// that day again. A decline or a revocation is final for that day, so nobody is asked twice
// (no pressure, E-02). The card is drawn on the device; the server only keeps the consent and
// when the last export happened (for the "sharing" figure, F-64). No content is stored here.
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

type Fail = { error: "invalid" | "not_found" | "locked" };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ShareService {
  constructor(
    private db: DB,
    private hub: EventHub,
    private now: () => number,
  ) {}

  list(auth: Auth): ShareView[] {
    const rows = this.db.prepare("SELECT date, status, requested_by FROM share WHERE grp_id = ? ORDER BY date DESC").all(auth.groupId) as {
      date: string;
      status: ShareStatus;
      requested_by: string;
    }[];
    return rows.map((r) => ({ date: r.date, status: r.status, mine: r.requested_by === auth.memberId }));
  }

  private row(auth: Auth, date: string) {
    return this.db.prepare("SELECT status, requested_by FROM share WHERE grp_id = ? AND date = ?").get(auth.groupId, date) as
      | { status: ShareStatus; requested_by: string }
      | undefined;
  }

  private view(auth: Auth, date: string): ShareView {
    const r = this.row(auth, date)!;
    return { date, status: r.status, mine: r.requested_by === auth.memberId };
  }

  /** Both answered and the day is revealed. */
  private shareable(auth: Auth, date: string): boolean {
    const d = this.db.prepare("SELECT revealed_at FROM daily WHERE grp_id = ? AND date = ?").get(auth.groupId, date) as { revealed_at: number | null } | undefined;
    if (!d?.revealed_at) return false;
    const n = this.db.prepare("SELECT COUNT(*) AS n FROM answer WHERE grp_id = ? AND date = ?").get(auth.groupId, date) as { n: number };
    return n.n === 2;
  }

  request(auth: Auth, date: unknown): Fail | ShareView {
    if (typeof date !== "string" || !DATE.test(date)) return { error: "invalid" };
    if (!this.shareable(auth, date)) return { error: "not_found" };
    const r = this.row(auth, date);
    if (r) return r.status === "pending" || r.status === "approved" ? this.view(auth, date) : { error: "locked" };
    this.db.prepare("INSERT INTO share (grp_id, date, requested_by, requested_at, status) VALUES (?, ?, ?, ?, 'pending')").run(auth.groupId, date, auth.memberId, this.now());
    this.hub.publish(auth.groupId, "share");
    return this.view(auth, date);
  }

  /** The other person answers the request. */
  decide(auth: Auth, date: unknown, approve: unknown): Fail | ShareView {
    if (typeof date !== "string" || !DATE.test(date) || typeof approve !== "boolean") return { error: "invalid" };
    const r = this.row(auth, date);
    if (!r) return { error: "not_found" };
    if (r.status !== "pending" || r.requested_by === auth.memberId) return { error: "locked" };
    this.db.prepare("UPDATE share SET status = ?, decided_at = ? WHERE grp_id = ? AND date = ?").run(approve ? "approved" : "declined", this.now(), auth.groupId, date);
    this.hub.publish(auth.groupId, "share");
    return this.view(auth, date);
  }

  /** Either person, at any time, also while still pending; final for that day (F-31). */
  revoke(auth: Auth, date: unknown): Fail | ShareView {
    if (typeof date !== "string" || !DATE.test(date)) return { error: "invalid" };
    const r = this.row(auth, date);
    if (!r) return { error: "not_found" };
    if (r.status === "pending" || r.status === "approved") {
      this.db.prepare("UPDATE share SET status = 'revoked', decided_at = ? WHERE grp_id = ? AND date = ?").run(this.now(), auth.groupId, date);
      this.hub.publish(auth.groupId, "share");
    }
    return this.view(auth, date);
  }

  /** Called right before the device draws and hands out the card; refused unless both agreed. */
  exported(auth: Auth, date: unknown): Fail | ShareView {
    if (typeof date !== "string" || !DATE.test(date)) return { error: "invalid" };
    const r = this.row(auth, date);
    if (!r) return { error: "not_found" };
    if (r.status !== "approved") return { error: "locked" };
    this.db.prepare("UPDATE share SET last_export_at = ? WHERE grp_id = ? AND date = ?").run(this.now(), auth.groupId, date);
    return this.view(auth, date);
  }
}
