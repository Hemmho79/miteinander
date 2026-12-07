import { describe, expect, it } from "vitest";
import { answer, partnerAnswers, react, reveal, settle } from "./reducer";

describe("solo ritual state", () => {
  it("creates today's entry once", () => {
    const a = settle([], "2026-12-07", "s", 1);
    expect(a.days).toHaveLength(1);
    const b = settle(a.days, "2026-12-07", "s", 2);
    expect(b.changed).toHaveLength(0);
  });

  it("partner answers only after my answer, reveal only when both answered", () => {
    let day = settle([], "2026-12-07", "s", 1).days[0]!;
    expect(partnerAnswers(day, "s", 2).partner).toBeUndefined();
    expect(reveal(day, "s", 2).revealedAt).toBeUndefined();
    day = answer(day, { kind: "text", text: "hi" }, 3);
    expect(reveal(day, "s", 4).revealedAt).toBeUndefined();
    day = partnerAnswers(day, "s", 5);
    expect(day.partner).toBeDefined();
    day = reveal(day, "s", 6);
    expect(day.revealedBy).toBe("both");
  });

  it("locks my answer after the reveal; reactions only after the reveal", () => {
    let day = settle([], "2026-12-07", "s", 1).days[0]!;
    expect(react(day, "❤️").myReaction).toBeUndefined();
    day = reveal(partnerAnswers(answer(day, { kind: "text", text: "a" }, 2), "s", 3), "s", 4);
    expect(answer(day, { kind: "text", text: "b" }, 5).mine).toEqual({ kind: "text", text: "a" });
    expect(react(day, "❤️").myReaction).toBe("❤️");
  });

  it("reveals an answered day when the day is over (F-10)", () => {
    const day = answer(settle([], "2026-12-07", "s", 1).days[0]!, { kind: "text", text: "a" }, 2);
    const next = settle([day], "2026-12-08", "s", 3);
    const old = next.days.find((d) => d.date === "2026-12-07")!;
    expect(old.revealedBy).toBe("timeout");
    expect(old.partner).toBeDefined();
    expect(next.days.find((d) => d.date === "2026-12-08")).toBeDefined();
  });

  it("does not reveal an unanswered past day", () => {
    const day = settle([], "2026-12-07", "s", 1).days[0]!;
    const old = settle([day], "2026-12-08", "s", 3).days.find((d) => d.date === "2026-12-07")!;
    expect(old.revealedAt).toBeUndefined();
  });
});
