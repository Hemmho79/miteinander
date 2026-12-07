// School holidays from bundled open data (OpenHolidays API, ODbL), updated per release with
// tools/update_holidays.py. Loaded on demand; nothing is requested from third parties.
import { days } from "./calc";
import type { Region } from "../../../server/src/shared/holidays";

interface SchoolData {
  source: string;
  years: [number, number];
  regions: Record<string, [string, string][]>;
}

let cache: Promise<SchoolData> | null = null;
const load = () => (cache ??= import("./data/school-holidays.json").then((m) => m.default as unknown as SchoolData));

export interface SchoolDays {
  days: Set<string>;
  /** Years of the range without data for this region. */
  missingYears: number[];
}

/** School holiday days of the regions in a range; "bundesweit" has none. */
export async function schoolDays(regions: Region[], from: string, to: string): Promise<SchoolDays> {
  const data = await load();
  const out = new Set<string>();
  const missing = new Set<number>();
  for (const region of new Set(regions)) {
    if (!region.includes("-")) continue;
    const periods = data.regions[region] ?? [];
    for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++)
      if (!periods.some(([a, b]) => a.startsWith(`${y}-`) || b.startsWith(`${y}-`))) missing.add(y);
    for (const [a, b] of periods) {
      if (b < from || a > to) continue;
      for (const d of days(a < from ? from : a, b > to ? to : b)) out.add(d);
    }
  }
  return { days: out, missingYears: [...missing].sort() };
}
