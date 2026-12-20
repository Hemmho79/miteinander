// Own questions (M24, F-16): one person asks the other a question of their own; both answer it.
// The other person's answer is in no answer of the server before both have answered (A-02).
// Texts and answers are encrypted at rest and never logged. Either person can delete a question
// for both at any time ("lieber nicht"); unpairing deletes them with the couple (F-42).
import { randomBytes } from "node:crypto";
import type { Database as DB } from "better-sqlite3";
import type { Auth } from "./couples.js";
import { decrypt, encrypt } from "./crypto.js";
import type { EventHub } from "./events.js";

export const QUESTION_MAX = 280;
export const ANSWER_MAX = 2000;
/** Open questions (not answered by both) one person may have asked at a time. */
export const OPEN_MAX = 3;

export interface OwnQuestionView {
  id: string;
  text: string;
  byMe: boolean;
  createdAt: number;
  mine: string | null;
  partnerDone: boolean;
  /** Only when both have answered (A-02). */
  partner: string | null;
}

type Fail = { error: "invalid" | "not_paired" | "not_found" | "locked" | "too_many" };

function clean(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.normalize("NFC").replace(/\r\n?/g, "\n").trim();
  return s.length >= 1 && s.length <= max ? s : null;
}

export class OwnQuestionService {
  constructor(
    private db: DB,
    private dataKey: Buffer,
    private hub: EventHub,
    private now: () => number = Date.now,
  ) {}

  private partnerOf(auth: Auth): string | null {
    const r = this.db.prepare("SELECT id FROM member WHERE grp_id = ? AND id != ?").get(auth.groupId, auth.memberId) as { id: string } | undefined;
    return r?.id ?? null;
  }

  private answer(qid: string, memberId: string): string | null {
    const r = this.db.prepare("SELECT value_enc FROM own_answer WHERE question_id = ? AND member_id = ?").get(qid, memberId) as { value_enc: Buffer } | undefined;
    return r ? decrypt(this.dataKey, r.value_enc, `own-a|${qid}|${memberId}`) : null;
  }

  list(auth: Auth): { questions: OwnQuestionView[] } {
    const partner = this.partnerOf(auth);
    const rows = this.db.prepare("SELECT id, author_id, text_enc, created_at FROM own_question WHERE grp_id = ? ORDER BY created_at DESC").all(auth.groupId) as {
      id: string;
      author_id: string;
      text_enc: Buffer;
      created_at: number;
    }[];
    return {
      questions: rows.map((r) => {
        const mine = this.answer(r.id, auth.memberId);
        const theirs = partner ? this.answer(r.id, partner) : null;
        return {
          id: r.id,
          text: decrypt(this.dataKey, r.text_enc, `own-q|${auth.groupId}|${r.id}`),
          byMe: r.author_id === auth.memberId,
          createdAt: r.created_at,
          mine,
          partnerDone: theirs !== null,
          partner: mine !== null && theirs !== null ? theirs : null,
        };
      }),
    };
  }

  /** Data export (F-44): the questions and only the own answers. */
  exportMine(auth: Auth): { question: string; askedByMe: boolean; myAnswer: string | null; askedAt: string }[] {
    return this.list(auth).questions.map((q) => ({ question: q.text, askedByMe: q.byMe, myAnswer: q.mine, askedAt: new Date(q.createdAt).toISOString() }));
  }

  ask(auth: Auth, text: unknown): { questions: OwnQuestionView[] } | Fail {
    const t = clean(text, QUESTION_MAX);
    if (!t) return { error: "invalid" };
    if (!this.partnerOf(auth)) return { error: "not_paired" };
    const open = this.db
      .prepare("SELECT COUNT(*) AS n FROM own_question q WHERE q.author_id = ? AND (SELECT COUNT(*) FROM own_answer a WHERE a.question_id = q.id) < 2")
      .get(auth.memberId) as { n: number };
    if (open.n >= OPEN_MAX) return { error: "too_many" };
    const id = randomBytes(12).toString("base64url");
    this.db
      .prepare("INSERT INTO own_question (id, grp_id, author_id, text_enc, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, auth.groupId, auth.memberId, encrypt(this.dataKey, t, `own-q|${auth.groupId}|${id}`), this.now());
    this.hub.publish(auth.groupId, "own");
    return this.list(auth);
  }

  /** An answer is final once given, like the daily question. */
  reply(auth: Auth, id: unknown, value: unknown): { questions: OwnQuestionView[] } | Fail {
    if (typeof id !== "string") return { error: "invalid" };
    const v = clean(value, ANSWER_MAX);
    if (!v) return { error: "invalid" };
    if (!this.db.prepare("SELECT 1 FROM own_question WHERE id = ? AND grp_id = ?").get(id, auth.groupId)) return { error: "not_found" };
    if (this.answer(id, auth.memberId) !== null) return { error: "locked" };
    this.db
      .prepare("INSERT INTO own_answer (question_id, member_id, value_enc, answered_at) VALUES (?, ?, ?, ?)")
      .run(id, auth.memberId, encrypt(this.dataKey, v, `own-a|${id}|${auth.memberId}`), this.now());
    this.hub.publish(auth.groupId, "own");
    return this.list(auth);
  }

  /** Either person deletes a question for both, at any time; nothing stays. */
  remove(auth: Auth, id: unknown): { questions: OwnQuestionView[] } | Fail {
    if (typeof id !== "string") return { error: "invalid" };
    const r = this.db.prepare("DELETE FROM own_question WHERE id = ? AND grp_id = ?").run(id, auth.groupId);
    if (!r.changes) return { error: "not_found" };
    this.hub.publish(auth.groupId, "own");
    return this.list(auth);
  }
}
