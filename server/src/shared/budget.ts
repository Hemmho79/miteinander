// Budget per plan (F-99, M17c). Each person names an amount for the whole plan. Private by
// default: the lower amount applies to suggestions, shown with the note that the lower one of
// both applies. Only when both tick "shared budget" and named an amount do they become one pot,
// with both shares visible. Nobody sees the other amount before. Estimates only: no spending
// is recorded and nobody settles up (E-02).
import type { Budget } from "./ideas.js";

/** Rough cost of one idea for two people and one day, in euros (hypothesis of 8 Dec 2026). */
export const PRICE: Readonly<Record<Budget, readonly [number, number]>> = { 0: [0, 0], 1: [0, 40], 2: [40, 100], 3: [100, 250] };
export const BUDGET_MAX = 100_000;

export interface BudgetData {
  amount: number;
  shared: boolean;
}

export type BudgetMode = "none" | "mine" | "lower" | "pot";

export interface BudgetView {
  /** The own entry; null: none. */
  mine: BudgetData | null;
  /**
   * none: no own amount; mine: only the own amount is known (the other person named none, or
   * it stays private); lower: both named one, the lower applies; pot: both share, amounts add up.
   */
  mode: BudgetMode;
  /** The amount that applies, as far as this person may see it. */
  applies: number | null;
  /** Only in "pot": both shares. */
  pot: { total: number; mine: number; partner: number } | null;
}

export function validBudget(v: unknown): v is BudgetData {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => k !== "amount" && k !== "shared")) return false;
  return Number.isInteger(o["amount"]) && (o["amount"] as number) >= 0 && (o["amount"] as number) <= BUDGET_MAX && typeof o["shared"] === "boolean";
}

/**
 * What one person sees. `effective` is what applies to suggestions for the couple; it may differ
 * from what a person sees (one amount only: it applies, but the other person does not see it).
 */
export function budgetView(mine: BudgetData | null, theirs: BudgetData | null): BudgetView {
  if (!mine) return { mine: null, mode: "none", applies: null, pot: null };
  if (!theirs) return { mine, mode: "mine", applies: mine.amount, pot: null };
  if (mine.shared && theirs.shared) return { mine, mode: "pot", applies: mine.amount + theirs.amount, pot: { total: mine.amount + theirs.amount, mine: mine.amount, partner: theirs.amount } };
  return { mine, mode: "lower", applies: Math.min(mine.amount, theirs.amount), pot: null };
}

/** The amount that applies for the couple (server side, for the idea filter). */
export function effectiveBudget(a: BudgetData | null, b: BudgetData | null): number | null {
  if (a && b) return a.shared && b.shared ? a.amount + b.amount : Math.min(a.amount, b.amount);
  return a?.amount ?? b?.amount ?? null;
}

/** Estimated range of planned ideas. */
export function estimate(levels: readonly Budget[]): [number, number] {
  return levels.reduce<[number, number]>(([lo, hi], l) => [lo + PRICE[l][0], hi + PRICE[l][1]], [0, 0]);
}

/** What is left per open day (heart days with a kind but no idea yet), from the middle of the estimate. */
export function restPerDay(applies: number, planned: readonly Budget[], openDays: number): number {
  const [lo, hi] = estimate(planned);
  return Math.max(0, applies - (lo + hi) / 2) / Math.max(1, openDays);
}

/** The most expensive price level that may still fit a day. */
export function maxLevel(rest: number): Budget {
  return rest >= PRICE[3][0] ? 3 : rest >= PRICE[2][0] ? 2 : rest > 0 ? 1 : 0;
}
