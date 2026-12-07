// Public holidays for Germany, Austria and Switzerland, computed on the device from rules
// (F-88.8, A-25): no request to anyone. Only holidays of a whole state or canton count;
// local ones (e.g. Augsburg's Friedensfest, single Swiss districts) are left out and the app
// says so. Checked against the OpenHolidays data in holidays.test.ts. Without guarantee.

export type Country = "DE" | "AT" | "CH";

/** "DE" alone means nationwide holidays only ("bundesweit"). */
export type Region = string;

export const SUBDIVISIONS: Record<Country, string[]> = {
  DE: ["BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV", "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH"],
  AT: ["BL", "KÄ", "NÖ", "OÖ", "SB", "SM", "TI", "VA", "WI"],
  CH: ["AG", "AI", "AR", "BE", "BL", "BS", "FR", "GE", "GL", "GR", "JU", "LU", "NE", "NW", "OW", "SG", "SH", "SO", "SZ", "TG", "TI", "UR", "VD", "VS", "ZG", "ZH"],
};

export const COUNTRIES: Country[] = ["DE", "AT", "CH"];

export function isRegion(v: unknown): v is Region {
  if (typeof v !== "string") return false;
  const [c, s, ...rest] = v.split("-");
  if (rest.length || !COUNTRIES.includes(c as Country)) return false;
  return s === undefined || SUBDIVISIONS[c as Country].includes(s);
}

export function countryOf(region: Region): Country {
  return region.slice(0, 2) as Country;
}

// ---------- dates as "YYYY-MM-DD" in UTC, so no time zone can shift a day ----------

const DAY = 86_400_000;
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const parse = (s: string) => new Date(`${s}T00:00:00Z`);
export const addDays = (s: string, n: number) => iso(new Date(parse(s).getTime() + n * DAY));
/** 0 = Sunday … 6 = Saturday. */
export const weekday = (s: string) => parse(s).getUTCDay();
const ymd = (y: number, m: number, d: number) => iso(new Date(Date.UTC(y, m - 1, d)));

/** Easter Sunday (Gregorian, anonymous algorithm). */
export function easter(y: number): string {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(y, month, day);
}

/** The n-th given weekday of a month (n = 1 …). */
function nthWeekday(y: number, m: number, wd: number, n: number): string {
  const first = ymd(y, m, 1);
  return addDays(first, ((wd - weekday(first) + 7) % 7) + (n - 1) * 7);
}

type DateRule = (y: number) => string | null;
const fixed = (m: number, d: number): DateRule => (y) => ymd(y, m, d);
const fromEaster = (n: number): DateRule => (y) => addDays(easter(y), n);
const once = (date: string): DateRule => (y) => (date.startsWith(`${y}-`) ? date : null);

interface Rule {
  /** i18n key under vacation.holiday. */
  id: string;
  date: DateRule;
  /** Whole subdivisions; "*" = the whole country. */
  where: Partial<Record<Country, "*" | string[]>>;
}

const ALL = "*" as const;

const RULES: Rule[] = [
  { id: "newYear", date: fixed(1, 1), where: { DE: ALL, AT: ALL, CH: ALL } },
  { id: "berchtold", date: fixed(1, 2), where: { CH: ["BE", "GL", "JU", "LU", "NW", "OW", "SG", "SH", "SO", "TG", "VD", "VS", "ZG", "ZH"] } },
  { id: "epiphany", date: fixed(1, 6), where: { DE: ["BW", "BY", "ST"], AT: ALL, CH: ["SZ", "TI", "UR"] } },
  { id: "republicNE", date: fixed(3, 1), where: { CH: ["NE"] } },
  { id: "womensDay", date: fixed(3, 8), where: { DE: ["BE", "MV"] } },
  { id: "joseph", date: fixed(3, 19), where: { CH: ["NW", "SZ", "TI", "UR", "VS"] } },
  {
    id: "goodFriday",
    date: fromEaster(-2),
    where: { DE: ALL, CH: ["AG", "AI", "AR", "BE", "BL", "BS", "FR", "GE", "GL", "GR", "JU", "LU", "NE", "NW", "OW", "SG", "SH", "SO", "SZ", "TG", "UR", "VD", "ZG", "ZH"] },
  },
  { id: "easterSunday", date: fromEaster(0), where: { DE: ["BB"] } },
  {
    id: "easterMonday",
    date: fromEaster(1),
    where: { DE: ALL, AT: ALL, CH: ["AI", "AR", "BE", "BL", "BS", "FR", "GE", "GL", "GR", "JU", "LU", "NE", "NW", "OW", "SG", "SH", "SO", "SZ", "TG", "TI", "UR", "VD", "VS", "ZG", "ZH"] },
  },
  {
    // First Thursday in April, a week later if that falls in Holy Week.
    id: "naefels",
    date: (y) => {
      const d = nthWeekday(y, 4, 4, 1);
      const e = easter(y);
      return d >= addDays(e, -6) && d <= e ? addDays(d, 7) : d;
    },
    where: { CH: ["GL"] },
  },
  { id: "labourDay", date: fixed(5, 1), where: { DE: ALL, AT: ALL, CH: ["AG", "BL", "BS", "JU", "NE", "SH", "TG", "TI", "ZH"] } },
  { id: "ascension", date: fromEaster(39), where: { DE: ALL, AT: ALL, CH: ALL } },
  { id: "whitSunday", date: fromEaster(49), where: { DE: ["BB"] } },
  {
    id: "whitMonday",
    date: fromEaster(50),
    where: { DE: ALL, AT: ALL, CH: ["AI", "AR", "BE", "BL", "BS", "FR", "GE", "GL", "GR", "JU", "LU", "NE", "NW", "OW", "SG", "SH", "SO", "SZ", "TG", "TI", "UR", "VD", "VS", "ZG", "ZH"] },
  },
  { id: "corpusChristi", date: fromEaster(60), where: { DE: ["BW", "BY", "HE", "NW", "RP", "SL"], AT: ALL, CH: ["AI", "FR", "JU", "LU", "NE", "NW", "OW", "SZ", "TI", "UR", "VS", "ZG"] } },
  { id: "uprisingBE", date: once("2028-06-17"), where: { DE: ["BE"] } },
  { id: "independenceJU", date: fixed(6, 23), where: { CH: ["JU"] } },
  { id: "peterPaul", date: fixed(6, 29), where: { CH: ["TI"] } },
  { id: "swissNational", date: fixed(8, 1), where: { CH: ALL } },
  { id: "assumption", date: fixed(8, 15), where: { DE: ["BY", "SL"], AT: ALL, CH: ["AI", "FR", "JU", "LU", "NW", "OW", "SZ", "TI", "UR", "VS", "ZG"] } },
  // Thursday after the first Sunday in September.
  { id: "fastGE", date: (y) => addDays(nthWeekday(y, 9, 0, 1), 4), where: { CH: ["GE"] } },
  { id: "childrensDay", date: fixed(9, 20), where: { DE: ["TH"] } },
  // Third Sunday in September, and the Monday after it in Vaud.
  { id: "fastDay", date: (y) => nthWeekday(y, 9, 0, 3), where: { CH: ["BE", "BL", "BS", "GL", "GR", "LU", "NE", "NW", "OW", "SG", "SH", "SZ", "TG", "UR", "VS", "ZG", "ZH"] } },
  { id: "fastMonday", date: (y) => addDays(nthWeekday(y, 9, 0, 3), 1), where: { CH: ["VD"] } },
  { id: "klaus", date: fixed(9, 25), where: { CH: ["OW"] } },
  { id: "unity", date: fixed(10, 3), where: { DE: ALL } },
  { id: "austrianNational", date: fixed(10, 26), where: { AT: ALL } },
  { id: "reformation", date: fixed(10, 31), where: { DE: ["BB", "HB", "HH", "MV", "NI", "SH", "SN", "ST", "TH"] } },
  {
    id: "allSaints",
    date: fixed(11, 1),
    where: { DE: ["BW", "BY", "NW", "RP", "SL"], AT: ALL, CH: ["AI", "FR", "GL", "GR", "JU", "LU", "NW", "OW", "SG", "SZ", "TI", "UR", "VS", "ZG"] },
  },
  // Wednesday before 23 November.
  { id: "repentance", date: (y) => addDays(ymd(y, 11, 23), -(((weekday(ymd(y, 11, 23)) - 3 + 7) % 7) || 7)), where: { DE: ["SN"] } },
  { id: "immaculate", date: fixed(12, 8), where: { AT: ALL, CH: ["AI", "FR", "LU", "NW", "OW", "SZ", "TI", "UR", "VS", "ZG"] } },
  { id: "christmas", date: fixed(12, 25), where: { DE: ALL, AT: ALL, CH: ALL } },
  {
    id: "stStephen",
    date: fixed(12, 26),
    where: { DE: ALL, AT: ALL, CH: ["AI", "AR", "BE", "BL", "BS", "FR", "GL", "GR", "LU", "NW", "OW", "SG", "SH", "SO", "SZ", "TG", "TI", "UR", "VS", "ZG", "ZH"] },
  },
  { id: "restorationGE", date: fixed(12, 31), where: { CH: ["GE"] } },
];

export interface Holiday {
  date: string;
  id: string;
}

function applies(rule: Rule, region: Region): boolean {
  const [c, s] = region.split("-") as [Country, string | undefined];
  const w = rule.where[c];
  if (!w) return false;
  if (w === ALL) return true;
  return s !== undefined && w.includes(s);
}

/** Holidays of one region in one year, sorted by date. */
export function holidays(region: Region, year: number): Holiday[] {
  const out: Holiday[] = [];
  for (const r of RULES) {
    if (!applies(r, region)) continue;
    const date = r.date(year);
    if (date) out.push({ date, id: r.id });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Holidays of several regions (a couple in two states) in a date range, merged per day. */
export function holidaysBetween(regions: Region[], from: string, to: string): Map<string, Holiday[]> {
  const map = new Map<string, Holiday[]>();
  const y0 = Number(from.slice(0, 4));
  const y1 = Number(to.slice(0, 4));
  for (const region of new Set(regions))
    for (let y = y0; y <= y1; y++)
      for (const h of holidays(region, y)) {
        if (h.date < from || h.date > to) continue;
        const list = map.get(h.date) ?? [];
        if (!list.some((x) => x.id === h.id)) list.push(h);
        map.set(h.date, list);
      }
  return map;
}
