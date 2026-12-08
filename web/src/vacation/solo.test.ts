// The solo test partner's vacation wishes always overlap with the own ones (some, never none),
// so the solo reveal always has a proposal to confirm.
import { describe, expect, it } from "vitest";
import { EMPTY, partnerWishes, soloVacationReduce, soloViews, type SoloVacation, type SoloVacationAction } from "./solo";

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

describe("solo rounds (F-91)", () => {
  const S = "seed";
  const step = (v: SoloVacation, ...as: SoloVacationAction[]) => as.reduce((x, a) => soloVacationReduce(x, a, 0), v);

  it("plans more days after a confirmed round, keeps earlier rounds and lets a round change its own days", () => {
    let v = step(EMPTY, { kind: "create", from: "2027-07", to: "2027-10", id: "p", seed: S });
    v = step(v, { kind: "mine", id: "p", patch: { wishes: ["2027-08-02", "2027-08-03"] } }, { kind: "done", id: "p", done: true, seed: S });
    // Not confirmed yet: no new round.
    expect(soloViews(step(v, { kind: "round", id: "p" }))[0]!.round).toBe(1);
    v = step(v, { kind: "accept", id: "p" });
    const r1 = soloViews(v)[0]!.confirmed!;
    expect(r1.length).toBeGreaterThan(0);

    v = step(v, { kind: "round", id: "p" });
    let view = soloViews(v)[0]!;
    expect(view).toMatchObject({ round: 2, phase: "marking", proposal: null, confirmed: r1 });
    expect(view.me.wishes).toEqual([]);

    v = step(v, { kind: "mine", id: "p", patch: { wishes: [...r1, "2027-10-04", "2027-10-05"] } }, { kind: "done", id: "p", done: true, seed: S });
    view = soloViews(v)[0]!;
    // Earlier days are not proposed again.
    expect(view.proposal!.some((d) => r1.includes(d))).toBe(false);
    v = step(v, { kind: "propose", id: "p", days: ["2027-10-05"] }, { kind: "accept", id: "p" });
    expect(soloViews(v)[0]!.confirmed).toEqual([...r1, "2027-10-05"].sort());
    v = step(v, { kind: "propose", id: "p", days: [] }, { kind: "accept", id: "p" });
    expect(soloViews(v)[0]!.confirmed).toEqual(r1);
  });
});
