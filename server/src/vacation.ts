// Shared vacation planning (F-88.8, A-25). Each person marks wishes privately; both are revealed
// at the same moment, like the daily question (A-02 rule). The matches become a proposal that
// applies only when both confirmed it (F-82). The leave quota is the person's own and never
// leaves the server to the other person.
// Privacy: nothing here logs. Settings, quota and wishes are stored encrypted (N-04).
import type { Auth } from "./couples.js";
import { decrypt, encrypt, newId } from "./crypto.js";
import type { DB } from "./db.js";
import type { EventHub } from "./events.js";
import {
  MAX_PLAN_MONTHS,
  monthsBetween,
  validDays,
  validMonth,
  validQuota,
  validSettings,
  type Quota,
  type VacationPlanView,
  type WorkSettingsData,
} from "./shared/vacation.js";

export type VacationFail = { error: "invalid" | "not_found" | "locked" };

const MAX_PLANS = 20;

interface PlanRow {
  id: string;
  grp_id: string;
  from_month: string;
  to_month: string;
  created_by: string;
  revealed_at: number | null;
  proposal_enc: Buffer | null;
  proposal_version: number;
  confirmed_enc: Buffer | null;
  round: number;
  base_enc: Buffer | null;
  created_at: number;
}

interface MemberRow {
  plan_id: string;
  member_id: string;
  settings_enc: Buffer | null;
  quota_enc: Buffer | null;
  wishes_enc: Buffer | null;
  done_at: number | null;
  ack_version: number | null;
}

export class VacationService {
  constructor(
    private db: DB,
    private dataKey: Buffer,
    private hub: EventHub,
    private now: () => number,
  ) {}

  private seal(value: unknown, aad: string): Buffer {
    return encrypt(this.dataKey, JSON.stringify(value), aad);
  }

  private open<T>(blob: Buffer | null, aad: string): T | null {
    return blob ? (JSON.parse(decrypt(this.dataKey, blob, aad)) as T) : null;
  }

  private aad(planId: string, memberId: string | "plan", field: string): string {
    return `vacation:${planId}:${memberId}:${field}`;
  }

  private paired(auth: Auth): boolean {
    const g = this.db.prepare("SELECT status FROM grp WHERE id = ?").get(auth.groupId) as { status: string } | undefined;
    return g?.status === "paired";
  }

  private plan(auth: Auth, id: unknown): PlanRow | undefined {
    if (typeof id !== "string") return undefined;
    return this.db.prepare("SELECT * FROM vacation_plan WHERE id = ? AND grp_id = ?").get(id, auth.groupId) as PlanRow | undefined;
  }

  private members(planId: string): MemberRow[] {
    return this.db.prepare("SELECT * FROM vacation_member WHERE plan_id = ?").all(planId) as MemberRow[];
  }

  private memberRow(planId: string, memberId: string): MemberRow {
    const inserted = this.db.prepare("INSERT OR IGNORE INTO vacation_member (plan_id, member_id) VALUES (?, ?)").run(planId, memberId).changes > 0;
    if (inserted) {
      // Start from the person's last settings, so nobody types region and work days twice.
      const last = this.db
        .prepare(
          `SELECT vm.plan_id, vm.settings_enc FROM vacation_member vm JOIN vacation_plan p ON p.id = vm.plan_id
           WHERE vm.member_id = ? AND vm.plan_id != ? AND vm.settings_enc IS NOT NULL ORDER BY p.created_at DESC LIMIT 1`,
        )
        .get(memberId, planId) as { plan_id: string; settings_enc: Buffer } | undefined;
      if (last) {
        const s = this.open<WorkSettingsData>(last.settings_enc, this.aad(last.plan_id, memberId, "settings"));
        this.db.prepare("UPDATE vacation_member SET settings_enc = ? WHERE plan_id = ? AND member_id = ?").run(this.seal(s, this.aad(planId, memberId, "settings")), planId, memberId);
      }
    }
    return this.db.prepare("SELECT * FROM vacation_member WHERE plan_id = ? AND member_id = ?").get(planId, memberId) as MemberRow;
  }

  private view(auth: Auth, p: PlanRow): VacationPlanView {
    const rows = this.members(p.id);
    const mine = rows.find((r) => r.member_id === auth.memberId);
    const other = rows.find((r) => r.member_id !== auth.memberId);
    const revealed = p.revealed_at !== null;
    const acked = (r: MemberRow | undefined) => Boolean(r && p.proposal_version > 0 && r.ack_version === p.proposal_version);
    return {
      id: p.id,
      from: p.from_month,
      to: p.to_month,
      createdByMe: p.created_by === auth.memberId,
      phase: revealed ? "revealed" : "marking",
      me: {
        settings: mine ? this.open<WorkSettingsData>(mine.settings_enc, this.aad(p.id, auth.memberId, "settings")) : null,
        quota: mine ? this.open<Quota>(mine.quota_enc, this.aad(p.id, auth.memberId, "quota")) : null,
        wishes: (mine && this.open<string[]>(mine.wishes_enc, this.aad(p.id, auth.memberId, "wishes"))) ?? [],
        done: Boolean(mine?.done_at),
        acked: acked(mine),
      },
      // A-02 rule: before the reveal only "done or not" about the other person.
      partner: {
        done: Boolean(other?.done_at),
        settings: revealed && other ? this.open<WorkSettingsData>(other.settings_enc, this.aad(p.id, other.member_id, "settings")) : null,
        wishes: revealed ? ((other && this.open<string[]>(other.wishes_enc, this.aad(p.id, other.member_id, "wishes"))) ?? []) : null,
        acked: acked(other),
      },
      proposal: revealed ? (this.open<string[]>(p.proposal_enc, this.aad(p.id, "plan", "proposal")) ?? []) : null,
      proposalVersion: p.proposal_version,
      confirmed: this.open<string[]>(p.confirmed_enc, this.aad(p.id, "plan", "confirmed")),
      round: p.round,
      earlier: this.base(p),
    };
  }

  list(auth: Auth): { plans: VacationPlanView[] } {
    const rows = this.db.prepare("SELECT * FROM vacation_plan WHERE grp_id = ? ORDER BY from_month, created_at").all(auth.groupId) as PlanRow[];
    // Joining a plan just means opening it; the own row starts with the last settings.
    return { plans: rows.map((p) => (this.memberRow(p.id, auth.memberId), this.view(auth, p))) };
  }

  /** One person starts; the other is invited by the live signal and the plan list. */
  create(auth: Auth, from: unknown, to: unknown): VacationFail | VacationPlanView {
    if (!this.paired(auth)) return { error: "locked" };
    if (!validMonth(from) || !validMonth(to) || from > to || monthsBetween(from, to) > MAX_PLAN_MONTHS) return { error: "invalid" };
    const count = (this.db.prepare("SELECT COUNT(*) AS n FROM vacation_plan WHERE grp_id = ?").get(auth.groupId) as { n: number }).n;
    if (count >= MAX_PLANS) return { error: "invalid" };
    const id = newId();
    const t = this.now();
    this.db
      .prepare("INSERT INTO vacation_plan (id, grp_id, from_month, to_month, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, auth.groupId, from, to, auth.memberId, t, t);
    this.memberRow(id, auth.memberId);
    this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, id)!);
  }

  /** Own settings, quota and wishes. Wishes are fixed once revealed, like answers. */
  setMine(auth: Auth, planId: unknown, patch: unknown): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (typeof patch !== "object" || patch === null) return { error: "invalid" };
    const b = patch as Record<string, unknown>;
    if (Object.keys(b).some((k) => !["settings", "quota", "wishes"].includes(k))) return { error: "invalid" };
    if ("settings" in b && b["settings"] !== null && !validSettings(b["settings"])) return { error: "invalid" };
    if ("quota" in b && b["quota"] !== null && !validQuota(b["quota"])) return { error: "invalid" };
    if ("wishes" in b) {
      if (p.revealed_at !== null) return { error: "locked" };
      if (!validDays(b["wishes"], p.from_month, p.to_month)) return { error: "invalid" };
    }
    this.memberRow(p.id, auth.memberId);
    const set = (col: string, field: string, v: unknown) =>
      this.db
        .prepare(`UPDATE vacation_member SET ${col} = ? WHERE plan_id = ? AND member_id = ?`)
        .run(v === null ? null : this.seal(field === "wishes" ? [...(v as string[])].sort() : v, this.aad(p.id, auth.memberId, field)), p.id, auth.memberId);
    if ("settings" in b) set("settings_enc", "settings", b["settings"]);
    if ("quota" in b) set("quota_enc", "quota", b["quota"]);
    if ("wishes" in b) set("wishes_enc", "wishes", b["wishes"]);
    this.touch(p.id);
    // Only settings matter to the other person (after the reveal); quota and wishes do not signal.
    if ("settings" in b && p.revealed_at !== null) this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /** "Done marking". When both are done, everything is revealed at the same moment. */
  setDone(auth: Auth, planId: unknown, done: unknown): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (typeof done !== "boolean") return { error: "invalid" };
    if (p.revealed_at !== null) return { error: "locked" };
    this.memberRow(p.id, auth.memberId);
    this.db.prepare("UPDATE vacation_member SET done_at = ? WHERE plan_id = ? AND member_id = ?").run(done ? this.now() : null, p.id, auth.memberId);
    const rows = this.members(p.id);
    const both = rows.length === 2 && rows.every((r) => r.done_at !== null);
    if (both) {
      const [a, b] = rows.map((r) => new Set(this.open<string[]>(r.wishes_enc, this.aad(p.id, r.member_id, "wishes")) ?? [])) as [Set<string>, Set<string>];
      // Days already confirmed in an earlier round are not proposed again (F-91).
      const done = new Set(this.base(p));
      const matches = [...a].filter((d) => b.has(d) && !done.has(d)).sort();
      this.db
        .prepare("UPDATE vacation_plan SET revealed_at = ?, proposal_enc = ?, proposal_version = 1 WHERE id = ?")
        .run(this.now(), this.seal(matches, this.aad(p.id, "plan", "proposal")), p.id);
      this.db.prepare("UPDATE vacation_member SET ack_version = NULL WHERE plan_id = ?").run(p.id);
    }
    this.touch(p.id);
    this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /** After the reveal either person may change the proposal; that resets the other's consent. */
  propose(auth: Auth, planId: unknown, days: unknown): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (p.revealed_at === null) return { error: "locked" };
    if (!validDays(days, p.from_month, p.to_month)) return { error: "invalid" };
    const v = p.proposal_version + 1;
    this.db.prepare("UPDATE vacation_plan SET proposal_enc = ?, proposal_version = ? WHERE id = ?").run(this.seal([...days].sort(), this.aad(p.id, "plan", "proposal")), v, p.id);
    this.memberRow(p.id, auth.memberId);
    // Proposing is agreeing to it.
    this.db.prepare("UPDATE vacation_member SET ack_version = CASE WHEN member_id = ? THEN ? ELSE NULL END WHERE plan_id = ?").run(auth.memberId, v, p.id);
    this.touch(p.id);
    this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /** Confirms the current proposal; with both confirmations it becomes the shared plan. */
  accept(auth: Auth, planId: unknown, version: unknown): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (p.revealed_at === null) return { error: "locked" };
    // The version guards against confirming a proposal that changed in the meantime.
    if (version !== p.proposal_version) return { error: "invalid" };
    this.memberRow(p.id, auth.memberId);
    this.db.prepare("UPDATE vacation_member SET ack_version = ? WHERE plan_id = ? AND member_id = ?").run(p.proposal_version, p.id, auth.memberId);
    const rows = this.members(p.id);
    if (rows.length === 2 && rows.every((r) => r.ack_version === p.proposal_version)) {
      // Each round adds to the days of earlier rounds (F-91); within a round the proposal may still
      // drop its own days, never those of an earlier round.
      const before = this.base(p);
      const proposal = this.open<string[]>(p.proposal_enc, this.aad(p.id, "plan", "proposal")) ?? [];
      this.db.prepare("UPDATE vacation_plan SET confirmed_enc = ?, confirmed_at = ? WHERE id = ?").run(
        this.seal([...new Set([...before, ...proposal])].sort(), this.aad(p.id, "plan", "confirmed")),
        this.now(),
        p.id,
      );
    }
    this.touch(p.id);
    this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /**
   * "Plan more days" (F-91): once the current round is confirmed by both, either person starts the
   * next one. Wishes, "done", the reveal and the proposal start over; the confirmed days stay. The
   * other person's wishes of the earlier round are no longer sent (only the confirmed days are).
   */
  nextRound(auth: Auth, planId: unknown, round: unknown): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    // The round number guards against both starting a round at the same time (one round, not two).
    if (round !== p.round) return { error: "invalid" };
    const rows = this.members(p.id);
    const confirmedNow = p.revealed_at !== null && p.proposal_version > 0 && rows.length === 2 && rows.every((r) => r.ack_version === p.proposal_version);
    if (!confirmedNow) return { error: "locked" };
    this.db.transaction(() => {
      const confirmed = this.open<string[]>(p.confirmed_enc, this.aad(p.id, "plan", "confirmed")) ?? [];
      this.db
        .prepare("UPDATE vacation_plan SET round = round + 1, base_enc = ?, revealed_at = NULL, proposal_enc = NULL, proposal_version = 0 WHERE id = ?")
        .run(this.seal(confirmed, this.aad(p.id, "plan", "base")), p.id);
      this.db.prepare("UPDATE vacation_member SET wishes_enc = NULL, done_at = NULL, ack_version = NULL WHERE plan_id = ?").run(p.id);
    })();
    this.touch(p.id);
    this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /** Days confirmed in earlier rounds (F-91); empty in round 1. */
  private base(p: PlanRow): string[] {
    return this.open<string[]>(p.base_enc, this.aad(p.id, "plan", "base")) ?? [];
  }

  /** Either person may delete a plan: nobody is held to it. */
  remove(auth: Auth, planId: unknown): VacationFail | { ok: true } {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    this.db.prepare("DELETE FROM vacation_plan WHERE id = ?").run(p.id);
    this.hub.publish(auth.groupId, "vacation");
    return { ok: true };
  }

  /** Own data for the export (F-44): never the other person's wishes or settings. */
  exportMine(auth: Auth) {
    return this.list(auth).plans.map((p) => ({ from: p.from, to: p.to, settings: p.me.settings, quota: p.me.quota, wishes: p.me.wishes, confirmed: p.confirmed }));
  }

  private touch(planId: string): void {
    this.db.prepare("UPDATE vacation_plan SET updated_at = ? WHERE id = ?").run(this.now(), planId);
  }
}
