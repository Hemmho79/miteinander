// Feast days of further traditions (F-95): computed on this device from the calendars the
// browser brings along (Intl: Hebrew, Islamic Umm al-Qura, Chinese), no request to anyone.
// Which ones a person shows stays on this device and is never saved on the server or shared
// (otherwise a statement under Art. 9 GDPR). Movable dates, without guarantee: Islamic months
// often start a day earlier or later where the moon is sighted locally.
import { addDays, parse } from "../../../server/src/shared/holidays";
import { chineseNewYear, diwali } from "./lunar";

export const TRADITIONS = [
  "ramadan",
  "eidFitr",
  "eidAdha",
  "roshHashana",
  "yomKippur",
  "pesach",
  "hanukkah",
  "diwali",
  "lunarNewYear",
  "orthodoxEaster",
] as const;
export type Tradition = (typeof TRADITIONS)[number];

const KEY = "mt.traditions";

export function loadTraditions(): Tradition[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? TRADITIONS.filter((t) => v.includes(t)) : [];
  } catch {
    return [];
  }
}

export function saveTraditions(list: Tradition[]): void {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
    // M21: the personal vault backs the choice up (encrypted on the device).
    window.dispatchEvent(new Event("mt:vault-dirty"));
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
}

type Parts = { month: string; day: number };

/** A formatter for one calendar, or null if this browser does not know it. */
function calendar(cal: string, month: "numeric" | "long"): ((d: string) => Parts) | null {
  try {
    const f = new Intl.DateTimeFormat(`en-u-ca-${cal}`, {
      timeZone: "UTC",
      month,
      day: "numeric",
    });
    if (f.resolvedOptions().calendar !== cal) return null;
    return (d) => {
      const p = f.formatToParts(parse(d));
      return {
        month: p.find((x) => x.type === "month")?.value ?? "",
        day: Number(p.find((x) => x.type === "day")?.value),
      };
    };
  } catch {
    return null;
  }
}

/** Orthodox Easter: Julian computus, shifted to the Gregorian calendar (1900 to 2099). */
export function orthodoxEaster(y: number): string {
  const a = y % 4;
  const b = y % 7;
  const c = y % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31);
  const day = ((d + e + 114) % 31) + 1;
  const julian = `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return addDays(julian, 13);
}

/**
 * Feast days between from and to (both "YYYY-MM-DD"), as a map day → traditions. A tradition
 * whose calendar this browser lacks is left out.
 */
export function traditionDays(list: readonly Tradition[], from: string, to: string): Map<string, Tradition[]> {
  const out = new Map<string, Tradition[]>();
  if (!list.length || from > to) return out;
  const want = new Set(list);
  const add = (d: string, t: Tradition) => {
    if (d < from || d > to || !want.has(t)) return;
    const l = out.get(d) ?? [];
    if (!l.includes(t)) l.push(t);
    out.set(d, l);
  };
  const islamic = ["ramadan", "eidFitr", "eidAdha"].some((t) => want.has(t as Tradition)) ? calendar("islamic-umalqura", "numeric") : null;
  const hebrew = ["roshHashana", "yomKippur", "pesach", "hanukkah"].some((t) => want.has(t as Tradition)) ? calendar("hebrew", "long") : null;

  if (islamic || hebrew)
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (islamic) {
        const p = islamic(d);
        if (p.month === "9" && p.day === 1) add(d, "ramadan");
        if (p.month === "10" && p.day === 1) add(d, "eidFitr");
        if (p.month === "12" && p.day === 10) add(d, "eidAdha");
      }
      if (hebrew) {
        const p = hebrew(d);
        if (p.month === "Tishri" && p.day === 1) add(d, "roshHashana");
        if (p.month === "Tishri" && p.day === 10) add(d, "yomKippur");
        if (p.month === "Nisan" && p.day === 15) add(d, "pesach");
        if (p.month === "Kislev" && p.day === 25) add(d, "hanukkah");
      }
    }
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    if (want.has("orthodoxEaster")) add(orthodoxEaster(y), "orthodoxEaster");
    if (want.has("lunarNewYear")) add(chineseNewYear(y), "lunarNewYear");
    if (want.has("diwali")) add(diwali(y), "diwali");
  }
  return out;
}

/** Whether this browser can compute the tradition at all (for an honest note in the settings). */
export function supported(t: Tradition): boolean {
  if (t === "orthodoxEaster" || t === "diwali" || t === "lunarNewYear") return true;
  if (t === "ramadan" || t === "eidFitr" || t === "eidAdha") return calendar("islamic-umalqura", "numeric") !== null;
  return calendar("hebrew", "long") !== null;
}
