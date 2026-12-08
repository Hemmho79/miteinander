// Solo vacation planning with the test partner (F-03, F-88.8): everything stays on the device.
// The test partner marks wishes when the person is done (some overlap, some not), so the reveal
// can be tried out, and agrees to every proposal at once.
import { addDays, weekday } from "../../../server/src/shared/holidays";
import { MAX_PLAN_MONTHS, monthsBetween, validDays, validMonth, type Quota, type VacationPlanView, type WorkSettingsData } from "../../../server/src/shared/vacation";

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
  done: boolean;
  partnerWishes: string[] | null;
  proposal: string[] | null;
  proposalVersion: number;
  confirmed: string[] | null;
  /** M15 (F-91): missing in plans stored before rounds existed, then round 1. */
  round?: number;
  /** The current proposal is confirmed (the test partner always agrees). */
  acked?: boolean;
  /** Days confirmed in earlier rounds (F-91). */
  base?: string[];
}

export type SoloVacationAction =
  | { kind: "create"; from: string; to: string; id: string; seed: string }
  | { kind: "mine"; id: string; patch: { settings?: WorkSettingsData | null; quota?: Quota | null; wishes?: string[] } }
  | { kind: "done"; id: string; done: boolean; seed: string }
  | { kind: "propose"; id: string; days: string[] }
  | { kind: "accept"; id: string }
  | { kind: "round"; id: string }
  | { kind: "remove"; id: string };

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
  // Always some overlap, so the solo reveal has a proposal to confirm.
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
        done: false,
        partnerWishes: null,
        proposal: null,
        proposalVersion: 0,
        confirmed: null,
      };
      return { trialStart: v.trialStart ?? now, plans: [...v.plans, plan] };
    }
    case "mine":
      return map((p) => {
        if (a.patch.wishes && (p.partnerWishes !== null || !validDays(a.patch.wishes, p.from, p.to))) return p;
        return {
          ...p,
          ...("settings" in a.patch ? { settings: a.patch.settings ?? null } : {}),
          ...("quota" in a.patch ? { quota: a.patch.quota ?? null } : {}),
          ...(a.patch.wishes ? { wishes: [...a.patch.wishes].sort() } : {}),
        };
      });
    case "done":
      return map((p) => {
        if (p.partnerWishes !== null) return p;
        if (!a.done) return { ...p, done: false };
        // The test partner is always done: reveal at once.
        const partner = partnerWishes(p.wishes, p.from, p.to, `${a.seed}:${p.id}`);
        const proposal = p.wishes.filter((d) => partner.includes(d) && !(p.base ?? []).includes(d));
        return { ...p, done: true, partnerWishes: partner, proposal, proposalVersion: 1, acked: false };
      });
    case "propose":
      return map((p) => (p.partnerWishes === null || !validDays(a.days, p.from, p.to) ? p : { ...p, proposal: [...a.days].sort(), proposalVersion: p.proposalVersion + 1, acked: false }));
    case "accept":
      // The test partner agrees to everything (F-03), so the own confirmation completes it. Each
      // round adds to the days of earlier rounds (F-91) and may still drop its own.
      return map((p) => (p.proposal === null ? p : { ...p, confirmed: [...new Set([...(p.base ?? []), ...p.proposal])].sort(), acked: true }));
    case "round":
      return map((p) =>
        !isAcked(p) ? p : { ...p, round: (p.round ?? 1) + 1, base: p.confirmed ?? [], wishes: [], done: false, partnerWishes: null, proposal: null, proposalVersion: 0, acked: false },
      );
    case "remove":
      return map(() => null);
  }
}

/** Plans stored before M15 have no "acked": then the confirmed days equal the proposal. */
function isAcked(p: SoloPlan): boolean {
  if (p.acked !== undefined) return p.acked;
  return p.confirmed !== null && p.proposal !== null && p.confirmed.join() === p.proposal.join();
}

export function soloViews(v: SoloVacation): VacationPlanView[] {
  return [...v.plans]
    .sort((a, b) => a.from.localeCompare(b.from) || a.createdAt - b.createdAt)
    .map((p) => {
      const revealed = p.partnerWishes !== null;
      const confirmedCurrent = isAcked(p);
      return {
        id: p.id,
        from: p.from,
        to: p.to,
        createdByMe: true,
        phase: revealed ? "revealed" : "marking",
        me: { settings: p.settings, quota: p.quota, wishes: p.wishes, done: p.done, acked: confirmedCurrent },
        partner: { done: true, settings: revealed ? p.settings : null, wishes: p.partnerWishes, acked: revealed },
        proposal: p.proposal,
        proposalVersion: p.proposalVersion,
        confirmed: p.confirmed,
        round: p.round ?? 1,
        earlier: p.base ?? [],
      };
    });
}
