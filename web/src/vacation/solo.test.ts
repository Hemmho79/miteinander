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

describe("solo live planning (F-91)", () => {
  const S = "seed";
  const step = (v: SoloVacation, ...as: SoloVacationAction[]) => as.reduce((x, a) => soloVacationReduce(x, a, 0), v);

  it("the test partner submits on the first submit; matches apply at once; kinds need a shared day", () => {
    let v = step(EMPTY, { kind: "create", from: "2027-07", to: "2027-10", id: "p", seed: S });
    v = step(v, { kind: "mine", id: "p", patch: { wishes: ["2027-08-02", "2027-08-03"] } });
    let view = soloViews(v)[0]!;
    expect(view.partner).toEqual({ submitted: false, settings: null, wishes: null, free: [] });
    expect(view.matches).toEqual([]);

    v = step(v, { kind: "submit", id: "p", submitted: true, seed: S });
    view = soloViews(v)[0]!;
    expect(view.me.submitted).toBe(true);
    expect(view.matches.length).toBeGreaterThan(0);
    const day = view.matches[0]!;
    const partner = view.partner.wishes!;

    // A kind only on a shared day; the test partner agrees at once.
    v = step(v, { kind: "dayKind", id: "p", day: "2027-10-30", dayKind: "trip" }, { kind: "dayKind", id: "p", day, dayKind: "date" });
    expect(soloViews(v)[0]!.kinds).toEqual([{ day, kind: "date", byMe: true, agreed: true }]);

    // Live: the own days can change after submitting; the test partner's days stay.
    v = step(v, { kind: "mine", id: "p", patch: { wishes: [day, "2027-10-04"] } });
    view = soloViews(v)[0]!;
    expect(view.partner.wishes).toEqual(partner);
    expect(view.kinds.length).toBe(1);

    // Removing the day drops its kind; withdrawing empties the matches.
    v = step(v, { kind: "mine", id: "p", patch: { wishes: ["2027-10-04"] } });
    expect(soloViews(v)[0]!.kinds).toEqual([]);
    v = step(v, { kind: "mine", id: "p", patch: { wishes: [day] } }, { kind: "submit", id: "p", submitted: false, seed: S });
    expect(soloViews(v)[0]!.matches).toEqual([]);
  });

  it("reads plans stored before M15 (done means submitted)", () => {
    const old = { trialStart: 0, plans: [{ id: "x", from: "2027-08", to: "2027-08", createdAt: 0, settings: null, quota: null, wishes: ["2027-08-02"], done: true, partnerWishes: ["2027-08-02"], proposal: ["2027-08-02"], proposalVersion: 1, confirmed: ["2027-08-02"] }] } as unknown as SoloVacation;
    expect(soloViews(old)[0]).toMatchObject({ me: { submitted: true }, matches: ["2027-08-02"], kinds: [] });
  });
});
