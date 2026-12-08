import { describe, expect, it } from "vitest";
import { FIVE_DAYS, SIX_DAYS, bridges, days, leaveDays, monthEnd, ranges } from "./calc";

const by = { region: "DE-BY", workdays: FIVE_DAYS, halfDays: false };

describe("vacation calc", () => {
  it("counts working days without weekends and holidays", () => {
    // Easter week 2026 in Bavaria: Mon 6 Apr is Easter Monday.
    expect(leaveDays(days("2026-04-06", "2026-04-12"), by)).toBe(4);
    expect(leaveDays(days("2026-04-06", "2026-04-12"), { ...by, workdays: SIX_DAYS })).toBe(5);
    // Corpus Christi (4 June) is a holiday in Bavaria, not in Berlin.
    expect(leaveDays(["2026-06-04"], by)).toBe(0);
    expect(leaveDays(["2026-06-04"], { ...by, region: "DE-BE" })).toBe(1);
  });

  it("24 and 31 December together count as one day with the option", () => {
    // 2027: both are Fridays.
    expect(leaveDays(["2027-12-24", "2027-12-31"], by)).toBe(2);
    expect(leaveDays(["2027-12-24", "2027-12-31"], { ...by, halfDays: true })).toBe(1);
  });

  it("groups days into ranges; month ends", () => {
    expect(ranges(["2026-08-03", "2026-08-01", "2026-08-02", "2026-08-10"])).toEqual([
      { from: "2026-08-01", to: "2026-08-03" },
      { from: "2026-08-10", to: "2026-08-10" },
    ]);
    expect(monthEnd("2028-02")).toBe("2028-02-29");
  });

  it("suggests bridge days with the free days they give (F-88.8)", () => {
    const b = bridges(by, "2026-05-01", "2026-06-30");
    // Ascension Thu 14 May 2026: Friday 15 May off gives Thu–Sun, 4 days for 1.
    const asc = b.find((x) => x.leave.includes("2026-05-15"));
    expect(asc).toMatchObject({ leave: ["2026-05-15"], from: "2026-05-14", to: "2026-05-17", free: 4, cost: 1 });
    // Corpus Christi Thu 4 June 2026 in Bavaria.
    expect(b.some((x) => x.leave.join() === "2026-06-05")).toBe(true);
    // Berlin has no Corpus Christi, so no bridge there.
    expect(bridges({ ...by, region: "DE-BE" }, "2026-06-01", "2026-06-30").some((x) => x.leave.includes("2026-06-05"))).toBe(false);
    // Plain weeks without holidays are no bridges.
    expect(bridges(by, "2026-07-01", "2026-07-31")).toEqual([]);
  });
});

import { toIcs } from "./ics";
import { schoolDays } from "./school";

describe("export and school holidays", () => {
  it("ICS has all-day events with an exclusive end", () => {
    const ics = toIcs([{ from: "2026-08-03", to: "2026-08-14", title: "Urlaub; zusammen" }], new Date("2026-12-07T10:00:00Z"));
    expect(ics).toContain("DTSTART;VALUE=DATE:20260803\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20260815\r\n");
    expect(ics).toContain("SUMMARY:Urlaub\\; zusammen\r\n");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  });

  it("school holidays come from the bundled data", async () => {
    const s = await schoolDays(["DE-BY"], "2026-08-01", "2026-08-31");
    expect(s.days.size).toBeGreaterThan(20); // summer holidays in Bavaria
    expect(s.missingYears).toEqual([]);
    expect((await schoolDays(["DE"], "2026-08-01", "2026-08-31")).days.size).toBe(0);
    expect((await schoolDays(["DE-BY"], "2040-01-01", "2040-12-31")).missingYears).toEqual([2040]);
  });
});
