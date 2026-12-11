import { describe, expect, it } from "vitest";
import { QUIZ, QUIZ_FACTS, QUIZ_ROUND, kindOf, optionsOf, pickRound, quizPool, sameCount, type QuizQuestion } from "./quiz";

describe("couple quiz content (F-94, A-12)", () => {
  it("has unique ids, both languages with the same options and enough questions for a round", () => {
    expect(new Set(QUIZ.map((q) => q.id)).size).toBe(QUIZ.length);
    expect(QUIZ.length).toBeGreaterThanOrEqual(QUIZ_ROUND);
    for (const q of QUIZ) {
      expect(q.de.text.length).toBeGreaterThan(5);
      expect(q.en.text.length).toBeGreaterThan(5);
      expect(["pick", "who", "fact"]).toContain(kindOf(q));
      if (kindOf(q) === "who") {
        expect(q.de.options ?? q.en.options).toBeUndefined();
        continue;
      }
      const de = q.de.options ?? [];
      const en = q.en.options ?? [];
      expect(de.length).toBe(en.length);
      expect(de.length).toBeGreaterThanOrEqual(2);
      expect(de.length).toBeLessThanOrEqual(4);
      for (const o of [...de, ...en]) expect(o.length).toBeLessThanOrEqual(60);
      if (kindOf(q) === "fact") {
        expect(q.answer).toBeGreaterThanOrEqual(0);
        expect(q.answer).toBeLessThan(de.length);
        expect(q.source).toMatch(/^https:\/\//);
        expect(q.de.note?.length).toBeGreaterThan(5);
        expect(q.en.note?.length).toBeGreaterThan(5);
      } else {
        expect(q.answer ?? q.source ?? q.de.note).toBeUndefined();
      }
    }
  });

  it("mixes facts into a round, fills up when a kind runs short, shows names for who", () => {
    const round = pickRound(QUIZ);
    expect(round.filter((q) => kindOf(q) === "fact")).toHaveLength(QUIZ_FACTS);
    const mk = (i: number, kind: QuizQuestion["kind"]): QuizQuestion => ({ id: `q${i}`, status: "draft", kind, de: { text: "Frage" }, en: { text: "Question" } });
    const fewFacts = [mk(1, "fact"), ...Array.from({ length: 20 }, (_, i) => mk(10 + i, "pick"))];
    expect(pickRound(fewFacts).filter((q) => q.kind === "fact")).toHaveLength(1);
    const fewOther = [...Array.from({ length: 12 }, (_, i) => mk(i, "fact")), mk(50, "who")];
    expect(pickRound(fewOther)).toHaveLength(QUIZ_ROUND);
    expect(optionsOf(mk(2, "who"), "de", ["Kim", "Noa"])).toEqual(["Kim", "Noa"]);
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
