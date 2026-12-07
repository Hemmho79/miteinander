// The solo test partner's vacation wishes always overlap with the own ones (some, never none),
// so the solo reveal always has a proposal to confirm.
import { describe, expect, it } from "vitest";
import { partnerWishes } from "./solo";

describe("partnerWishes", () => {
  it("shares at least one own wish for every seed and stays inside the plan", () => {
    const mine = ["2027-08-02", "2027-08-03", "2027-08-04", "2027-08-05", "2027-08-06"];
    for (let i = 0; i < 500; i++) {
      const p = partnerWishes(mine, "2027-05", "2027-08", `seed-${i}`);
      expect(p.some((d) => mine.includes(d))).toBe(true);
      expect(p.every((d) => d >= "2027-05-01" && d <= "2027-08-31")).toBe(true);
    }
  });

  it("has no own wishes to share when none are marked", () => {
    expect(partnerWishes([], "2027-05", "2027-08", "x").length).toBeGreaterThan(0);
  });
});
