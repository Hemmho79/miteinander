// Important shared days (M27, F-104): anniversaries and own events of the couple. One person
// proposes, the day applies once the other agrees (F-82); either person removes it for both.
// The date is "MM-DD" (every year) or "YYYY-MM-DD" (with the year, also every year). Titles are
// encrypted and never logged; unpairing deletes them (F-42).
import { randomBytes } from "node:crypto";
import type { Database as DB } from "better-sqlite3";
import type { Auth } from "./couples.js";
import { decrypt, encrypt } from "./crypto.js";
import type { EventHub } from "./events.js";
import { validDayOfYear } from "./shared/config.js";

export const DAY_TITLE_MAX = 60;
export const DAYS_MAX = 30;

export interface SpecialDayView {
  id: string;
  title: string;
  date: string;
  agreed: boolean;
  proposedByMe: boolean;
}

type Fail = { error: "invalid" | "not_paired" | "not_found" | "too_many" | "locked" };

export class SpecialDayService {
  constructor(
    private db: DB,
    private dataKey: Buffer,
    private hub: EventHub,
    private now: () => number = Date.now,
  ) {}

  list(auth: Auth): { days: SpecialDayView[] } {
    const rows = this.db.prepare("SELECT id, title_enc, date, proposed_by, agreed_at FROM special_day WHERE grp_id = ? ORDER BY substr(date, -5), created_at").all(auth.groupId) as {
      id: string;
      title_enc: Buffer;
      date: string;
      proposed_by: string | null;
      agreed_at: number | null;
    }[];
    return {
      days: rows.map((r) => ({
        id: r.id,
        title: decrypt(this.dataKey, r.title_enc, `day|${auth.groupId}|${r.id}`),
        date: r.date,
        agreed: r.agreed_at !== null,
        proposedByMe: r.proposed_by === auth.memberId,
      })),
    };
  }

  propose(auth: Auth, title: unknown, date: unknown): { days: SpecialDayView[] } | Fail {
    if (typeof title !== "string") return { error: "invalid" };
    const t = title.normalize("NFC").replace(/\s+/g, " ").trim();
    if (t.length < 1 || t.length > DAY_TITLE_MAX || !validDayOfYear(date)) return { error: "invalid" };
    if (!this.db.prepare("SELECT 1 FROM member WHERE grp_id = ? AND id != ?").get(auth.groupId, auth.memberId)) return { error: "not_paired" };
    const n = (this.db.prepare("SELECT COUNT(*) AS n FROM special_day WHERE grp_id = ?").get(auth.groupId) as { n: number }).n;
    if (n >= DAYS_MAX) return { error: "too_many" };
    const id = randomBytes(12).toString("base64url");
    this.db
      .prepare("INSERT INTO special_day (id, grp_id, title_enc, date, proposed_by, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, auth.groupId, encrypt(this.dataKey, t, `day|${auth.groupId}|${id}`), date, auth.memberId, this.now());
    this.hub.publish(auth.groupId, "days");
    return this.list(auth);
  }

  /** Only the other person can agree; one side alone is never enough (F-82). */
  agree(auth: Auth, id: unknown): { days: SpecialDayView[] } | Fail {
    if (typeof id !== "string") return { error: "invalid" };
    const r = this.db.prepare("SELECT proposed_by, agreed_at FROM special_day WHERE id = ? AND grp_id = ?").get(id, auth.groupId) as
      | { proposed_by: string | null; agreed_at: number | null }
      | undefined;
    if (!r) return { error: "not_found" };
    if (r.proposed_by === auth.memberId) return { error: "locked" };
    if (r.agreed_at === null) this.db.prepare("UPDATE special_day SET agreed_at = ? WHERE id = ?").run(this.now(), id);
    this.hub.publish(auth.groupId, "days");
    return this.list(auth);
  }

  /** Declining a proposal or removing an agreed day: gone for both. */
  remove(auth: Auth, id: unknown): { days: SpecialDayView[] } | Fail {
    if (typeof id !== "string") return { error: "invalid" };
    if (!this.db.prepare("DELETE FROM special_day WHERE id = ? AND grp_id = ?").run(id, auth.groupId).changes) return { error: "not_found" };
    this.hub.publish(auth.groupId, "days");
    return this.list(auth);
  }

  /** Dates of the agreed days (for the reminder); titles stay encrypted. */
  agreedDates(groupId: string): string[] {
    return (this.db.prepare("SELECT date FROM special_day WHERE grp_id = ? AND agreed_at IS NOT NULL").all(groupId) as { date: string }[]).map((r) => r.date);
  }

  exportCouple(auth: Auth): { title: string; date: string; agreed: boolean }[] {
    return this.list(auth).days.map((d) => ({ title: d.title, date: d.date, agreed: d.agreed }));
  }
}
