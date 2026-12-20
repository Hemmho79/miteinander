// Couple time planner (M29, F-22). Each person sets only the own free times (F-82); the other
// person never sees them, only the times both are free in the next two weeks. Only times are
// stored, nothing about children or anyone else. Unpairing deletes the patterns (F-42).
import type { Database as DB } from "better-sqlite3";
import type { Auth } from "./couples.js";
import { decrypt, encrypt } from "./crypto.js";
import type { EventHub } from "./events.js";
import { overlap, validPattern, type CouplePattern, type Part } from "./shared/coupletime.js";
import { dateInZone } from "./shared/logic.js";

export interface CoupleTimeView {
  mine: CouplePattern | null;
  partnerSet: boolean;
  /** Next 14 days, only where both are free; empty until both have set their times. */
  together: { date: string; parts: Part[] }[];
}

type Fail = { error: "invalid" | "not_paired" };

export class CoupleTimeService {
  constructor(
    private db: DB,
    private dataKey: Buffer,
    private hub: EventHub,
    private now: () => number = Date.now,
  ) {}

  private read(memberId: string): CouplePattern | null {
    const r = this.db.prepare("SELECT pattern_enc FROM couple_time WHERE member_id = ?").get(memberId) as { pattern_enc: Buffer } | undefined;
    return r ? (JSON.parse(decrypt(this.dataKey, r.pattern_enc, `coupletime|${memberId}`)) as CouplePattern) : null;
  }

  view(auth: Auth): CoupleTimeView {
    const other = this.db.prepare("SELECT id FROM member WHERE grp_id = ? AND id != ?").get(auth.groupId, auth.memberId) as { id: string } | undefined;
    const mine = this.read(auth.memberId);
    const theirs = other ? this.read(other.id) : null;
    const g = this.db.prepare("SELECT tz FROM grp WHERE id = ?").get(auth.groupId) as { tz: string };
    return {
      mine,
      partnerSet: theirs !== null,
      together: mine && theirs ? overlap(mine, theirs, dateInZone(new Date(this.now()), g.tz)) : [],
    };
  }

  set(auth: Auth, pattern: unknown): CoupleTimeView | Fail {
    if (pattern === null) {
      this.db.prepare("DELETE FROM couple_time WHERE member_id = ?").run(auth.memberId);
    } else {
      const p = validPattern(pattern);
      if (!p) return { error: "invalid" };
      if (!this.db.prepare("SELECT 1 FROM member WHERE grp_id = ? AND id != ?").get(auth.groupId, auth.memberId)) return { error: "not_paired" };
      this.db
        .prepare("INSERT INTO couple_time (member_id, grp_id, pattern_enc, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(member_id) DO UPDATE SET pattern_enc = excluded.pattern_enc, updated_at = excluded.updated_at")
        .run(auth.memberId, auth.groupId, encrypt(this.dataKey, JSON.stringify(p), `coupletime|${auth.memberId}`), this.now());
    }
    this.hub.publish(auth.groupId, "coupletime");
    return this.view(auth);
  }

  /** Export (F-44): only the own pattern. */
  exportMine(auth: Auth): CouplePattern | null {
    return this.read(auth.memberId);
  }
}
