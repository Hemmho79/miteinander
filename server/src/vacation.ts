// Shared vacation planning (F-88.8, F-91, A-25). Each person plans on their own first; with
// "submit" the own days become visible to the other person, from then on live, and the person
// can withdraw that at any time (E-02). Days both submitted are shared at once (a heart). A shared
// day gets a kind (trip, outing, date night) that applies once the other person agreed (F-82).
// The leave quota is the person's own and never leaves the server to the other person.
// Privacy: nothing here logs. Settings, quota, days and kinds are stored encrypted (N-04).
import type { Auth } from "./couples.js";
import { decrypt, encrypt, newId } from "./crypto.js";
import type { DB } from "./db.js";
import type { EventHub } from "./events.js";
import {
  MAX_PLAN_MONTHS,
  isDayKind,
  monthsBetween,
  validDays,
  validMonth,
  validQuota,
  validSettings,
  type DayKind,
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
  kinds_enc: Buffer | null;
  created_at: number;
}

interface MemberRow {
  plan_id: string;
  member_id: string;
  settings_enc: Buffer | null;
  quota_enc: Buffer | null;
  wishes_enc: Buffer | null;
  /** M15: the moment the person submitted; null = private. */
  done_at: number | null;
}

type IdeaEntry = { id: string; by: string; ok: boolean };
type KindEntry = { kind: DayKind; by: string; ok: boolean; idea?: IdeaEntry };
type Kinds = Record<string, KindEntry>;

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

  private wishes(p: PlanRow, r: MemberRow | undefined): string[] {
    return (r && this.open<string[]>(r.wishes_enc, this.aad(p.id, r.member_id, "wishes"))) ?? [];
  }

  /** Days both submitted. */
  private matches(p: PlanRow, rows: MemberRow[]): string[] {
    if (rows.length !== 2 || !rows.every((r) => r.done_at !== null)) return [];
    const [a, b] = rows.map((r) => this.wishes(p, r)) as [string[], string[]];
    const other = new Set(b);
    return a.filter((d) => other.has(d)).sort();
  }

  private kinds(p: PlanRow): Kinds {
    return this.open<Kinds>(p.kinds_enc, this.aad(p.id, "plan", "kinds")) ?? {};
  }

  private saveKinds(planId: string, k: Kinds): void {
    const empty = Object.keys(k).length === 0;
    this.db.prepare("UPDATE vacation_plan SET kinds_enc = ? WHERE id = ?").run(empty ? null : this.seal(k, this.aad(planId, "plan", "kinds")), planId);
  }

  /** A kind lives only as long as its day is shared: nothing is kept for a day that is not. */
  private prune(p: PlanRow): void {
    const k = this.kinds(p);
    if (Object.keys(k).length === 0) return;
    const shared = new Set(this.matches(p, this.members(p.id)));
    const kept = Object.fromEntries(Object.entries(k).filter(([d]) => shared.has(d)));
    if (Object.keys(kept).length !== Object.keys(k).length) this.saveKinds(p.id, kept);
  }

  private view(auth: Auth, p: PlanRow): VacationPlanView {
    const rows = this.members(p.id);
    const mine = rows.find((r) => r.member_id === auth.memberId);
    const other = rows.find((r) => r.member_id !== auth.memberId);
    // The other person's days and settings only once they submitted (A-02 rule); never the quota.
    const visible = Boolean(other?.done_at);
    const matches = this.matches(p, rows);
    const shared = new Set(matches);
    const kinds = Object.entries(this.kinds(p))
      .filter(([d]) => shared.has(d))
      .map(([day, k]) => ({
        day,
        kind: k.kind,
        byMe: k.by === auth.memberId,
        agreed: k.ok,
        ...(k.ok && k.idea ? { idea: { id: k.idea.id, byMe: k.idea.by === auth.memberId, agreed: k.idea.ok } } : {}),
      }))
      .sort((x, y) => x.day.localeCompare(y.day));
    return {
      id: p.id,
      from: p.from_month,
      to: p.to_month,
      createdByMe: p.created_by === auth.memberId,
      me: {
        settings: mine ? this.open<WorkSettingsData>(mine.settings_enc, this.aad(p.id, auth.memberId, "settings")) : null,
        quota: mine ? this.open<Quota>(mine.quota_enc, this.aad(p.id, auth.memberId, "quota")) : null,
        wishes: this.wishes(p, mine),
        submitted: Boolean(mine?.done_at),
      },
      partner: {
        submitted: visible,
        settings: visible && other ? this.open<WorkSettingsData>(other.settings_enc, this.aad(p.id, other.member_id, "settings")) : null,
        wishes: visible ? this.wishes(p, other) : null,
      },
      matches,
      kinds,
    };
  }

  /** For ideas (F-93): the agreed kind of a heart day and the length of its block of hearts. */
  dayInfo(auth: Auth, planId: unknown, day: unknown): VacationFail | { kind: DayKind; blockDays: number } {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (typeof day !== "string") return { error: "invalid" };
    const v = this.view(auth, p);
    const k = v.kinds.find((x) => x.day === day);
    if (!k || !k.agreed) return { error: "locked" };
    const shared = new Set(v.matches);
    const step = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    let blockDays = 1;
    for (let d = step(day, -1); shared.has(d); d = step(d, -1)) blockDays++;
    for (let d = step(day, 1); shared.has(d); d = step(d, 1)) blockDays++;
    return { kind: k.kind, blockDays };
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

  /** Own settings, quota and days. After "submit" changes to days and settings show live. */
  setMine(auth: Auth, planId: unknown, patch: unknown): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (typeof patch !== "object" || patch === null) return { error: "invalid" };
    const b = patch as Record<string, unknown>;
    if (Object.keys(b).some((k) => !["settings", "quota", "wishes"].includes(k))) return { error: "invalid" };
    if ("settings" in b && b["settings"] !== null && !validSettings(b["settings"])) return { error: "invalid" };
    if ("quota" in b && b["quota"] !== null && !validQuota(b["quota"])) return { error: "invalid" };
    if ("wishes" in b && !validDays(b["wishes"], p.from_month, p.to_month)) return { error: "invalid" };
    const me = this.memberRow(p.id, auth.memberId);
    const set = (col: string, field: string, v: unknown) =>
      this.db
        .prepare(`UPDATE vacation_member SET ${col} = ? WHERE plan_id = ? AND member_id = ?`)
        .run(v === null ? null : this.seal(field === "wishes" ? [...(v as string[])].sort() : v, this.aad(p.id, auth.memberId, field)), p.id, auth.memberId);
    this.db.transaction(() => {
      if ("settings" in b) set("settings_enc", "settings", b["settings"]);
      if ("quota" in b) set("quota_enc", "quota", b["quota"]);
      if ("wishes" in b) set("wishes_enc", "wishes", b["wishes"]);
      if ("wishes" in b) this.prune(p);
    })();
    this.touch(p.id);
    // Live only once submitted, and never for the quota: a private plan sends no signal at all.
    if (me.done_at !== null && ("settings" in b || "wishes" in b)) this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /** "Submit" shows the own days to the other person; withdrawing hides them again (E-02). */
  setSubmitted(auth: Auth, planId: unknown, submitted: unknown): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (typeof submitted !== "boolean") return { error: "invalid" };
    this.memberRow(p.id, auth.memberId);
    this.db.transaction(() => {
      this.db.prepare("UPDATE vacation_member SET done_at = ? WHERE plan_id = ? AND member_id = ?").run(submitted ? this.now() : null, p.id, auth.memberId);
      this.prune(p);
    })();
    this.touch(p.id);
    this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /**
   * The kind of a shared day (F-91). Setting the kind the other person proposed agrees to it;
   * any other kind becomes a new proposal; null removes it. Either person may change or decline.
   */
  setKind(auth: Auth, planId: unknown, day: unknown, kind: unknown): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (typeof day !== "string" || (kind !== null && !isDayKind(kind))) return { error: "invalid" };
    if (!this.matches(p, this.members(p.id)).includes(day)) return { error: "locked" };
    const k = this.kinds(p);
    const cur = k[day];
    if (kind === null) delete k[day];
    else if (cur && cur.kind === kind && (cur.ok || cur.by !== auth.memberId)) k[day] = { ...cur, ok: true };
    else k[day] = { kind, by: auth.memberId, ok: false };
    this.saveKinds(p.id, k);
    this.touch(p.id);
    this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /**
   * M17b (F-97): an idea as the plan of a day whose kind both agreed. Same rule as the kind:
   * setting the idea the other person proposed agrees to it, another idea is a new proposal,
   * null removes it (either person). `fits` checks the idea exists for the couple and the kind.
   */
  setDayIdea(auth: Auth, planId: unknown, day: unknown, idea: unknown, fits: (id: string, kind: DayKind) => boolean): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (typeof day !== "string" || (idea !== null && typeof idea !== "string")) return { error: "invalid" };
    const k = this.kinds(p);
    const cur = k[day];
    if (!cur || !cur.ok || !this.matches(p, this.members(p.id)).includes(day)) return { error: "locked" };
    if (idea !== null && !fits(idea, cur.kind)) return { error: "invalid" };
    const was = cur.idea;
    if (idea === null) delete cur.idea;
    else if (was && was.id === idea && (was.ok || was.by !== auth.memberId)) cur.idea = { ...was, ok: true };
    else cur.idea = { id: idea, by: auth.memberId, ok: false };
    this.saveKinds(p.id, k);
    this.touch(p.id);
    this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /** M17b: an own idea that is deleted leaves no plan behind. */
  dropIdea(groupId: string, idea: string): void {
    const rows = this.db.prepare("SELECT * FROM vacation_plan WHERE grp_id = ?").all(groupId) as PlanRow[];
    for (const p of rows) {
      const k = this.kinds(p);
      let changed = false;
      for (const e of Object.values(k))
        if (e.idea?.id === idea) {
          delete e.idea;
          changed = true;
        }
      if (changed) this.saveKinds(p.id, k);
    }
  }

  /** Either person may delete a plan: nobody is held to it. */
  remove(auth: Auth, planId: unknown): VacationFail | { ok: true } {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    this.db.prepare("DELETE FROM vacation_plan WHERE id = ?").run(p.id);
    this.hub.publish(auth.groupId, "vacation");
    return { ok: true };
  }

  /** Own data for the export (F-44): never the other person's days or settings. */
  exportMine(auth: Auth) {
    return this.list(auth).plans.map((p) => ({
      from: p.from,
      to: p.to,
      settings: p.me.settings,
      quota: p.me.quota,
      wishes: p.me.wishes,
      confirmed: p.matches.length ? p.matches : null,
      kinds: p.kinds.filter((k) => k.agreed).map((k) => ({ day: k.day, kind: k.kind, ...(k.idea?.agreed ? { idea: k.idea.id } : {}) })),
    }));
  }

  private touch(planId: string): void {
    this.db.prepare("UPDATE vacation_plan SET updated_at = ? WHERE id = ?").run(this.now(), planId);
  }
}
