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
import { budgetView, effectiveBudget, validBudget, type BudgetData } from "./shared/budget.js";
import { dateIn } from "./shared/distance.js";
import {
  LEAVE_CHOICES,
  MAIN_AHEAD_MONTHS,
  MAX_PLAN_MONTHS,
  addMonths,
  eventDays,
  isDayKind,
  isTime,
  monthsBetween,
  validDays,
  validMonth,
  validQuota,
  validReview,
  validSettings,
  type DayKind,
  type DayReviewView,
  type ReviewData,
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
  /** M20: 1 for the couple's calendar. */
  main: number;
}

interface MemberRow {
  plan_id: string;
  member_id: string;
  settings_enc: Buffer | null;
  quota_enc: Buffer | null;
  wishes_enc: Buffer | null;
  /** M15: the moment the person submitted; null = private. */
  done_at: number | null;
  /** M17c: own budget for the plan. */
  budget_enc: Buffer | null;
  /** M20: own half days off. */
  halves_enc: Buffer | null;
  /** M20: own days off (whole or half) that cost no leave, e.g. overtime. */
  comp_enc: Buffer | null;
}

interface ReviewRow {
  day: string;
  member_id: string;
  data_enc: Buffer;
}

type IdeaEntry = { id: string; by: string; ok: boolean };
type KindEntry = { kind: DayKind; by: string; ok: boolean; idea?: IdeaEntry; direct?: boolean; time?: string };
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

  private halves(p: PlanRow, r: MemberRow | undefined): string[] {
    return (r && this.open<string[]>(r.halves_enc, this.aad(p.id, r.member_id, "halves"))) ?? [];
  }

  private comp(p: PlanRow, r: MemberRow | undefined): string[] {
    return (r && this.open<string[]>(r.comp_enc, this.aad(p.id, r.member_id, "comp"))) ?? [];
  }

  /**
   * Shared days: days both submitted and, M20, events both agreed to in the calendar. Everything
   * that hangs on a shared day (ideas, reviews, cards) works the same for both.
   */
  private matches(p: PlanRow, rows: MemberRow[], k: Kinds = this.kinds(p)): string[] {
    const out = new Set(this.wishMatches(p, rows));
    for (const [d, e] of Object.entries(k)) if (e.direct && e.ok) out.add(d);
    return [...out].sort();
  }

  /** Days both submitted. */
  private wishMatches(p: PlanRow, rows: MemberRow[]): string[] {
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

  /** The consent for a date-match card lives only as long as its heart day keeps its agreed kind (M18c). */
  private pruneCards(p: PlanRow, k: Kinds): void {
    const shared = new Set(this.matches(p, this.members(p.id), k));
    const cards = this.db.prepare("SELECT subject FROM card_share WHERE grp_id = ? AND subject LIKE ?").all(p.grp_id, `match:${p.id}:%`) as { subject: string }[];
    for (const { subject } of cards) {
      const day = subject.slice(-10);
      if (!shared.has(day) || !k[day]?.ok) this.db.prepare("DELETE FROM card_share WHERE grp_id = ? AND subject = ?").run(p.grp_id, subject);
    }
  }

  /** A kind lives only as long as its day is shared: nothing is kept for a day that is not. */
  private prune(p: PlanRow): void {
    const k = this.kinds(p);
    this.pruneCards(p, k);
    if (Object.keys(k).length === 0) return;
    const shared = new Set(this.matches(p, this.members(p.id), k));
    // An event proposed in the calendar stays until someone removes it (M20).
    const kept = Object.fromEntries(Object.entries(k).filter(([d, e]) => shared.has(d) || e.direct));
    if (Object.keys(kept).length !== Object.keys(k).length) this.saveKinds(p.id, kept);
    // A review lives only as long as its day is a heart with an agreed kind.
    const reviewed = this.db.prepare("SELECT DISTINCT day FROM day_review WHERE plan_id = ?").all(p.id) as { day: string }[];
    for (const { day } of reviewed) if (!kept[day]?.ok) this.db.prepare("DELETE FROM day_review WHERE plan_id = ? AND day = ?").run(p.id, day);
  }

  private budget(p: PlanRow, r: MemberRow | undefined): BudgetData | null {
    return r ? this.open<BudgetData>(r.budget_enc, this.aad(p.id, r.member_id, "budget")) : null;
  }

  private reviewData(p: PlanRow, r: ReviewRow): ReviewData {
    return this.open<ReviewData>(r.data_enc, this.aad(p.id, r.member_id, `review:${r.day}`))!;
  }

  /** Reviews of agreed heart days: the other person's only once both answered (A-02 rule). */
  private reviews(auth: Auth, p: PlanRow, agreed: Set<string>): DayReviewView[] {
    const rows = this.db.prepare("SELECT day, member_id, data_enc FROM day_review WHERE plan_id = ? ORDER BY day").all(p.id) as ReviewRow[];
    const days = [...new Set(rows.map((r) => r.day))].filter((d) => agreed.has(d));
    return days.map((day) => {
      const mine = rows.find((r) => r.day === day && r.member_id === auth.memberId);
      const theirs = rows.find((r) => r.day === day && r.member_id !== auth.memberId);
      return { day, mine: mine ? this.reviewData(p, mine) : null, partnerAnswered: Boolean(theirs), partner: mine && theirs ? this.reviewData(p, theirs) : null };
    });
  }

  private view(auth: Auth, p: PlanRow): VacationPlanView {
    const rows = this.members(p.id);
    const mine = rows.find((r) => r.member_id === auth.memberId);
    const other = rows.find((r) => r.member_id !== auth.memberId);
    // The other person's days and settings only once they submitted (A-02 rule); never the quota.
    const visible = Boolean(other?.done_at);
    const all = this.kinds(p);
    const matches = this.matches(p, rows, all);
    const shared = new Set(matches);
    const kinds = Object.entries(all)
      .filter(([d, k]) => shared.has(d) || k.direct)
      .map(([day, k]) => ({
        day,
        kind: k.kind,
        byMe: k.by === auth.memberId,
        agreed: k.ok,
        ...(k.direct ? { direct: true } : {}),
        ...(k.time ? { time: k.time } : {}),
        ...(k.ok && k.idea ? { idea: { id: k.idea.id, byMe: k.idea.by === auth.memberId, agreed: k.idea.ok } } : {}),
      }))
      .sort((x, y) => x.day.localeCompare(y.day));
    return {
      id: p.id,
      from: p.from_month,
      to: p.to_month,
      createdByMe: p.created_by === auth.memberId,
      main: p.main === 1,
      me: {
        settings: mine ? this.open<WorkSettingsData>(mine.settings_enc, this.aad(p.id, auth.memberId, "settings")) : null,
        quota: mine ? this.open<Quota>(mine.quota_enc, this.aad(p.id, auth.memberId, "quota")) : null,
        wishes: this.wishes(p, mine),
        halves: this.halves(p, mine),
        comp: this.comp(p, mine),
        submitted: Boolean(mine?.done_at),
      },
      partner: {
        submitted: visible,
        settings: visible && other ? this.open<WorkSettingsData>(other.settings_enc, this.aad(p.id, other.member_id, "settings")) : null,
        wishes: visible ? this.wishes(p, other) : null,
        // "Has the day off" on event days only, whole or half, never how many days are left.
        free: other ? [...new Set([...this.wishes(p, other), ...this.halves(p, other)])].filter((d) => d in all).sort() : [],
      },
      matches,
      kinds,
      budget: budgetView(this.budget(p, mine), this.budget(p, other)),
      reviews: this.reviews(auth, p, new Set(kinds.filter((k) => k.agreed).map((k) => k.day))),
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

  /** M18c: all heart days of the couple with their agreed kind, for "Euer Jahr in Herzen". */
  hearts(auth: Auth): { day: string; kind: DayKind | null }[] {
    const rows = this.db.prepare("SELECT * FROM vacation_plan WHERE grp_id = ?").all(auth.groupId) as PlanRow[];
    const out = new Map<string, DayKind | null>();
    for (const p of rows) {
      const v = this.view(auth, p);
      for (const d of v.matches) if (!out.get(d)) out.set(d, v.kinds.find((k) => k.day === d && k.agreed)?.kind ?? null);
    }
    return [...out].map(([day, kind]) => ({ day, kind }));
  }

  /** The current month in the couple's time zone. */
  private month(groupId: string): string {
    const g = this.db.prepare("SELECT tz FROM grp WHERE id = ?").get(groupId) as { tz: string } | undefined;
    return dateIn(g?.tz ?? "Europe/Berlin", this.now()).slice(0, 7);
  }

  /**
   * M20 (F-101): one plan is the couple's calendar. Couples who planned before get their latest
   * plan as the calendar. Its range always reaches MAIN_AHEAD_MONTHS beyond the current month.
   */
  private ensureMain(groupId: string): void {
    const rows = this.db.prepare("SELECT * FROM vacation_plan WHERE grp_id = ? ORDER BY to_month DESC, created_at DESC").all(groupId) as PlanRow[];
    if (rows.length === 0) return;
    const main = rows.find((r) => r.main === 1) ?? rows[0]!;
    if (main.main !== 1) this.db.prepare("UPDATE vacation_plan SET main = 1 WHERE id = ?").run(main.id);
    const reach = addMonths(this.month(groupId), MAIN_AHEAD_MONTHS);
    if (main.to_month < reach) this.db.prepare("UPDATE vacation_plan SET to_month = ? WHERE id = ?").run(reach, main.id);
  }

  list(auth: Auth): { plans: VacationPlanView[] } {
    this.ensureMain(auth.groupId);
    const rows = this.db.prepare("SELECT * FROM vacation_plan WHERE grp_id = ? ORDER BY main DESC, from_month, created_at").all(auth.groupId) as PlanRow[];
    // Joining a plan just means opening it; the own row starts with the last settings.
    return { plans: rows.map((p) => (this.memberRow(p.id, auth.memberId), this.view(auth, p))) };
  }

  /** One person starts; the other is invited by the live signal and the plan list. */
  create(auth: Auth, from: unknown, to: unknown): VacationFail | VacationPlanView {
    if (!this.paired(auth)) return { error: "locked" };
    if (!validMonth(from) || !validMonth(to) || from > to || monthsBetween(from, to) > MAX_PLAN_MONTHS) return { error: "invalid" };
    return this.insert(auth, from, to, false);
  }

  /**
   * M20 (F-101): the calendar, set up on the first visit: from the current month on. If the
   * couple has one already (the other person was quicker), that one is returned.
   */
  createMain(auth: Auth): VacationFail | VacationPlanView {
    if (!this.paired(auth)) return { error: "locked" };
    this.ensureMain(auth.groupId);
    const main = this.db.prepare("SELECT * FROM vacation_plan WHERE grp_id = ? AND main = 1").get(auth.groupId) as PlanRow | undefined;
    if (main) return (this.memberRow(main.id, auth.memberId), this.view(auth, main));
    const from = this.month(auth.groupId);
    return this.insert(auth, from, addMonths(from, MAIN_AHEAD_MONTHS), true);
  }

  private insert(auth: Auth, from: string, to: string, main: boolean): VacationFail | VacationPlanView {
    const count = (this.db.prepare("SELECT COUNT(*) AS n FROM vacation_plan WHERE grp_id = ?").get(auth.groupId) as { n: number }).n;
    if (count >= MAX_PLANS) return { error: "invalid" };
    const id = newId();
    const t = this.now();
    this.db
      .prepare("INSERT INTO vacation_plan (id, grp_id, from_month, to_month, created_by, created_at, updated_at, main) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, auth.groupId, from, to, auth.memberId, t, t, main ? 1 : 0);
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
    if (Object.keys(b).some((k) => !["settings", "quota", "wishes", "halves"].includes(k))) return { error: "invalid" };
    if ("settings" in b && b["settings"] !== null && !validSettings(b["settings"])) return { error: "invalid" };
    if ("quota" in b && b["quota"] !== null && !validQuota(b["quota"])) return { error: "invalid" };
    if ("wishes" in b && !validDays(b["wishes"], p.from_month, p.to_month)) return { error: "invalid" };
    if ("halves" in b && !validDays(b["halves"], p.from_month, p.to_month)) return { error: "invalid" };
    const me = this.memberRow(p.id, auth.memberId);
    // A day is off whole or half, never both: the whole day wins.
    if ("wishes" in b || "halves" in b) {
      const whole = new Set("wishes" in b ? (b["wishes"] as string[]) : this.wishes(p, me));
      b["halves"] = ("halves" in b ? (b["halves"] as string[]) : this.halves(p, me)).filter((d) => !whole.has(d));
    }
    const set = (col: string, field: string, v: unknown) =>
      this.db
        .prepare(`UPDATE vacation_member SET ${col} = ? WHERE plan_id = ? AND member_id = ?`)
        .run(v === null ? null : this.seal(field === "wishes" || field === "halves" || field === "comp" ? [...(v as string[])].sort() : v, this.aad(p.id, auth.memberId, field)), p.id, auth.memberId);
    this.db.transaction(() => {
      if ("settings" in b) set("settings_enc", "settings", b["settings"]);
      if ("quota" in b) set("quota_enc", "quota", b["quota"]);
      if ("wishes" in b) set("wishes_enc", "wishes", b["wishes"]);
      if ("halves" in b) set("halves_enc", "halves", b["halves"]);
      // Days off without leave stay only on days that are still off.
      if ("wishes" in b || "halves" in b) {
        const row = this.memberRow(p.id, auth.memberId);
        const off = new Set([...this.wishes(p, row), ...this.halves(p, row)]);
        set("comp_enc", "comp", this.comp(p, row).filter((d) => off.has(d)));
      }
      if ("wishes" in b) this.prune(p);
    })();
    this.touch(p.id);
    // Live only once submitted, and never for the quota: a private plan sends no signal at all.
    // M20: a day off on an event day shows as "has the day off" even before submitting.
    const onEvent = Object.keys(this.kinds(p)).length > 0;
    if ((me.done_at !== null || onEvent) && ("settings" in b || "wishes" in b || "halves" in b)) this.hub.publish(auth.groupId, "vacation");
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
    const k = this.kinds(p);
    const cur = k[day];
    if (!this.matches(p, this.members(p.id), k).includes(day) && !cur?.direct) return { error: "locked" };
    if (kind === null) delete k[day];
    else if (cur && cur.kind === kind && (cur.ok || cur.by !== auth.memberId)) k[day] = { ...cur, ok: true };
    else k[day] = { kind, by: auth.memberId, ok: false, ...(cur?.direct ? { direct: true } : {}) };
    this.saveKinds(p.id, k);
    this.pruneCards(p, k);
    this.touch(p.id);
    this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /**
   * M20 (F-101): an event over one or more days, proposed in the calendar. For each day: the kind
   * the other person proposed agrees to it, another kind is a new proposal, null removes it
   * (either person, F-82). `leave` sets the own days off for these days: whole, half or none;
   * null leaves them as they are. `comp` marks these days off as costing no leave (overtime,
   * flexitime). The quota stays the person's own. `time` ("HH:MM" or null) is a start time on
   * the first day, part of the proposal: agreeing keeps it, another time is a new proposal.
   */
  event(auth: Auth, planId: unknown, data: unknown): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (typeof data !== "object" || data === null) return { error: "invalid" };
    const b = data as Record<string, unknown>;
    if (Object.keys(b).some((x) => !["from", "to", "kind", "leave", "comp", "time"].includes(x))) return { error: "invalid" };
    const timeGiven = "time" in b;
    const time = b["time"] ?? null;
    if (time !== null && !isTime(time)) return { error: "invalid" };
    const days = eventDays(b["from"], b["to"], p.from_month, p.to_month);
    const kind = b["kind"] ?? null;
    const leave = b["leave"] ?? null;
    const comp = b["comp"] ?? false;
    if (typeof comp !== "boolean") return { error: "invalid" };
    if (!days || (kind !== null && !isDayKind(kind)) || (leave !== null && !(LEAVE_CHOICES as readonly unknown[]).includes(leave))) return { error: "invalid" };
    const me = this.memberRow(p.id, auth.memberId);
    this.db.transaction(() => {
      const rows = this.members(p.id);
      const k = this.kinds(p);
      const hearts = new Set(this.wishMatches(p, rows));
      for (const d of days) {
        const cur = k[d];
        // The time belongs to the first day; on the others a given time is no change.
        const t = d === days[0] && timeGiven ? time : (cur?.time ?? null);
        const sameTime = (cur?.time ?? null) === t;
        if (kind === null) delete k[d];
        else if (cur && cur.kind === kind && sameTime && (cur.ok || cur.by !== auth.memberId)) k[d] = { ...cur, ok: true };
        else {
          k[d] = { kind, by: auth.memberId, ok: false, ...(hearts.has(d) ? {} : { direct: true }), ...(t ? { time: t } : {}) };
        }
      }
      this.saveKinds(p.id, k);
      if (leave !== null) {
        const set = new Set(days);
        let whole = this.wishes(p, me).filter((d) => !set.has(d));
        let half = this.halves(p, me).filter((d) => !set.has(d));
        if (leave === "full") whole = [...whole, ...days];
        if (leave === "half") half = [...half, ...days];
        let free = this.comp(p, me).filter((d) => !set.has(d));
        if (comp && leave !== "none") free = [...free, ...days];
        const seal = (list: string[], field: string) => (list.length ? this.seal([...list].sort(), this.aad(p.id, auth.memberId, field)) : null);
        this.db
          .prepare("UPDATE vacation_member SET wishes_enc = ?, halves_enc = ?, comp_enc = ? WHERE plan_id = ? AND member_id = ?")
          .run(seal(whole, "wishes"), seal(half, "halves"), seal(free, "comp"), p.id, auth.memberId);
      }
      this.prune(p);
      this.pruneCards(p, this.kinds(p));
    })();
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
    // The date-match card shows the agreed idea: a consent given for another one does not carry over.
    const agreed = (x: typeof was) => (x?.ok ? x.id : null);
    if (agreed(was) !== agreed(cur.idea)) this.db.prepare("DELETE FROM card_share WHERE grp_id = ? AND subject = ?").run(auth.groupId, `match:${p.id}:${day}`);
    this.touch(p.id);
    this.hub.publish(auth.groupId, "vacation");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /**
   * M17c (F-99): the own budget for the plan; null removes it. Unticking "shared" is one-sided
   * and immediate (E-02). The live signal goes out only when the other person's view changes.
   */
  setBudget(auth: Auth, planId: unknown, data: unknown): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (data !== null && !validBudget(data)) return { error: "invalid" };
    this.memberRow(p.id, auth.memberId);
    const other = this.members(p.id).find((r) => r.member_id !== auth.memberId);
    const theirView = () => (other ? JSON.stringify(this.view({ ...auth, memberId: other.member_id }, p).budget) : "");
    const before = theirView();
    const effBefore = this.effectiveBudget(p);
    this.db
      .prepare("UPDATE vacation_member SET budget_enc = ? WHERE plan_id = ? AND member_id = ?")
      .run(data === null ? null : this.seal({ amount: (data as BudgetData).amount, shared: (data as BudgetData).shared }, this.aad(p.id, auth.memberId, "budget")), p.id, auth.memberId);
    this.touch(p.id);
    if (theirView() !== before) this.hub.publish(auth.groupId, "vacation");
    if (this.effectiveBudget(p) !== effBefore) this.hub.publish(auth.groupId, "ideas");
    return this.view(auth, this.plan(auth, p.id)!);
  }

  /** Own budget entry (for the Plus check: removing it or unticking "shared" stays free). */
  ownBudget(auth: Auth, planId: unknown): BudgetData | null {
    const p = this.plan(auth, planId);
    return p ? this.budget(p, this.members(p.id).find((r) => r.member_id === auth.memberId)) : null;
  }

  private effectiveBudget(p: PlanRow): number | null {
    const [a, b] = this.members(p.id).map((r) => this.budget(p, r));
    return effectiveBudget(a ?? null, b ?? null);
  }

  /** For the idea filter (F-99): the budget that applies, the agreed ideas and the open days. */
  budgetInfo(auth: Auth, planId: unknown): { applies: number | null; planned: string[]; openDays: number } | null {
    const p = this.plan(auth, planId);
    if (!p) return null;
    const v = this.view(auth, p);
    const agreed = v.kinds.filter((k) => k.agreed);
    return {
      applies: this.effectiveBudget(p),
      planned: agreed.filter((k) => k.idea?.agreed).map((k) => k.idea!.id),
      openDays: agreed.filter((k) => !k.idea?.agreed).length,
    };
  }

  /**
   * M17c (F-99): "Wie war's?" for a past heart day with an agreed kind; null removes the own
   * answer. Once both answered, a "not again" of either hides the idea of the day for both
   * (`onNotAgain`), never before (that would show the answer early).
   */
  setReview(auth: Auth, planId: unknown, day: unknown, data: unknown, onNotAgain: (idea: string) => void): VacationFail | VacationPlanView {
    const p = this.plan(auth, planId);
    if (!p) return { error: "not_found" };
    if (typeof day !== "string" || (data !== null && !validReview(data))) return { error: "invalid" };
    const k = this.kinds(p)[day];
    if (!k?.ok || !this.matches(p, this.members(p.id)).includes(day)) return { error: "locked" };
    const g = this.db.prepare("SELECT tz FROM grp WHERE id = ?").get(auth.groupId) as { tz: string };
    if (day >= dateIn(g.tz, this.now())) return { error: "locked" };
    if (data === null) this.db.prepare("DELETE FROM day_review WHERE plan_id = ? AND day = ? AND member_id = ?").run(p.id, day, auth.memberId);
    else {
      const r = data as ReviewData;
      this.db
        .prepare(
          `INSERT INTO day_review (plan_id, day, member_id, data_enc, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (plan_id, day, member_id) DO UPDATE SET data_enc = excluded.data_enc, updated_at = excluded.updated_at`,
        )
        .run(p.id, day, auth.memberId, this.seal({ rating: r.rating, note: r.note.trim() }, this.aad(p.id, auth.memberId, `review:${day}`)), this.now());
      const rows = this.db.prepare("SELECT day, member_id, data_enc FROM day_review WHERE plan_id = ? AND day = ?").all(p.id, day) as ReviewRow[];
      if (rows.length === 2 && k.idea?.ok && rows.some((x) => this.reviewData(p, x).rating === "notAgain")) onNotAgain(k.idea.id);
    }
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
    this.db.prepare("DELETE FROM card_share WHERE grp_id = ? AND subject LIKE ?").run(auth.groupId, `match:${p.id}:%`);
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
      halves: p.me.halves,
      comp: p.me.comp,
      confirmed: p.matches.length ? p.matches : null,
      kinds: p.kinds.filter((k) => k.agreed).map((k) => ({ day: k.day, kind: k.kind, ...(k.idea?.agreed ? { idea: k.idea.id } : {}) })),
      budget: p.budget.mine,
      // Own reviews only: the other person's answers are theirs (F-44).
      reviews: p.reviews.filter((r) => r.mine).map((r) => ({ day: r.day, mine: r.mine })),
    }));
  }

  private touch(planId: string): void {
    this.db.prepare("UPDATE vacation_plan SET updated_at = ? WHERE id = ?").run(this.now(), planId);
  }
}
