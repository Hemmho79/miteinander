// Structure check of the question catalogue (F-13). Content review is a separate, human step.
import { describe, expect, it } from "vitest";
import { QUESTIONS } from "../solo/questions";

describe("question catalogue", () => {
  it("has unique ids", () => {
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
  });

  for (const q of QUESTIONS) {
    it(`${q.id} is complete in de and en`, () => {
      expect(["text", "choice", "scale"]).toContain(q.type);
      expect(["draft", "approved"]).toContain(q.status);
      expect(q.tags.length).toBeGreaterThan(0);
      for (const lang of ["de", "en"] as const) {
        const l = q[lang];
        expect(l.text.trim()).not.toBe("");
        expect(l.impulse.trim()).not.toBe("");
        if (q.type === "choice") {
          expect(l.options?.length ?? 0).toBeGreaterThanOrEqual(2);
          expect(l.options?.length).toBe(q.de.options?.length);
        }
        if (q.type === "scale") {
          expect(q.scale).toBeDefined();
          expect(l.minLabel?.trim()).toBeTruthy();
          expect(l.maxLabel?.trim()).toBeTruthy();
        }
      }
    });
  }
});
