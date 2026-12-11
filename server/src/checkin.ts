// Weekly check-in (M25, F-102): once a week a few fixed questions, each person answers alone.
// The other person's answers are in no answer of the server before both have answered (A-02).
// It opens on the weekday both agreed on (Sunday without agreement) and stays open for the week.
// Skipping has no effect: no streaks, no counters. Answers are encrypted, never logged, and
// deleted with the couple (F-42).
import type { Database as DB } from "better-sqlite3";
import type { Auth } from "./couples.js";
import { decrypt, encrypt } from "./crypto.js";
import type { EventHub } from "./events.js";
import { addDays, dateInZone } from "./shared/logic.js";

export const CHECKIN_QUESTIONS = 4;
export const CHECKIN_ANSWER_MAX = 1000;
/** How many revealed weeks the look back shows. */
export const HISTORY_MAX = 52;

export interface CheckinWeek {
  period: string;
  mine: string[] | null;
  partnerDone: boolean;
  /** Only when both have answered (A-02). */
  partner: string[] | null;
}

export interface CheckinView {
  day: number;
  /** The date this week's check-in opened, and when the next one opens. */
  period: string;
  next: string;
  current: CheckinWeek;
  /** Earlier weeks both answered, newest first. */
  history: CheckinWeek[];
}

type Fail = { error: "invalid" | "not_paired" | "locked" };

/** The latest date on or before `today` that falls on `day` (0 Sunday). */
export function periodStart(today: string, day: number): string {
  const wd = new Date(`${today}T12:00:00Z`).getUTCDay();
  return addDays(today, -((wd - day + 7) % 7));
}

export class CheckinService {
  constructor(
    private db: DB,
    private dataKey: Buffer,
    private hub: EventHub,
    private dayOf: (groupId: string) => number,
    private now: () => number = Date.now,
  ) {}

  private tz(groupId: string): string {
    return (this.db.prepare("SELECT tz FROM grp WHERE id = ?").get(groupId) as { tz: string }).tz;
  }

  private partnerOf(auth: Auth): string | null {
    const r = this.db.prepare("SELECT id FROM member WHERE grp_id = ? AND id != ?").get(auth.groupId, auth.memberId) as { id: string } | undefined;
    return r?.id ?? null;
  }

  private period(groupId: string): string {
    return periodStart(dateInZone(new Date(this.now()), this.tz(groupId)), this.dayOf(groupId));
  }

  private answers(groupId: string, period: string, memberId: string): string[] | null {
    const r = this.db.prepare("SELECT value_enc FROM checkin_answer WHERE grp_id = ? AND period = ? AND member_id = ?").get(groupId, period, memberId) as
      | { value_enc: Buffer }
      | undefined;
    return r ? (JSON.parse(decrypt(this.dataKey, r.value_enc, `checkin|${groupId}|${period}|${memberId}`)) as string[]) : null;
  }

  private week(auth: Auth, partner: string | null, period: string): CheckinWeek {
    const mine = this.answers(auth.groupId, period, auth.memberId);
    const theirs = partner ? this.answers(auth.groupId, period, partner) : null;
    return { period, mine, partnerDone: theirs !== null, partner: mine && theirs ? theirs : null };
  }

  view(auth: Auth): CheckinView {
    const day = this.dayOf(auth.groupId);
    const period = this.period(auth.groupId);
    const partner = this.partnerOf(auth);
    // Earlier weeks with both answers, found without decrypting anything.
    const both = partner
      ? (this.db
          .prepare(
            "SELECT period FROM checkin_answer WHERE grp_id = ? AND period < ? AND member_id IN (?, ?) GROUP BY period HAVING COUNT(*) = 2 ORDER BY period DESC LIMIT ?",
          )
          .all(auth.groupId, period, auth.memberId, partner, HISTORY_MAX) as { period: string }[])
      : [];
    return {
      day,
      period,
      next: addDays(period, 7),
      current: this.week(auth, partner, period),
      history: both.map((r) => this.week(auth, partner, r.period)),
    };
  }

  /** All answers at once; empty ones are fine, at least one is needed. Final once sent. */
  answer(auth: Auth, value: unknown): CheckinView | Fail {
    if (!Array.isArray(value) || value.length !== CHECKIN_QUESTIONS) return { error: "invalid" };
    const clean: string[] = [];
    for (const v of value as unknown[]) {
      if (typeof v !== "string") return { error: "invalid" };
      const s = v.normalize("NFC").replace(/\r\n?/g, "\n").trim();
      if (s.length > CHECKIN_ANSWER_MAX) return { error: "invalid" };
      clean.push(s);
    }
    if (clean.every((s) => s === "")) return { error: "invalid" };
    if (!this.partnerOf(auth)) return { error: "not_paired" };
    const period = this.period(auth.groupId);
    if (this.answers(auth.groupId, period, auth.memberId)) return { error: "locked" };
    this.db
      .prepare("INSERT INTO checkin_answer (grp_id, period, member_id, value_enc, answered_at) VALUES (?, ?, ?, ?, ?)")
      .run(auth.groupId, period, auth.memberId, encrypt(this.dataKey, JSON.stringify(clean), `checkin|${auth.groupId}|${period}|${auth.memberId}`), this.now());
    this.hub.publish(auth.groupId, "checkin");
    return this.view(auth);
  }

  /** Data export (F-44): own answers only. */
  exportMine(auth: Auth): { period: string; answers: string[] }[] {
    const rows = this.db.prepare("SELECT period FROM checkin_answer WHERE grp_id = ? AND member_id = ? ORDER BY period").all(auth.groupId, auth.memberId) as { period: string }[];
    return rows.map((r) => ({ period: r.period, answers: this.answers(auth.groupId, r.period, auth.memberId)! }));
  }
}
