// Shared types and checks for the vacation planning (F-88.8), used by server and app.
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

export type VacationPhase = "marking" | "revealed";

export interface VacationPlanView {
  id: string;
  from: string; // YYYY-MM
  to: string; // YYYY-MM
  createdByMe: boolean;
  phase: VacationPhase;
  me: { settings: WorkSettingsData | null; quota: Quota | null; wishes: string[]; done: boolean; acked: boolean };
  /** Settings and wishes of the other person only after the reveal (A-02 rule). */
  partner: { done: boolean; settings: WorkSettingsData | null; wishes: string[] | null; acked: boolean };
  /** After the reveal: the matches, or what one person changed them to. */
  proposal: string[] | null;
  /** Sent back with a confirmation, so a changed proposal is never confirmed by mistake. */
  proposalVersion: number;
  /** The shared plan: only what both confirmed (F-82), over all rounds. */
  confirmed: string[] | null;
  /** M15 (F-91): round of marking; after a confirmed plan both may plan more days. */
  round: number;
  /** F-91: days confirmed in earlier rounds; a round may change only its own days. */
  earlier: string[];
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
