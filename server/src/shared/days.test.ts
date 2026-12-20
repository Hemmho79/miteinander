import { describe, expect, it } from "vitest";
import { daysUntil, nextOccurrence, yearsSince } from "./days.js";

describe("important days", () => {
  it("finds the next occurrence, also across the year end and for 29 February", () => {
    expect(nextOccurrence("03-01", "2026-12-11")).toBe("2027-03-01");
    expect(nextOccurrence("1990-12-11", "2026-12-11")).toBe("2026-12-11");
    expect(nextOccurrence("02-29", "2027-01-01")).toBe("2027-02-28");
    expect(nextOccurrence("02-29", "2028-01-01")).toBe("2028-02-29");
    expect(daysUntil("2026-12-31", "2027-01-01")).toBe(1);
    expect(yearsSince("2019-12-16", "2026-12-16")).toBe(7);
    expect(yearsSince("12-16", "2026-12-16")).toBeNull();
  });
});
