import { describe, expect, it } from "vitest";
import { QUIZ, QUIZ_ROUND, pickRound, quizPool, sameCount, type QuizQuestion } from "./quiz";

describe("couple quiz content (F-94, A-12)", () => {
  it("has unique ids, both languages with the same options and enough questions for a round", () => {
    expect(new Set(QUIZ.map((q) => q.id)).size).toBe(QUIZ.length);
    expect(QUIZ.length).toBeGreaterThanOrEqual(QUIZ_ROUND);
    for (const q of QUIZ) {
      expect(q.de.text.length).toBeGreaterThan(5);
      expect(q.en.text.length).toBeGreaterThan(5);
      expect(q.de.options.length).toBe(q.en.options.length);
      expect(q.de.options.length).toBeGreaterThanOrEqual(2);
      expect(q.de.options.length).toBeLessThanOrEqual(4);
      for (const o of [...q.de.options, ...q.en.options]) expect(o.length).toBeLessThanOrEqual(60);
    }
  });

  it("uses approved questions in production once a round is full, drafts before", () => {
    const mk = (i: number, status: QuizQuestion["status"]): QuizQuestion => ({ id: `q${i}`, status, de: { text: "Frage", options: ["a", "b"] }, en: { text: "Question", options: ["a", "b"] } });
    const few = [...Array.from({ length: 12 }, (_, i) => mk(i, "draft")), mk(99, "approved"), mk(98, "retired")];
    expect(quizPool("approved", few)).toHaveLength(13);
    const many = [...Array.from({ length: 10 }, (_, i) => mk(i, "approved")), mk(50, "draft")];
    expect(quizPool("approved", many).every((q) => q.status === "approved")).toBe(true);
    expect(quizPool("all", many)).toHaveLength(11);
  });

  it("picks distinct questions and counts the same answers", () => {
    const round = pickRound(QUIZ);
    expect(round).toHaveLength(QUIZ_ROUND);
    expect(new Set(round.map((q) => q.id)).size).toBe(QUIZ_ROUND);
    expect(sameCount([0, 1, 2], [0, 2, 2])).toBe(2);
  });
});
