// Couple configuration (F-81 to F-84, A-13, A-23).
// - Own data: only the person themselves can set or change it (F-82). Encrypted (MT_DATA_KEY).
// - Shared data: a proposal counts only when both members agreed. Both agreements are logged
//   before the value applies. Anyone may remove a shared value alone (withdrawal, N-01).
// - Consent per step (N-01): without it nothing of that step is stored; revoking deletes it.
// - Logs (consent_log, config_log) carry no content, only field, action and time.
import type { Config } from "./config.js";
import type { Auth, Fail } from "./couples.js";
import { decrypt, encrypt } from "./crypto.js";
import type { DB } from "./db.js";
import type { EventHub } from "./events.js";
import {
  applyProfilePatch,
  CONSENT_STEPS,
  lockName,
  OWN_FIELD_STEP,
  publicProfile,
  SHARED_FIELD_STEP,
  SHARED_FIELDS,
  stripStep,
  validateProfilePatch,
  validateShared,
  type ConfigView,
  type ConsentStep,
  type OwnProfile,
  type Proposal,
  type SharedField,
  type SharedValues,
} from "./shared/config.js";

export type { ConfigView } from "./shared/config.js";

const NAME_MAX = 40;

interface MemberRow {
  id: string;
  slot: number;
  name_enc: Buffer;
  profile_enc: Buffer | null;
  config_done_at: number | null;
}

export class CoupleConfig {
  constructor(
    private db: DB,
    private cfg: Pick<Config, "dataKey">,
    private hub: EventHub,
    private now: () => number,
  ) {}

  // ---------- reading ----------

  private members(groupId: string): MemberRow[] {
    return this.db.prepare("SELECT id, slot, name_enc, profile_enc, config_done_at FROM member WHERE grp_id = ? ORDER BY slot").all(groupId) as MemberRow[];
  }
  private name(m: MemberRow): string {
    return decrypt(this.cfg.dataKey, m.name_enc, `name:${m.id}`);
  }
  private profile(m: MemberRow): OwnProfile {
    return m.profile_enc ? (JSON.parse(decrypt(this.cfg.dataKey, m.profile_enc, `profile:${m.id}`)) as OwnProfile) : {};
  }
  private consents(memberId: string): Record<ConsentStep, boolean> {
    const rows = this.db
      .prepare("SELECT step, granted FROM consent_log WHERE member_id = ? ORDER BY id")
      .all(memberId) as { step: string; granted: number }[];
    const out = Object.fromEntries(CONSENT_STEPS.map((s) => [s, false])) as Record<ConsentStep, boolean>;
    for (const r of rows) if ((CONSENT_STEPS as readonly string[]).includes(r.step)) out[r.step as ConsentStep] = r.granted === 1;
    return out;
  }
  private sharedValues(groupId: string): Partial<SharedValues> {
    const rows = this.db.prepare("SELECT field, value_enc FROM shared_value WHERE grp_id = ?").all(groupId) as { field: SharedField; value_enc: Buffer }[];
    const out: Partial<Record<SharedField, unknown>> = {};
    for (const r of rows) out[r.field] = JSON.parse(decrypt(this.cfg.dataKey, r.value_enc, `shared:${groupId}:${r.field}`));
    return out as Partial<SharedValues>;
  }
  private status(groupId: string): string {
    return (this.db.prepare("SELECT status FROM grp WHERE id = ?").get(groupId) as { status: string }).status;
  }

  /** Days worth a reminder for this person (M27, F-104): the other members' birthdays and the
   *  agreed anniversary, never the own birthday. Dates only. */
  importantDates(groupId: string, memberId: string): string[] {
    const out: string[] = [];
    for (const m of this.members(groupId)) {
      const b = m.id === memberId ? undefined : this.profile(m).birthday;
      if (b) out.push(b);
    }
    const since = this.sharedValues(groupId).rituals?.since;
    if (since) out.push(since);
    return out;
  }

  /** Seasonal packs both agreed on (M18d); [] if none. */
  /** Weekday the weekly check-in opens (F-102): agreed by both, else Sunday. */
  checkinDay(groupId: string): number {
    return this.sharedValues(groupId).checkin?.day ?? 0;
  }

  seasons(groupId: string): string[] {
    return this.sharedValues(groupId).seasons?.list ?? [];
  }

  /** Topic packs both agreed on (F-20); [] if none. */
  packs(groupId: string): string[] {
    return this.sharedValues(groupId).packs?.list ?? [];
  }

  /** Union of all members' excluded topics. Used for question selection; never shown per person. */
  excludedTopics(groupId: string): string[] {
    const all = new Set<string>();
    for (const m of this.members(groupId)) for (const t of this.profile(m).excludedTopics ?? []) all.add(t);
    return [...all];
  }

  view(auth: Auth): ConfigView {
    const ms = this.members(auth.groupId);
    const mine = ms.find((m) => m.id === auth.memberId)!;
    const other = ms.find((m) => m.id !== auth.memberId);
    const proposals: Partial<Record<SharedField, Proposal>> = {};
    const rows = this.db.prepare("SELECT field, value_enc, proposed_by FROM proposal WHERE grp_id = ?").all(auth.groupId) as {
      field: SharedField;
      value_enc: Buffer;
      proposed_by: string;
    }[];
    for (const r of rows) {
      const acks = (this.db.prepare("SELECT member_id FROM proposal_ack WHERE grp_id = ? AND field = ?").all(auth.groupId, r.field) as { member_id: string }[]).map(
        (a) => a.member_id,
      );
      proposals[r.field] = {
        value: JSON.parse(decrypt(this.cfg.dataKey, r.value_enc, `proposal:${auth.groupId}:${r.field}`)),
        byMe: r.proposed_by === auth.memberId,
        ackedByMe: acks.includes(auth.memberId),
        ackedByPartner: acks.some((a) => a !== auth.memberId),
      };
    }
    const versions = (
      this.db.prepare("SELECT version, snapshot_enc, created_at FROM config_version WHERE grp_id = ? ORDER BY version DESC").all(auth.groupId) as {
        version: number;
        snapshot_enc: Buffer;
        created_at: number;
      }[]
    ).map((v) => {
      const snap = JSON.parse(decrypt(this.cfg.dataKey, v.snapshot_enc, `version:${auth.groupId}:${v.version}`)) as { names: string[]; shared: Partial<SharedValues> };
      return { version: v.version, createdAt: v.created_at, names: snap.names, shared: snap.shared };
    });
    return {
      me: { name: this.name(mine), profile: this.profile(mine), consents: this.consents(mine.id), done: mine.config_done_at !== null },
      partner: other ? { name: this.name(other), profile: publicProfile(this.profile(other)), done: other.config_done_at !== null } : null,
      shared: this.sharedValues(auth.groupId),
      proposals,
      versions,
    };
  }

  // ---------- writing ----------

  private log(groupId: string, memberId: string | null, field: string, action: string): void {
    this.db.prepare("INSERT INTO config_log (grp_id, member_id, field, action, at) VALUES (?, ?, ?, ?, ?)").run(groupId, memberId, field, action, this.now());
  }

  /** F-84: a new version whenever what the lock shows (names, shared values) changed. */
  private version(groupId: string): void {
    const ms = this.members(groupId);
    const snap = JSON.stringify({ names: ms.map((m) => lockName(this.name(m), this.profile(m))), shared: this.sharedValues(groupId) });
    const last = this.db.prepare("SELECT version, snapshot_enc FROM config_version WHERE grp_id = ? ORDER BY version DESC LIMIT 1").get(groupId) as
      | { version: number; snapshot_enc: Buffer }
      | undefined;
    if (last && decrypt(this.cfg.dataKey, last.snapshot_enc, `version:${groupId}:${last.version}`) === snap) return;
    const v = (last?.version ?? 0) + 1;
    this.db
      .prepare("INSERT INTO config_version (grp_id, version, snapshot_enc, created_at) VALUES (?, ?, ?, ?)")
      .run(groupId, v, encrypt(this.cfg.dataKey, snap, `version:${groupId}:${v}`), this.now());
  }

  private done(auth: Auth): ConfigView {
    this.hub.publish(auth.groupId, "config");
    return this.view(auth);
  }

  /** Own name (step 1, required): only the person themselves (A-23). */
  setName(auth: Auth, name: unknown): Fail | ConfigView {
    if (typeof name !== "string") return { error: "invalid_name" };
    const n = name.normalize("NFC").replace(/\s+/g, " ").trim();
    if (n.length < 1 || n.length > NAME_MAX) return { error: "invalid_name" };
    this.db.transaction(() => {
      this.db.prepare("UPDATE member SET name_enc = ? WHERE id = ?").run(encrypt(this.cfg.dataKey, n, `name:${auth.memberId}`), auth.memberId);
      this.log(auth.groupId, auth.memberId, "name", "set");
      this.version(auth.groupId);
    })();
    return this.done(auth);
  }

  /** Own profile: the token decides whose profile changes; there is no way to name another member. */
  setProfile(auth: Auth, patch: unknown): Fail | ConfigView {
    const valid = validateProfilePatch(patch);
    if (!valid) return { error: "invalid" };
    const consents = this.consents(auth.memberId);
    for (const [k, v] of Object.entries(valid)) {
      const step = OWN_FIELD_STEP[k as keyof OwnProfile];
      if (v !== null && step && !consents[step]) return { error: "consent_required" };
    }
    this.db.transaction(() => {
      const m = this.members(auth.groupId).find((x) => x.id === auth.memberId)!;
      const next = applyProfilePatch(this.profile(m), valid);
      this.writeProfile(auth.memberId, next);
      this.log(auth.groupId, auth.memberId, "profile", "set");
      this.version(auth.groupId);
    })();
    return this.done(auth);
  }

  private writeProfile(memberId: string, p: OwnProfile): void {
    const empty = Object.keys(p).length === 0;
    this.db
      .prepare("UPDATE member SET profile_enc = ? WHERE id = ?")
      .run(empty ? null : encrypt(this.cfg.dataKey, JSON.stringify(p), `profile:${memberId}`), memberId);
  }

  /** N-01: consent per step, logged with time. Revoking deletes all data of the step, own and shared. */
  setConsent(auth: Auth, step: unknown, granted: unknown): Fail | ConfigView {
    if (!(CONSENT_STEPS as readonly unknown[]).includes(step) || typeof granted !== "boolean") return { error: "invalid" };
    const s = step as ConsentStep;
    this.db.transaction(() => {
      this.db.prepare("INSERT INTO consent_log (member_id, step, granted, at) VALUES (?, ?, ?, ?)").run(auth.memberId, s, granted ? 1 : 0, this.now());
      if (!granted) {
        const m = this.members(auth.groupId).find((x) => x.id === auth.memberId)!;
        this.writeProfile(auth.memberId, stripStep(this.profile(m), s));
        for (const f of SHARED_FIELDS.filter((x) => SHARED_FIELD_STEP[x] === s)) {
          const removed = this.db.prepare("DELETE FROM shared_value WHERE grp_id = ? AND field = ?").run(auth.groupId, f).changes;
          this.db.prepare("DELETE FROM proposal WHERE grp_id = ? AND field = ?").run(auth.groupId, f);
          if (removed) this.log(auth.groupId, auth.memberId, f, "removed_by_revoke");
        }
        this.version(auth.groupId);
      }
    })();
    return this.done(auth);
  }

  private needsConsent(auth: Auth, field: SharedField): boolean {
    const step = SHARED_FIELD_STEP[field];
    return step !== null && !this.consents(auth.memberId)[step];
  }

  /** Proposes a shared value. The proposer agrees by proposing; a new proposal resets all agreements. */
  propose(auth: Auth, field: unknown, value: unknown): Fail | ConfigView {
    const valid = validateShared(field, value);
    if (!valid) return { error: "invalid" };
    if (this.status(auth.groupId) !== "paired") return { error: "locked" };
    if (this.needsConsent(auth, valid.field)) return { error: "consent_required" };
    const json = JSON.stringify(valid.value);
    this.db.transaction(() => {
      this.db.prepare("DELETE FROM proposal WHERE grp_id = ? AND field = ?").run(auth.groupId, valid.field);
      const current = this.sharedValues(auth.groupId)[valid.field];
      if (current && JSON.stringify(current) === json) return; // nothing to agree on
      this.db
        .prepare("INSERT INTO proposal (grp_id, field, value_enc, proposed_by, proposed_at) VALUES (?, ?, ?, ?, ?)")
        .run(auth.groupId, valid.field, encrypt(this.cfg.dataKey, json, `proposal:${auth.groupId}:${valid.field}`), auth.memberId, this.now());
      this.db.prepare("INSERT INTO proposal_ack (grp_id, field, member_id, acked_at) VALUES (?, ?, ?, ?)").run(auth.groupId, valid.field, auth.memberId, this.now());
      this.log(auth.groupId, auth.memberId, valid.field, "propose");
      this.log(auth.groupId, auth.memberId, valid.field, "agree");
    })();
    return this.done(auth);
  }

  /** Agrees to the open proposal. Applies only when every member agreed (A-13). */
  accept(auth: Auth, field: unknown): Fail | ConfigView {
    if (typeof field !== "string" || !(SHARED_FIELDS as string[]).includes(field)) return { error: "invalid" };
    const f = field as SharedField;
    if (this.needsConsent(auth, f)) return { error: "consent_required" };
    const result = this.db.transaction((): Fail | null => {
      const p = this.db.prepare("SELECT value_enc FROM proposal WHERE grp_id = ? AND field = ?").get(auth.groupId, f) as { value_enc: Buffer } | undefined;
      if (!p) return { error: "not_found" };
      this.db
        .prepare("INSERT OR IGNORE INTO proposal_ack (grp_id, field, member_id, acked_at) VALUES (?, ?, ?, ?)")
        .run(auth.groupId, f, auth.memberId, this.now());
      this.log(auth.groupId, auth.memberId, f, "agree");
      const acks = (this.db.prepare("SELECT COUNT(*) AS n FROM proposal_ack WHERE grp_id = ? AND field = ?").get(auth.groupId, f) as { n: number }).n;
      const memberCount = this.members(auth.groupId).length;
      if (memberCount >= 2 && acks >= memberCount) {
        // Both agreements are logged above; only now the value applies.
        const value = decrypt(this.cfg.dataKey, p.value_enc, `proposal:${auth.groupId}:${f}`);
        this.db
          .prepare(
            `INSERT INTO shared_value (grp_id, field, value_enc, updated_at) VALUES (?, ?, ?, ?)
             ON CONFLICT (grp_id, field) DO UPDATE SET value_enc = excluded.value_enc, updated_at = excluded.updated_at`,
          )
          .run(auth.groupId, f, encrypt(this.cfg.dataKey, value, `shared:${auth.groupId}:${f}`), this.now());
        this.db.prepare("DELETE FROM proposal WHERE grp_id = ? AND field = ?").run(auth.groupId, f);
        this.log(auth.groupId, null, f, "applied");
        this.version(auth.groupId);
      }
      return null;
    })();
    if (result) return result;
    return this.done(auth);
  }

  /** Declines or withdraws an open proposal. */
  reject(auth: Auth, field: unknown): Fail | ConfigView {
    if (typeof field !== "string" || !(SHARED_FIELDS as string[]).includes(field)) return { error: "invalid" };
    const n = this.db.prepare("DELETE FROM proposal WHERE grp_id = ? AND field = ?").run(auth.groupId, field).changes;
    if (!n) return { error: "not_found" };
    this.log(auth.groupId, auth.memberId, field, "decline");
    return this.done(auth);
  }

  /** Removes a shared value. Allowed alone: nobody has to keep a shared statement against their will. */
  removeShared(auth: Auth, field: unknown): Fail | ConfigView {
    if (typeof field !== "string" || !(SHARED_FIELDS as string[]).includes(field)) return { error: "invalid" };
    this.db.transaction(() => {
      const n = this.db.prepare("DELETE FROM shared_value WHERE grp_id = ? AND field = ?").run(auth.groupId, field).changes;
      this.db.prepare("DELETE FROM proposal WHERE grp_id = ? AND field = ?").run(auth.groupId, field);
      if (n) {
        this.log(auth.groupId, auth.memberId, field, "remove");
        this.version(auth.groupId);
      }
    })();
    return this.done(auth);
  }

  /** F-81: the dialog is finished (also with skipped steps). F-83 plays when both finished. */
  finish(auth: Auth): ConfigView {
    this.db.prepare("UPDATE member SET config_done_at = COALESCE(config_done_at, ?) WHERE id = ?").run(this.now(), auth.memberId);
    this.db.transaction(() => this.version(auth.groupId))();
    return this.done(auth);
  }
}
