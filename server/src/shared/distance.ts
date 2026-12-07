// Distance mode (M13, F-21): countdown to the next meeting, both time zones and shared time windows
// from each person's own reachable hours. Pure functions for server and app. No location: the
// distance is only a rough range the couple chooses together, and only if they want it.

export const DISTANCE_RANGES = ["under100", "100to500", "500to2000", "over2000"] as const;
export type DistanceRange = (typeof DISTANCE_RANGES)[number];

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function validTime(v: unknown): v is string {
  return typeof v === "string" && HHMM.test(v);
}

export function validDate(v: unknown): v is string {
  return typeof v === "string" && DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
}

export function validTimeZone(v: unknown): v is string {
  if (typeof v !== "string" || v.length < 2 || v.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(v)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: v });
    return true;
  } catch {
    return false;
  }
}

/** Offset of a time zone at an instant, in minutes (local minus UTC). */
function offsetMinutes(tz: string, at: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(at));
  const n = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const local = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return Math.round((local - Math.floor(at / 1000) * 1000) / 60_000);
}

/** The instant of a wall-clock time in a time zone. In a gap (spring forward) the later side. */
export function zonedToUtc(date: string, time: string, tz: string): number {
  const wall = Date.parse(`${date}T${time}:00Z`);
  let t = wall - offsetMinutes(tz, wall) * 60_000;
  t = wall - offsetMinutes(tz, t) * 60_000;
  return t;
}

/** Date (YYYY-MM-DD) in a time zone at an instant. */
export function dateIn(tz: string, at: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}

/** Wall-clock time (HH:MM) in a time zone at an instant. */
export function timeIn(tz: string, at: number): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));
}

function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

export interface Meeting {
  date: string;
  time?: string;
  /** Time zone the date and time are meant in (the proposer's). */
  tz: string;
}

/** Time left until the meeting; without a time the day starts at 00:00. */
export function countdown(m: Meeting, now: number): { past: boolean; today: boolean; days: number; hours: number } {
  const at = zonedToUtc(m.date, m.time ?? "00:00", m.tz);
  const todayThere = dateIn(m.tz, now);
  if (m.date < todayThere || (m.time && at <= now)) return { past: m.date < todayThere || at <= now, today: m.date === todayThere, days: 0, hours: 0 };
  if (m.date === todayThere) return { past: false, today: true, days: 0, hours: m.time ? Math.floor((at - now) / 3_600_000) : 0 };
  const left = at - now;
  // Whole calendar days in the meeting's zone, so "in 1 day" means tomorrow there.
  const days = Math.round((Date.parse(`${m.date}T00:00:00Z`) - Date.parse(`${todayThere}T00:00:00Z`)) / DAY_MS);
  return { past: false, today: false, days, hours: Math.max(0, Math.floor((left % DAY_MS) / 3_600_000)) };
}

export interface Reach {
  tz: string;
  from: string;
  to: string;
}

/** A person's reachable hours as instants, for the local days around `now`. Past midnight is fine. */
function intervals(r: Reach, now: number): [number, number][] {
  const today = dateIn(r.tz, now);
  const out: [number, number][] = [];
  for (let d = -1; d <= 2; d++) {
    const day = addDays(today, d);
    const start = zonedToUtc(day, r.from, r.tz);
    const end = zonedToUtc(r.to <= r.from ? addDays(day, 1) : day, r.to, r.tz);
    if (end > start) out.push([start, end]);
  }
  return out;
}

/**
 * Times in the next `span` (default 24 hours) when both are reachable, earliest first, at least
 * 15 minutes long. Each person enters their own hours in their own time zone.
 */
export function sharedWindows(a: Reach, b: Reach, now: number, span = DAY_MS): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const limit = now + span;
  for (const [s1, e1] of intervals(a, now)) {
    for (const [s2, e2] of intervals(b, now)) {
      const start = Math.max(s1, s2, now);
      const end = Math.min(e1, e2, limit);
      if (end - start >= 15 * 60_000) out.push({ start, end });
    }
  }
  out.sort((x, y) => x.start - y.start);
  // Merge touching windows (e.g. from overlapping day ranges).
  const merged: { start: number; end: number }[] = [];
  for (const w of out) {
    const last = merged[merged.length - 1];
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else merged.push({ ...w });
  }
  return merged;
}

/** Hours between two time zones right now (b minus a), e.g. 6 or -5.5. */
export function hourDifference(a: string, b: string, now: number): number {
  return (offsetMinutes(b, now) - offsetMinutes(a, now)) / 60;
}
