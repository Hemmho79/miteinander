// Couple time planner (M29, F-22): each person marks the own free times of a typical week, in
// three parts of the day; with alternating weeks (for example care arrangements) two patterns.
// Only times, never who or why: no data about children or anyone else (F-22, E-12).
import { addDays, daysBetween } from "./logic.js";

export const PARTS = ["morning", "afternoon", "evening"] as const;
export type Part = (typeof PARTS)[number];
export const SLOTS = 21; // 7 weekdays (Monday first) x 3 parts

export interface CouplePattern {
  /** Free slots of week A, index weekday * 3 + part. */
  a: boolean[];
  /** With alternating weeks: week B, and the Monday of a week A. */
  b?: boolean[];
  anchor?: string;
}

const slots = (v: unknown): v is boolean[] => Array.isArray(v) && v.length === SLOTS && v.every((x) => typeof x === "boolean");

/** Accepts exactly these fields; anything else (names, ages, notes) is refused, not dropped. */
export function validPattern(v: unknown): CouplePattern | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!["a", "b", "anchor"].includes(k)) return null;
  if (!slots(o["a"])) return null;
  if (o["b"] === undefined && o["anchor"] === undefined) return { a: o["a"] };
  if (!slots(o["b"]) || typeof o["anchor"] !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o["anchor"])) return null;
  const d = new Date(`${o["anchor"]}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.getUTCDay() !== 1 || d.toISOString().slice(0, 10) !== o["anchor"]) return null;
  return { a: o["a"], b: o["b"], anchor: o["anchor"] };
}

/** Monday = 0 … Sunday = 6. */
export function weekday(date: string): number {
  return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
}

/** The free parts of a date under a pattern. */
export function freeOn(p: CouplePattern, date: string): Part[] {
  let week = p.a;
  if (p.b && p.anchor) {
    const weeks = Math.floor(daysBetween(p.anchor, date) / 7);
    if (((weeks % 2) + 2) % 2 === 1) week = p.b;
  }
  const w = weekday(date);
  return PARTS.filter((_, i) => week[w * 3 + i]);
}

/** Times both are free in the coming days (from `today`, `days` long). */
export function overlap(x: CouplePattern, y: CouplePattern, today: string, days = 14): { date: string; parts: Part[] }[] {
  const out: { date: string; parts: Part[] }[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    const mine = freeOn(x, date);
    const parts = freeOn(y, date).filter((p) => mine.includes(p));
    if (parts.length) out.push({ date, parts });
  }
  return out;
}
