// Preferences (F-92, M16). Stored only with the person's own consent (N-01), encrypted (N-04).
// The other person gets nothing but the items both like: never single answers, never a "no".
// Withdrawing the consent deletes the answers. Nothing here logs.
import type { Auth } from "./couples.js";
import { decrypt, encrypt } from "./crypto.js";
import type { DB } from "./db.js";
import type { EventHub } from "./events.js";
import { bothLike, validAnswers, type PrefAnswers, type PreferencesView } from "./shared/preferences.js";

export type PrefFail = { error: "invalid" | "locked" };

interface Row {
  member_id: string;
  answers_enc: Buffer;
}

export class PreferencesService {
  constructor(
    private db: DB,
    private dataKey: Buffer,
    private hub: EventHub,
    private now: () => number,
  ) {}

  private aad(memberId: string): string {
    return `preferences:${memberId}`;
  }

  private row(memberId: string): Row | undefined {
    return this.db.prepare("SELECT member_id, answers_enc FROM preference WHERE member_id = ?").get(memberId) as Row | undefined;
  }

  private answers(r: Row | undefined): PrefAnswers | null {
    return r ? (JSON.parse(decrypt(this.dataKey, r.answers_enc, this.aad(r.member_id))) as PrefAnswers) : null;
  }

  private partnerId(auth: Auth): string | null {
    const r = this.db.prepare("SELECT id FROM member WHERE grp_id = ? AND id != ?").get(auth.groupId, auth.memberId) as { id: string } | undefined;
    return r?.id ?? null;
  }

  view(auth: Auth): PreferencesView {
    const mine = this.answers(this.row(auth.memberId));
    const other = this.partnerId(auth);
    const theirs = other ? this.answers(this.row(other)) : null;
    return {
      consent: mine !== null,
      mine: mine ?? {},
      partnerIn: theirs !== null,
      together: mine && theirs ? bothLike(mine, theirs) : [],
    };
  }

  /** Consent first (an empty set of answers), then any own answers; null clears one answer. */
  update(auth: Auth, body: Record<string, unknown>): PrefFail | PreferencesView {
    const { consent, answers } = body;
    if (Object.keys(body).some((k) => k !== "consent" && k !== "answers")) return { error: "invalid" };
    if (consent !== undefined && consent !== true) return { error: "invalid" };
    if (answers !== undefined && !validAnswers(answers)) return { error: "invalid" };
    const current = this.answers(this.row(auth.memberId));
    if (current === null && consent !== true) return { error: "locked" };
    const next: PrefAnswers = { ...(current ?? {}) };
    for (const [k, a] of Object.entries((answers ?? {}) as Record<string, PrefAnswers[string] | null>)) {
      if (a === null) delete next[k];
      else next[k] = a;
    }
    this.db
      .prepare(
        `INSERT INTO preference (member_id, grp_id, answers_enc, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (member_id) DO UPDATE SET answers_enc = excluded.answers_enc, updated_at = excluded.updated_at`,
      )
      .run(auth.memberId, auth.groupId, encrypt(this.dataKey, JSON.stringify(next), this.aad(auth.memberId)), this.now());
    this.hub.publish(auth.groupId, "preferences");
    return this.view(auth);
  }

  /** Withdrawing the consent deletes the own answers (N-01). */
  withdraw(auth: Auth): PreferencesView {
    const gone = this.db.prepare("DELETE FROM preference WHERE member_id = ?").run(auth.memberId).changes > 0;
    if (gone) this.hub.publish(auth.groupId, "preferences");
    return this.view(auth);
  }

  /** Own answers for the export (F-44). */
  exportMine(auth: Auth): PrefAnswers | null {
    return this.answers(this.row(auth.memberId));
  }
}
