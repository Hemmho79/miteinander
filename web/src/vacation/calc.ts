// Counting vacation days and finding bridge days (F-88.8). Pure functions, no I/O.
import { addDays, holidaysBetween, parse, weekday, type Region } from "../../../server/src/shared/holidays";
import { leaveCandidates, type DayKindView } from "../../../server/src/shared/vacation";

export interface WorkSettings {
  region: Region;
  /** Working weekdays, 0 = Sunday … 6 = Saturday. */
  workdays: number[];
  /** Count 24 and 31 December as half a day each, together one day. */
  halfDays: boolean;
}

export const FIVE_DAYS = [1, 2, 3, 4, 5];
export const SIX_DAYS = [1, 2, 3, 4, 5, 6];

/** Every day from `from` to `to`, both included. */
export function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function monthStart(month: string): string {
  return `${month}-01`;
}

export function monthEnd(month: string): string {
  const d = parse(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return addDays(d.toISOString().slice(0, 10), -1);
}

/** What one day of leave costs: 0 on days off, 0.5 on 24/31 Dec with the option, else 1. */
export function costOf(day: string, s: WorkSettings, holidays: Set<string>): number {
  if (!s.workdays.includes(weekday(day)) || holidays.has(day)) return 0;
  if (s.halfDays && (day.endsWith("-12-24") || day.endsWith("-12-31"))) return 0.5;
  return 1;
}

/** Leave days needed for a set of days. */
export function leaveDays(selected: Iterable<string>, s: WorkSettings): number {
  const list = [...selected].sort();
  if (list.length === 0) return 0;
  const hol = new Set(holidaysBetween([s.region], list[0]!, list[list.length - 1]!).keys());
  return list.reduce((sum, d) => sum + costOf(d, s, hol), 0);
}

/**
 * M20 (F-101): the own leave already planned: whole days off (an agreed date night on a shared
 * day costs nothing, F-91) and half days off. Days off without leave (overtime) cost nothing.
 */
export function plannedLeave(wishes: string[], halves: string[], kinds: DayKindView[], s: WorkSettings, comp: string[] = []): number {
  const free = new Set(comp);
  const whole = leaveDays(leaveCandidates(wishes, kinds).filter((d) => !free.has(d)), s);
  const list = halves.filter((d) => !free.has(d)).sort();
  if (list.length === 0) return whole;
  const hol = new Set(holidaysBetween([s.region], list[0]!, list[list.length - 1]!).keys());
  return whole + list.reduce((sum, d) => sum + costOf(d, s, hol) * 0.5, 0);
}

/** Consecutive days grouped into ranges. */
export function ranges(selected: Iterable<string>): { from: string; to: string }[] {
  const list = [...new Set(selected)].sort();
  const out: { from: string; to: string }[] = [];
  for (const d of list) {
    const last = out[out.length - 1];
    if (last && addDays(last.to, 1) === d) last.to = d;
    else out.push({ from: d, to: d });
  }
  return out;
}

export interface Bridge {
  /** Days to take off. */
  leave: string[];
  /** The whole free stretch, weekends and holidays included. */
  from: string;
  to: string;
  free: number;
  cost: number;
}

/**
 * Bridge day suggestions: up to `maxLeave` working days between two free stretches, at least one
 * of them touching a holiday on a working day. Sorted by date.
 */
export function bridges(s: WorkSettings, from: string, to: string, maxLeave = 4): Bridge[] {
  const pad = 10; // look a little past the range so stretches at its edges are whole
  const all = days(addDays(from, -pad), addDays(to, pad));
  const hol = new Set(holidaysBetween([s.region], all[0]!, all[all.length - 1]!).keys());
  const off = (d: string) => costOf(d, s, hol) === 0;
  const holidayOnWorkday = (d: string) => hol.has(d) && s.workdays.includes(weekday(d));
  const out: Bridge[] = [];
  for (let i = 1; i < all.length; i++) {
    // A gap of working days starts right after a free day.
    if (!off(all[i - 1]!) || off(all[i]!)) continue;
    let j = i;
    while (j < all.length && !off(all[j]!)) j++;
    const gap = all.slice(i, j);
    if (j >= all.length || gap.length > maxLeave) continue;
    // Free stretches on both sides.
    let a = i - 1;
    while (a > 0 && off(all[a - 1]!)) a--;
    let b = j;
    while (b < all.length - 1 && off(all[b + 1]!)) b++;
    const stretch = all.slice(a, b + 1);
    if (!stretch.some(holidayOnWorkday)) continue;
    const cost = gap.reduce((sum, d) => sum + costOf(d, s, hol), 0);
    if (stretch.length < cost * 2 + 1) continue; // not worth calling a bridge
    if (gap[0]! < from || gap[gap.length - 1]! > to) continue;
    out.push({ leave: gap, from: stretch[0]!, to: stretch[stretch.length - 1]!, free: stretch.length, cost });
  }
  return out;
}
