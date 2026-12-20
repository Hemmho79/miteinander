// Solo vacation planning with the test partner (F-03, F-88.8, F-91): everything stays on the
// device. The test partner submits days the first time the person submits (some overlap, some
// not), so the hearts can be tried out, and agrees to every kind at once.
import { addDays, weekday } from "../../../server/src/shared/holidays";
import { budgetView, type BudgetData } from "../../../server/src/shared/budget";
import { hash } from "../../../server/src/shared/ideas";
import {
  MAIN_AHEAD_MONTHS,
  MAX_PLAN_MONTHS,
  addMonths,
  eventDays,
  isTime,
  monthsBetween,
  validDays,
  validMonth,
  type DayKind,
  type LeaveChoice,
  type Quota,
  type ReviewData,
  type VacationPlanView,
  type WorkSettingsData,
} from "../../../server/src/shared/vacation";

export const SOLO_TRIAL_DAYS = 14;
const DAY = 86_400_000;

export interface SoloVacation {
  /** F-88.8: free as a test from the first plan on. */
  trialStart: number | null;
  plans: SoloPlan[];
}

export interface SoloPlan {
  id: string;
  from: string;
  to: string;
  createdAt: number;
  settings: WorkSettingsData | null;
  quota: Quota | null;
  wishes: string[];
  /** Plans stored before M15 call it "done". */
  submitted?: boolean;
  done?: boolean;
  /** The test partner's days, set on the first submit. */
  partnerWishes: string[] | null;
  /** M15: agreed kinds of shared days (the test partner agrees at once). */
  kinds?: Record<string, DayKind>;
  /** M17b: an idea as the plan of a day with an agreed kind (the test partner agrees at once). */
  ideas?: Record<string, string>;
  /** M17c: own budget; the test partner always shares one. */
  budget?: BudgetData | null;
  /** M17c: own reviews of past days; the test partner answers at once. */
  reviews?: Record<string, ReviewData>;
  /** Seed for the test partner's budget and reviews. */
  seed?: string;
  /** M20 (F-101): the calendar. */
  main?: boolean;
  /** M20: own half days off. */
  halves?: string[];
  /** M20: own days off that cost no leave (overtime, flexitime). */
  comp?: string[];
  /** M20: days of events proposed in the calendar (the test partner agrees at once). */
  direct?: string[];
  /** Start times ("HH:MM") on the first day of an event. */
  times?: Record<string, string>;
}

export type SoloVacationAction =
  | { kind: "create"; from: string; to: string; id: string; seed: string }
  | { kind: "mine"; id: string; patch: { settings?: WorkSettingsData | null; quota?: Quota | null; wishes?: string[]; halves?: string[] } }
  | { kind: "main"; id: string; seed: string; month: string }
  | { kind: "event"; id: string; from: string; to: string; dayKind: DayKind | null; leave: LeaveChoice | null; comp?: boolean; time?: string | null }
  | { kind: "submit"; id: string; submitted: boolean; seed: string }
  | { kind: "dayKind"; id: string; day: string; dayKind: DayKind | null }
  | { kind: "dayIdea"; id: string; day: string; idea: string | null }
  | { kind: "budget"; id: string; budget: BudgetData | null }
  | { kind: "review"; id: string; day: string; review: ReviewData | null }
  | { kind: "remove"; id: string };

const isSubmitted = (p: SoloPlan) => p.submitted ?? p.done ?? false;

function wishMatches(p: SoloPlan): string[] {
  if (!isSubmitted(p) || !p.partnerWishes) return [];
  const other = new Set(p.partnerWishes);
  return p.wishes.filter((d) => other.has(d)).sort();
}

/** Shared days: hearts and, M20, events from the calendar (the test partner agreed at once). */
function soloMatches(p: SoloPlan): string[] {
  return [...new Set([...wishMatches(p), ...(p.direct ?? []).filter((d) => p.kinds?.[d])])].sort();
}

/** Kinds only for days that are still shared, ideas only for days with a kind. */
function pruned(p: SoloPlan): SoloPlan {
  const shared = new Set(soloMatches(p));
  const kinds = Object.fromEntries(Object.entries(p.kinds ?? {}).filter(([d]) => shared.has(d)));
  const ideas = Object.fromEntries(Object.entries(p.ideas ?? {}).filter(([d]) => d in kinds));
  const reviews = Object.fromEntries(Object.entries(p.reviews ?? {}).filter(([d]) => d in kinds));
  const times = Object.fromEntries(Object.entries(p.times ?? {}).filter(([d]) => d in kinds));
  return { ...p, kinds, ideas, reviews, times };
}

export const EMPTY: SoloVacation = { trialStart: null, plans: [] };

export function soloTrialEnds(v: SoloVacation): number | null {
  return v.trialStart === null ? null : v.trialStart + SOLO_TRIAL_DAYS * DAY;
}

export function soloLocked(v: SoloVacation, now: number): boolean {
  const end = soloTrialEnds(v);
  return end !== null && now >= end;
}

/** Small deterministic random numbers from a text seed. */
function rng(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** The test partner's wishes: about half of the own wishes plus one week of its own. */
export function partnerWishes(mine: string[], from: string, to: string, seed: string): string[] {
  const r = rng(seed);
  const kept = mine.filter(() => r() < 0.6);
  // Always some overlap, so the solo plan shows at least one heart.
  if (kept.length === 0 && mine.length > 0) kept.push(mine[Math.floor(r() * mine.length)]!);
  const out = new Set(kept);
  const start = `${from}-01`;
  const span = monthsBetween(from, to) * 30;
  let d = addDays(start, Math.floor(r() * Math.max(1, span - 14)));
  while (weekday(d) !== 1) d = addDays(d, 1); // a Monday
  for (let i = 0; i < 7; i++) {
    const day = addDays(d, i);
    if (day.slice(0, 7) <= to) out.add(day);
  }
  return [...out].sort();
}

/** M20: the calendar always reaches MAIN_AHEAD_MONTHS beyond the current month. */
export function extendMain(v: SoloVacation, month: string): SoloVacation {
  const reach = addMonths(month, MAIN_AHEAD_MONTHS);
  if (!v.plans.some((p) => p.main && p.to < reach)) return v;
  return { ...v, plans: v.plans.map((p) => (p.main && p.to < reach ? { ...p, to: reach } : p)) };
}

/** M20: plans from before become the calendar: the latest one. */
export function withMain(v: SoloVacation): SoloVacation {
  if (v.plans.length === 0 || v.plans.some((p) => p.main)) return v;
  const latest = [...v.plans].sort((x, y) => y.to.localeCompare(x.to) || y.createdAt - x.createdAt)[0]!;
  return { ...v, plans: v.plans.map((p) => (p === latest ? { ...p, main: true } : p)) };
}

export function soloVacationReduce(v: SoloVacation, a: SoloVacationAction, now: number): SoloVacation {
  const map = (fn: (p: SoloPlan) => SoloPlan | null) => ({
    ...v,
    plans: v.plans.map((p) => (p.id === ("id" in a ? a.id : "") ? fn(p) : p)).filter((p): p is SoloPlan => p !== null),
  });
  switch (a.kind) {
    case "create": {
      if (!validMonth(a.from) || !validMonth(a.to) || a.from > a.to || monthsBetween(a.from, a.to) > MAX_PLAN_MONTHS) return v;
      const last = [...v.plans].sort((x, y) => y.createdAt - x.createdAt)[0];
      const plan: SoloPlan = {
        id: a.id,
        from: a.from,
        to: a.to,
        createdAt: now,
        settings: last?.settings ?? null,
        quota: null,
        wishes: [],
        submitted: false,
        partnerWishes: null,
        kinds: {},
        seed: a.seed,
      };
      return { trialStart: v.trialStart ?? now, plans: [...v.plans, plan] };
    }
    case "main": {
      const has = withMain(v);
      if (has.plans.some((p) => p.main)) return has;
      const last = [...v.plans].sort((x, y) => y.createdAt - x.createdAt)[0];
      const plan: SoloPlan = {
        id: a.id,
        from: a.month,
        to: addMonths(a.month, MAIN_AHEAD_MONTHS),
        createdAt: now,
        settings: last?.settings ?? null,
        quota: null,
        wishes: [],
        submitted: false,
        partnerWishes: null,
        kinds: {},
        seed: a.seed,
        main: true,
      };
      return { trialStart: v.trialStart ?? now, plans: [...v.plans, plan] };
    }
    case "mine":
      return map((p) => {
        if (a.patch.wishes && !validDays(a.patch.wishes, p.from, p.to)) return p;
        if (a.patch.halves && !validDays(a.patch.halves, p.from, p.to)) return p;
        const wishes = a.patch.wishes ? [...a.patch.wishes].sort() : p.wishes;
        const whole = new Set(wishes);
        const halves = (a.patch.halves ?? p.halves ?? []).filter((d) => !whole.has(d)).sort();
        const off = new Set([...wishes, ...halves]);
        return pruned({
          ...p,
          ...("settings" in a.patch ? { settings: a.patch.settings ?? null } : {}),
          ...("quota" in a.patch ? { quota: a.patch.quota ?? null } : {}),
          wishes,
          halves,
          comp: (p.comp ?? []).filter((d) => off.has(d)),
        });
      });
    case "event":
      return map((p) => {
        const days = eventDays(a.from, a.to, p.from, p.to);
        if (!days) return p;
        const kinds = { ...(p.kinds ?? {}) };
        const ideas = { ...(p.ideas ?? {}) };
        const reviews = { ...(p.reviews ?? {}) };
        const hearts = new Set(wishMatches(p));
        const direct = new Set(p.direct ?? []);
        const times = { ...(p.times ?? {}) };
        if (a.time !== undefined) {
          if (a.time && a.dayKind !== null && isTime(a.time)) times[days[0]!] = a.time;
          else delete times[days[0]!];
        }
        for (const d of days) {
          if (kinds[d] !== a.dayKind) {
            delete ideas[d];
            delete reviews[d];
          }
          if (a.dayKind === null) {
            delete kinds[d];
            direct.delete(d);
          } else {
            kinds[d] = a.dayKind;
            if (!hearts.has(d)) direct.add(d);
          }
        }
        let wishes = p.wishes;
        let halves = p.halves ?? [];
        let comp = p.comp ?? [];
        if (a.leave !== null) {
          const set = new Set(days);
          wishes = wishes.filter((d) => !set.has(d));
          halves = halves.filter((d) => !set.has(d));
          if (a.leave === "full") wishes = [...wishes, ...days];
          if (a.leave === "half") halves = [...halves, ...days];
          comp = comp.filter((d) => !set.has(d));
          if (a.comp && a.leave !== "none") comp = [...comp, ...days];
        }
        return pruned({ ...p, kinds, ideas, reviews, times, direct: [...direct].sort(), wishes: wishes.sort(), halves: halves.sort(), comp: comp.sort() });
      });
    case "submit":
      return map((p) => {
        // The test partner submits once, with days that overlap the own ones.
        const partner = a.submitted && p.partnerWishes === null ? partnerWishes(p.wishes, p.from, p.to, `${a.seed}:${p.id}`) : p.partnerWishes;
        return pruned({ ...p, submitted: a.submitted, done: undefined, partnerWishes: partner });
      });
    case "dayKind":
      return map((p) => {
        if (!soloMatches(p).includes(a.day)) return p;
        const kinds = { ...(p.kinds ?? {}) };
        const ideas = { ...(p.ideas ?? {}) };
        // Another kind, another kind of idea: the plan of the day and its reviews go.
        const reviews = { ...(p.reviews ?? {}) };
        if (kinds[a.day] !== a.dayKind) {
          delete ideas[a.day];
          delete reviews[a.day];
        }
        if (a.dayKind === null) delete kinds[a.day];
        else kinds[a.day] = a.dayKind;
        return { ...p, kinds, ideas, reviews };
      });
    case "dayIdea":
      return map((p) => {
        if (!soloMatches(p).includes(a.day) || !p.kinds?.[a.day]) return p;
        const ideas = { ...(p.ideas ?? {}) };
        if (a.idea === null) delete ideas[a.day];
        else ideas[a.day] = a.idea;
        return { ...p, ideas };
      });
    case "budget":
      return map((p) => ({ ...p, budget: a.budget }));
    case "review":
      return map((p) => {
        if (!p.kinds?.[a.day]) return p;
        const reviews = { ...(p.reviews ?? {}) };
        if (a.review === null) delete reviews[a.day];
        else reviews[a.day] = { rating: a.review.rating, note: a.review.note.trim() };
        return { ...p, reviews };
      });
    case "remove":
      return map(() => null);
  }
}

export function soloViews(v: SoloVacation): VacationPlanView[] {
  return [...v.plans]
    .sort((a, b) => Number(Boolean(b.main)) - Number(Boolean(a.main)) || a.from.localeCompare(b.from) || a.createdAt - b.createdAt)
    .map((raw) => {
      const p = pruned(raw);
      const partnerIn = p.partnerWishes !== null;
      return {
        id: p.id,
        from: p.from,
        to: p.to,
        createdByMe: true,
        main: Boolean(p.main),
        me: { settings: p.settings, quota: p.quota, wishes: p.wishes, halves: p.halves ?? [], comp: p.comp ?? [], submitted: isSubmitted(p) },
        partner: {
          submitted: partnerIn,
          settings: partnerIn ? p.settings : null,
          wishes: partnerIn ? p.partnerWishes : null,
          // The test partner takes days off for trips and outings, not for an evening.
          free: (p.direct ?? []).filter((d) => p.kinds?.[d] && p.kinds[d] !== "date"),
        },
        matches: soloMatches(p),
        kinds: Object.entries(p.kinds ?? {})
          .map(([day, kind]) => ({
            day,
            kind,
            byMe: true,
            agreed: true,
            ...(p.direct?.includes(day) ? { direct: true } : {}),
            ...(p.times?.[day] ? { time: p.times[day] } : {}),
            ...(p.ideas?.[day] ? { idea: { id: p.ideas[day], byMe: true, agreed: true } } : {}),
          }))
          .sort((x, y) => x.day.localeCompare(y.day)),
        budget: budgetView(p.budget ?? null, partnerIn ? testPartnerBudget(`${p.seed ?? ""}:${p.id}`) : null),
        reviews: Object.entries(p.reviews ?? {})
          .sort(([x], [y]) => x.localeCompare(y))
          .map(([day, mine]) => ({ day, mine, partnerAnswered: true, partner: testPartnerReview(`${p.seed ?? ""}:${p.id}`, day) })),
      };
    });
}

/** The test partner shares a budget of 200, 400 or 600 euros (M17c). */
export function testPartnerBudget(seed: string): BudgetData {
  return { amount: [200, 400, 600][hash(`${seed}:budget`) % 3]!, shared: true };
}

/** The test partner liked the day, mostly; never "not again", so nothing is hidden by surprise. */
export function testPartnerReview(seed: string, day: string): ReviewData {
  return { rating: hash(`${seed}:review:${day}`) % 3 === 0 ? "ok" : "good", note: "" };
}
