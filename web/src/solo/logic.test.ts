import { describe, expect, it } from "vitest";
import { daysBetween, localDate, partnerAnswer, selectQuestion, type AskedEntry } from "./logic";
import { QUESTIONS, soloPool, type Question } from "./questions";

const q = (id: string): Question => ({
  id,
  type: "text",
  tags: [],
  status: "draft",
  de: { text: id, impulse: "" },
  en: { text: id, impulse: "" },
});
const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split("-").map(Number);
  return localDate(new Date(y!, m! - 1, d! + n));
};

describe("selectQuestion", () => {
  it("is deterministic for the same seed and date", () => {
    const a = selectQuestion(QUESTIONS, [], "2026-12-07", "seed");
    const b = selectQuestion(QUESTIONS, [], "2026-12-07", "seed");
    expect(a.id).toBe(b.id);
  });

  it("returns the question already stored for that date", () => {
    const stored: AskedEntry[] = [{ date: "2026-12-07", questionId: "q0042" }];
    expect(selectQuestion(QUESTIONS, stored, "2026-12-07", "x").id).toBe("q0042");
  });

  it("does not repeat a question within 365 days while fresh ones exist", () => {
    const pool = [q("a"), q("b"), q("c")];
    const history: AskedEntry[] = [];
    let date = "2026-01-01";
    for (let i = 0; i < 3; i++) {
      const picked = selectQuestion(pool, history, date, "s");
      expect(history.map((h) => h.questionId)).not.toContain(picked.id);
      history.push({ date, questionId: picked.id });
      date = addDays(date, 1);
    }
  });

  it("never repeats a question of the real pool within a year (F-13)", () => {
    const pool = soloPool("all");
    expect(pool.length).toBeGreaterThan(365);
    const history: AskedEntry[] = [];
    const last = new Map<string, number>();
    let date = "2026-01-01";
    for (let day = 0; day < 2 * 365; day++) {
      const id = selectQuestion(pool, history, date, "seed").id;
      const before = last.get(id);
      if (before !== undefined) expect(day - before).toBeGreaterThanOrEqual(365);
      last.set(id, day);
      history.push({ date, questionId: id });
      date = addDays(date, 1);
    }
  });

  it("falls back to the oldest question when the pool is exhausted", () => {
    const pool = [q("a"), q("b")];
    const history: AskedEntry[] = [
      { date: "2026-01-01", questionId: "b" },
      { date: "2026-01-02", questionId: "a" },
    ];
    expect(selectQuestion(pool, history, "2026-01-03", "s").id).toBe("b");
  });

  it("allows a repeat after 365 days", () => {
    const pool = [q("a"), q("b")];
    const history: AskedEntry[] = [
      { date: "2025-01-01", questionId: "a" },
      { date: "2026-01-01", questionId: "b" },
    ];
    expect(selectQuestion(pool, history, "2026-01-02", "s").id).toBe("a");
  });
});

describe("partnerAnswer", () => {
  it("stays within the options and scale range", () => {
    for (const question of QUESTIONS) {
      for (const day of ["2026-12-07", "2026-12-08", "2027-03-01"]) {
        const a = partnerAnswer(question, day, "seed");
        if (a.kind === "choice") expect(a.index).toBeLessThan(question.de.options!.length);
        if (a.kind === "scale") {
          expect(a.value).toBeGreaterThanOrEqual(question.scale!.min);
          expect(a.value).toBeLessThanOrEqual(question.scale!.max);
        }
        expect(a.kind).toBe(question.type);
      }
    }
  });
});

describe("dates", () => {
  it("counts days across a year boundary", () => {
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2026-01-01", "2027-01-01")).toBe(365);
  });
});
