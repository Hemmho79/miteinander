// The solo mode serves what the server would serve (A-12): approved questions in production, all
// but retired ones in test and beta, never pack questions (packs are Plus, F-20). The form of the
// catalogue is checked by check:content (tools/content/content.test.ts).
import { describe, expect, it } from "vitest";
import { QUESTIONS, soloPool } from "./questions";

describe("solo question pool", () => {
  it("has unique ids", () => {
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
  });

  it("serves no retired and no pack questions, and approved only in production", () => {
    for (const mode of ["all", "approved"] as const) {
      for (const q of soloPool(mode)) {
        expect(q.status).not.toBe("retired");
        expect(q.pack).toBeUndefined();
      }
    }
    const approved = QUESTIONS.filter((q) => q.status === "approved" && !q.pack);
    // While nothing is approved yet the drafts stand in, so the solo mode is never empty.
    expect(soloPool("approved").length).toBe(approved.length || soloPool("all").length);
    expect(soloPool("all").length).toBeGreaterThan(0);
  });
});
