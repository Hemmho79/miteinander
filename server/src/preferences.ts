// Preferences (F-92, M16). Stored only with the person's own consent (N-01), encrypted (N-04).
// The other person gets nothing but the items both like: never single answers, never a "no".
// Withdrawing the consent deletes the answers. Nothing here logs.
import type { Auth } from "./couples.js";
import { decrypt, encrypt } from "./crypto.js";
import type { DB } from "./db.js";
import type { EventHub } from "./events.js";
import { bothLike, travelTogether, validAnswers, validTravel, type PrefAnswers, type PreferencesView, type Travel } from "./shared/preferences.js";

export type PrefFail = { error: "invalid" | "locked" };

interface Row {
  member_id: string;
  answers_enc: Buffer;
  travel_enc: Buffer | null;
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
    return this.db.prepare("SELECT member_id, answers_enc, travel_enc FROM preference WHERE member_id = ?").get(memberId) as Row | undefined;
  }

  private answers(r: Row | undefined): PrefAnswers | null {
    return r ? (JSON.parse(decrypt(this.dataKey, r.answers_enc, this.aad(r.member_id))) as PrefAnswers) : null;
  }

  private travel(r: Row | undefined): Travel | null {
    return r?.travel_enc ? (JSON.parse(decrypt(this.dataKey, r.travel_enc, `travel:${r.member_id}`)) as Travel) : null;
  }

  private partnerId(auth: Auth): string | null {
    const r = this.db.prepare("SELECT id FROM member WHERE grp_id = ? AND id != ?").get(auth.groupId, auth.memberId) as { id: string } | undefined;
    return r?.id ?? null;
  }

  view(auth: Auth): PreferencesView {
    const own = this.row(auth.memberId);
    const other = this.partnerId(auth);
    const theirRow = other ? this.row(other) : undefined;
    const mine = this.answers(own);
    const theirs = this.answers(theirRow);
    return {
      consent: mine !== null,
      mine: mine ?? {},
      partnerIn: theirs !== null,
      together: mine && theirs ? bothLike(mine, theirs) : [],
      travel: this.travel(own),
      travelTogether: travelTogether(this.travel(own), this.travel(theirRow)),
    };
  }

  /** Server side only (F-93): every "no" of the couple, merged, never sent as such. */
  coupleAnswers(groupId: string): PrefAnswers[] {
    const rows = this.db.prepare("SELECT member_id, answers_enc, travel_enc FROM preference WHERE grp_id = ?").all(groupId) as Row[];
    return rows.map((r) => this.answers(r)!);
  }

  /** Consent first (an empty set of answers), then any own answers; null clears one answer. */
  update(auth: Auth, body: Record<string, unknown>): PrefFail | PreferencesView {
    const { consent, answers, travel } = body;
    if (Object.keys(body).some((k) => k !== "consent" && k !== "answers" && k !== "travel")) return { error: "invalid" };
    if (consent !== undefined && consent !== true) return { error: "invalid" };
    if (answers !== undefined && !validAnswers(answers)) return { error: "invalid" };
    if (travel !== undefined && travel !== null && !validTravel(travel)) return { error: "invalid" };
    const row = this.row(auth.memberId);
    const current = this.answers(row);
    if (current === null && consent !== true) return { error: "locked" };
    const next: PrefAnswers = { ...(current ?? {}) };
    // travel: undefined keeps it, null clears it.
    const nextTravel =
      travel === undefined ? (row?.travel_enc ?? null) : travel === null ? null : encrypt(this.dataKey, JSON.stringify(travel), `travel:${auth.memberId}`);
    for (const [k, a] of Object.entries((answers ?? {}) as Record<string, PrefAnswers[string] | null>)) {
      if (a === null) delete next[k];
      else next[k] = a;
    }
    this.db
      .prepare(
        `INSERT INTO preference (member_id, grp_id, answers_enc, travel_enc, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (member_id) DO UPDATE SET answers_enc = excluded.answers_enc, travel_enc = excluded.travel_enc, updated_at = excluded.updated_at`,
      )
      .run(auth.memberId, auth.groupId, encrypt(this.dataKey, JSON.stringify(next), this.aad(auth.memberId)), nextTravel, this.now());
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

  /** Own travel modes for the export (F-44). */
  exportTravel(auth: Auth): Travel | null {
    return this.travel(this.row(auth.memberId));
  }
}
