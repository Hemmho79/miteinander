// The remote quiz (F-100, M18e): a paired couple plays the same round, each person on their own
// device. The other person's choices are not in any answer of the server before both are done
// (A-02); then both see the result once, and the round is deleted: no history, no score. One open
// round per couple; either person can end it; unpairing deletes it with the couple (F-42).
// "who" options are the two names in a fixed order: the person who started, then the other.
// Privacy: choices are encrypted at rest and never logged.
import { randomInt } from "node:crypto";
import type { Database as DB } from "better-sqlite3";
import type { Auth } from "./couples.js";
import { decrypt, encrypt } from "./crypto.js";
import type { EventHub } from "./events.js";
import type { ContentMode } from "./shared/logic.js";
import { kindOf, pickRoundOf, type QuizQuestion } from "./shared/quiz.js";

/** A round nobody finished is gone after a week; a result nobody looked at after a day. */
export const OPEN_DAYS = 7;
export const RESULT_HOURS = 24;

export interface RemoteQuizView {
  round: {
    questionIds: string[];
    startedByMe: boolean;
    startedAt: number;
    /** My choices once I am done; null before. */
    mine: number[] | null;
    partnerDone: boolean;
    /** Only when both are done (A-02). */
    partner: number[] | null;
  } | null;
}

type Fail = { error: "invalid" | "exists" | "not_paired" | "not_found" | "locked" };

const random = () => randomInt(0, 2 ** 32) / 2 ** 32;

export class RemoteQuizService {
  private byId: Map<string, QuizQuestion>;

  constructor(
    private db: DB,
    private dataKey: Buffer,
    private hub: EventHub,
    private catalogue: readonly QuizQuestion[],
    private content: ContentMode,
    private now: () => number = Date.now,
  ) {
    this.byId = new Map(catalogue.map((q) => [q.id, q]));
  }

  private partnerOf(auth: Auth): string | null {
    const r = this.db.prepare("SELECT id FROM member WHERE grp_id = ? AND id != ?").get(auth.groupId, auth.memberId) as { id: string } | undefined;
    return r?.id ?? null;
  }

  /** Old rounds go: unfinished after OPEN_DAYS, revealed after RESULT_HOURS. */
  private sweep(groupId: string): void {
    const t = this.now();
    const r = this.db.prepare("SELECT started_at FROM quiz_round WHERE grp_id = ?").get(groupId) as { started_at: number } | undefined;
    if (!r) return;
    const done = this.db.prepare("SELECT MAX(done_at) AS last, COUNT(*) AS n FROM quiz_answer WHERE grp_id = ?").get(groupId) as { last: number | null; n: number };
    if ((done.n >= 2 && done.last! < t - RESULT_HOURS * 3_600_000) || r.started_at < t - OPEN_DAYS * 86_400_000) this.delete(groupId);
  }

  private delete(groupId: string): void {
    this.db.prepare("DELETE FROM quiz_round WHERE grp_id = ?").run(groupId);
  }

  private answersOf(groupId: string, memberId: string): { answers: number[] } | null {
    const r = this.db.prepare("SELECT answers FROM quiz_answer WHERE grp_id = ? AND member_id = ?").get(groupId, memberId) as { answers: Buffer } | undefined;
    return r ? { answers: JSON.parse(decrypt(this.dataKey, r.answers, `quiz|${groupId}|${memberId}`)) as number[] } : null;
  }

  /** The current round. Once both are done the result is in it, until both have seen it. */
  view(auth: Auth): RemoteQuizView {
    this.sweep(auth.groupId);
    const r = this.db.prepare("SELECT started_by, started_at, question_ids FROM quiz_round WHERE grp_id = ?").get(auth.groupId) as
      | { started_by: string; started_at: number; question_ids: string }
      | undefined;
    if (!r) return { round: null };
    const partner = this.partnerOf(auth);
    const mine = this.answersOf(auth.groupId, auth.memberId);
    const theirs = partner ? this.answersOf(auth.groupId, partner) : null;
    const both = Boolean(mine && theirs);
    const view: RemoteQuizView = {
      round: {
        questionIds: JSON.parse(r.question_ids) as string[],
        startedByMe: r.started_by === auth.memberId,
        startedAt: r.started_at,
        mine: mine?.answers ?? null,
        partnerDone: Boolean(theirs),
        partner: both ? theirs!.answers : null,
      },
    };
    return view;
  }

  /**
   * The device has shown the result. Fetching alone does not count, so a refresh in the background
   * never takes the result away. Once both have seen it, the round is deleted.
   */
  seen(auth: Auth): { ok: true } {
    const partner = this.partnerOf(auth);
    const both = this.db.prepare("SELECT COUNT(*) AS n FROM quiz_answer WHERE grp_id = ?").get(auth.groupId) as { n: number };
    if (!partner || both.n < 2) return { ok: true };
    this.db.prepare("UPDATE quiz_answer SET seen_at = ? WHERE grp_id = ? AND member_id = ? AND seen_at IS NULL").run(this.now(), auth.groupId, auth.memberId);
    const unseen = this.db.prepare("SELECT COUNT(*) AS n FROM quiz_answer WHERE grp_id = ? AND seen_at IS NULL").get(auth.groupId) as { n: number };
    if (unseen.n === 0) {
      this.delete(auth.groupId);
      this.hub.publish(auth.groupId, "quiz");
    }
    return { ok: true };
  }

  /** kind "who" is a "Wer von uns?" round (F-15); anything else, or nothing, the mixed round. */
  start(auth: Auth, kind?: unknown): RemoteQuizView | Fail {
    if (kind !== undefined && kind !== "mixed" && kind !== "who") return { error: "invalid" };
    this.sweep(auth.groupId);
    if (!this.partnerOf(auth)) return { error: "not_paired" };
    if (this.db.prepare("SELECT 1 FROM quiz_round WHERE grp_id = ?").get(auth.groupId)) return { error: "exists" };
    const ids = pickRoundOf(kind === "who" ? "who" : "mixed", this.content, this.catalogue, random).map((q) => q.id);
    this.db.prepare("INSERT INTO quiz_round (grp_id, started_by, started_at, question_ids) VALUES (?, ?, ?, ?)").run(auth.groupId, auth.memberId, this.now(), JSON.stringify(ids));
    this.hub.publish(auth.groupId, "quiz");
    return this.view(auth);
  }

  /** All choices at once, at the end of the round; they cannot be changed afterwards. */
  answer(auth: Auth, value: unknown): RemoteQuizView | Fail {
    this.sweep(auth.groupId);
    const r = this.db.prepare("SELECT question_ids FROM quiz_round WHERE grp_id = ?").get(auth.groupId) as { question_ids: string } | undefined;
    if (!r) return { error: "not_found" };
    const ids = JSON.parse(r.question_ids) as string[];
    if (!Array.isArray(value) || value.length !== ids.length) return { error: "invalid" };
    const ok = ids.every((id, i) => {
      const q = this.byId.get(id);
      const n = q ? (kindOf(q) === "who" ? 2 : (q.de.options ?? []).length) : 0;
      const v = value[i] as unknown;
      return Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;
    });
    if (!ok) return { error: "invalid" };
    if (this.answersOf(auth.groupId, auth.memberId)) return { error: "locked" };
    this.db
      .prepare("INSERT INTO quiz_answer (grp_id, member_id, answers, done_at) VALUES (?, ?, ?, ?)")
      .run(auth.groupId, auth.memberId, encrypt(this.dataKey, JSON.stringify(value), `quiz|${auth.groupId}|${auth.memberId}`), this.now());
    this.hub.publish(auth.groupId, "quiz");
    return this.view(auth);
  }

  /** Either person can end the round at any time; it is deleted at once. */
  cancel(auth: Auth): { ok: true } {
    if (this.db.prepare("DELETE FROM quiz_round WHERE grp_id = ?").run(auth.groupId).changes) this.hub.publish(auth.groupId, "quiz");
    return { ok: true };
  }
}
