// "Euer Jahr in Herzen" (M18c, F-94): numbers only, never content. Shared by server and app.
import type { DayKind } from "./vacation.js";

export interface YearStats {
  year: number;
  /** Days of the daily question both answered and saw revealed. */
  questions: number;
  /** Heart days of all vacation plans in this year. */
  hearts: number;
  /** Heart days with an agreed kind, per kind. */
  kinds: Record<DayKind, number>;
  /** The most frequent agreed kind; null without one or on a tie. */
  topKind: DayKind | null;
  /** M28: weekly check-ins both answered. */
  checkins: number;
  /** M28: own questions both answered. */
  ownQuestions: number;
  /** M28: household rounds both finished. */
  houseRounds: number;
}

/** Monthly review (M28, F-33): counts of a completed month, only what both did together. */
export interface MonthStats {
  /** "YYYY-MM" */
  month: string;
  questions: number;
  hearts: number;
  checkins: number;
  ownQuestions: number;
  houseRounds: number;
}

/** Completed months only: the current month opens on the first of the next one. */
export function monthDone(month: string, today: string): boolean {
  return month < today.slice(0, 7);
}

export function topKind(kinds: Record<DayKind, number>): DayKind | null {
  const sorted = (Object.entries(kinds) as [DayKind, number][]).sort((a, b) => b[1] - a[1]);
  const [first, second] = sorted;
  return first && first[1] > 0 && (!second || second[1] < first[1]) ? first[0] : null;
}

/** The current year counts from 1 December on (local date of the couple); past years always. */
export function yearOpen(year: number, today: string): boolean {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return year < y || (year === y && m === 12);
}
