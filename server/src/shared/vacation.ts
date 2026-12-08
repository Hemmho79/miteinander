// Shared types and checks for the vacation planning (F-88.8), used by server and app.
import type { BudgetView } from "./budget.js";
import { isRegion, type Region } from "./holidays.js";

export interface WorkSettingsData {
  region: Region;
  /** Working weekdays, 0 = Sunday … 6 = Saturday. */
  workdays: number[];
  /** 24 and 31 December count as half a day each. */
  halfDays: boolean;
}

/** Own leave quota for the period: never shown to the other person. */
export interface Quota {
  total: number;
  used: number;
}

/** F-91: what a shared day becomes. "date" is an evening and costs no leave. */
export type DayKind = "trip" | "outing" | "date";
export const DAY_KINDS: readonly DayKind[] = ["trip", "outing", "date"];

export function isDayKind(v: unknown): v is DayKind {
  return typeof v === "string" && (DAY_KINDS as readonly string[]).includes(v);
}

/** The kind of one shared day: proposed by one person, applies once the other agreed (F-82). */
export interface DayKindView {
  day: string;
  kind: DayKind;
  byMe: boolean;
  agreed: boolean;
  /** M17b (F-97): an idea as the plan of the day, once the kind is agreed; same rule (F-82). */
  idea?: DayIdeaView;
}

export interface DayIdeaView {
  /** A catalogue idea id or an own idea id ("own-…"). */
  id: string;
  byMe: boolean;
  agreed: boolean;
}

/** M17c (F-99): how a day went, one per person; the other person's only after both answered. */
export const RATINGS = ["good", "ok", "notAgain"] as const;
export type Rating = (typeof RATINGS)[number];
export const REVIEW_NOTE_MAX = 280;
export interface ReviewData {
  rating: Rating;
  note: string;
}
export interface DayReviewView {
  day: string;
  mine: ReviewData | null;
  partnerAnswered: boolean;
  partner: ReviewData | null;
}
export function validReview(v: unknown): v is ReviewData {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => k !== "rating" && k !== "note")) return false;
  return (RATINGS as readonly unknown[]).includes(o["rating"]) && typeof o["note"] === "string" && o["note"].length <= REVIEW_NOTE_MAX;
}

export interface VacationPlanView {
  id: string;
  from: string; // YYYY-MM
  to: string; // YYYY-MM
  createdByMe: boolean;
  /** F-91: the own days are visible to the other person from "submit" on, then live. */
  me: { settings: WorkSettingsData | null; quota: Quota | null; wishes: string[]; submitted: boolean };
  /** Settings and days of the other person only once they submitted (never the quota). */
  partner: { submitted: boolean; settings: WorkSettingsData | null; wishes: string[] | null };
  /** Days both submitted: the shared plan, without a further confirmation. */
  matches: string[];
  /** Kinds of shared days, only for current matches. */
  kinds: DayKindView[];
  /** M17c (F-99): the budget as this person may see it. */
  budget: BudgetView;
  /** M17c: reviews of past heart days with an agreed kind. */
  reviews: DayReviewView[];
}

/** Shared days that cost leave: an agreed date night is an evening (F-91). */
export function leaveCandidates(matches: string[], kinds: DayKindView[]): string[] {
  const evenings = new Set(kinds.filter((k) => k.agreed && k.kind === "date").map((k) => k.day));
  return matches.filter((d) => !evenings.has(d));
}

export const MAX_PLAN_MONTHS = 24;
export const MAX_DAYS = 800;

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function validMonth(v: unknown): v is string {
  return typeof v === "string" && MONTH.test(v);
}

export function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split("-").map(Number) as [number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number];
  return (ty - fy) * 12 + (tm - fm) + 1;
}

/** Valid, real calendar days inside the plan's months, without duplicates. */
export function validDays(v: unknown, from: string, to: string): v is string[] {
  if (!Array.isArray(v) || v.length > MAX_DAYS) return false;
  const seen = new Set<string>();
  for (const d of v) {
    if (typeof d !== "string" || !DAY.test(d) || seen.has(d)) return false;
    if (new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) !== d) return false;
    if (d.slice(0, 7) < from || d.slice(0, 7) > to) return false;
    seen.add(d);
  }
  return true;
}

export function validSettings(v: unknown): v is WorkSettingsData {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return (
    isRegion(s["region"]) &&
    Array.isArray(s["workdays"]) &&
    s["workdays"].length >= 1 &&
    s["workdays"].length <= 7 &&
    new Set(s["workdays"]).size === s["workdays"].length &&
    s["workdays"].every((d) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6) &&
    typeof s["halfDays"] === "boolean" &&
    Object.keys(s).length === 3
  );
}

export function validQuota(v: unknown): v is Quota {
  if (typeof v !== "object" || v === null) return false;
  const q = v as Record<string, unknown>;
  const ok = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 366 && Math.round(n * 2) === n * 2;
  return ok(q["total"]) && ok(q["used"]) && Object.keys(q).length === 2;
}
