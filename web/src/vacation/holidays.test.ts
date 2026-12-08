import { describe, expect, it } from "vitest";
import fixture from "./data/public-holidays.fixture.json";
import { COUNTRIES, SUBDIVISIONS, easter, holidays, holidaysBetween, isRegion } from "../../../server/src/shared/holidays";

// Known gaps in the open data (the rules follow the other years of the same data):
// - Bettagsmontag (VD) is the Monday after the third Sunday in September: 21 September 2026.
// - Stephanstag in Appenzell Innerrhoden is in the data for 2027 only. Zu prüfen.
const DATA_ERRORS = new Set(["CH-VD missing 2026-09-20", "CH-VD extra 2026-09-21", "CH-AI extra 2026-12-26", "CH-AI extra 2028-12-26"]);

describe("holidays", () => {
  it("Easter Sunday", () => {
    expect([2024, 2025, 2026, 2027, 2028, 2038].map(easter)).toEqual(["2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2028-04-16", "2038-04-25"]);
  });

  it("match the OpenHolidays data for every state and canton (A-25)", () => {
    const years = [...new Set(fixture.holidays.map((h) => Number(h.date.slice(0, 4))))];
    const diffs: string[] = [];
    for (const c of COUNTRIES)
      for (const region of [c, ...SUBDIVISIONS[c].map((s) => `${c}-${s}`)])
        for (const y of years) {
          const expected = fixture.holidays
            .filter((h) => h.country === c && h.date.startsWith(`${y}-`) && (h.regions.length === 0 || h.regions.includes(region)))
            .map((h) => h.date);
          if (expected.length === 0) continue; // year not in the data for this country
          const got = holidays(region, y).map((h) => h.date);
          for (const d of new Set(expected)) if (!got.includes(d)) diffs.push(`${region} missing ${d}`);
          for (const d of new Set(got)) if (!expected.includes(d)) diffs.push(`${region} extra ${d}`);
        }
    expect(diffs.filter((d) => !DATA_ERRORS.has(d))).toEqual([]);
  });

  it("bundesweit has only the nationwide days; two regions are merged", () => {
    expect(holidays("DE", 2026).map((h) => h.id)).toEqual(["newYear", "goodFriday", "easterMonday", "labourDay", "ascension", "whitMonday", "unity", "christmas", "stStephen"]);
    const both = holidaysBetween(["DE-BY", "DE-BE"], "2026-01-01", "2026-12-31");
    expect(both.has("2026-01-06")).toBe(true); // Bavaria
    expect(both.has("2026-03-08")).toBe(true); // Berlin
  });

  it("Buß- und Bettag and Näfelser Fahrt", () => {
    expect(holidays("DE-SN", 2026).find((h) => h.id === "repentance")?.date).toBe("2026-11-18");
    expect(holidays("DE-SN", 2033).find((h) => h.id === "repentance")?.date).toBe("2033-11-16"); // 23 Nov is a Wednesday
    expect(holidays("CH-GL", 2026).find((h) => h.id === "naefels")?.date).toBe("2026-04-09"); // 2 April is in Holy Week
  });

  it("regions", () => {
    expect(["DE", "DE-BY", "AT-WI", "CH-ZH"].every(isRegion)).toBe(true);
    expect(["", "FR", "DE-XX", "DE-BY-AU", 3].some(isRegion)).toBe(false);
  });
});
