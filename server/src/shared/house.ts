// Household estimate (M26, F-103): shared definitions for server and app.
export const HOUSE_TASKS = [
  "cleaning",
  "laundry",
  "dishes",
  "cooking",
  "groceries",
  "supplies",
  "bins",
  "repairs",
  "paperwork",
  "finances",
  "appointments",
  "birthdays",
  "family",
  "plans",
  "care",
  "noticing",
] as const;
export type HouseTask = (typeof HOUSE_TASKS)[number];

/** Who does it, from the answering person's view. "none": not ours / does not apply. */
export const HOUSE_WHO = ["me", "ratherMe", "both", "ratherYou", "you", "none"] as const;
export type HouseWho = (typeof HOUSE_WHO)[number];
export const HOUSE_FEEL = ["good", "ok", "heavy"] as const;
export type HouseFeel = (typeof HOUSE_FEEL)[number];

export interface HouseAssessment {
  who: HouseWho;
  feel: HouseFeel | null;
}

export const OWN_TASK_MAX = 80;
export const OWN_TASKS_MAX = 10;

/** The other person's view in my words: their "me" is my "you". */
export function mirror(who: HouseWho): HouseWho {
  const m: Record<HouseWho, HouseWho> = { me: "you", ratherMe: "ratherYou", both: "both", ratherYou: "ratherMe", you: "me", none: "none" };
  return m[who];
}

const POS: Record<HouseWho, number | null> = { me: -2, ratherMe: -1, both: 0, ratherYou: 1, you: 2, none: null };

/** How far two views (both in my words) lie apart, 0 to 4; null if one says "does not apply". */
export function gap(a: HouseWho, b: HouseWho): number | null {
  const x = POS[a];
  const y = POS[b];
  return x === null || y === null ? null : Math.abs(x - y);
}

/** Indexes of tasks worth talking about: big gaps first, then where someone feels it is heavy. At most `n`. */
export function talkAbout(mine: readonly HouseAssessment[], partner: readonly HouseAssessment[], n = 3): number[] {
  const scored = mine.map((m, i) => {
    const p = partner[i]!;
    const g = gap(m.who, p.who) ?? 0;
    const heavy = (m.feel === "heavy" ? 1 : 0) + (p.feel === "heavy" ? 1 : 0);
    return { i, score: g * 2 + heavy, g, heavy };
  });
  return scored
    .filter((s) => s.g >= 2 || s.heavy > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, n)
    .map((s) => s.i);
}
