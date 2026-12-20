// M18f: the review tool's export goes into the three catalogues without changing their layout.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyDecisions, importDecisions } from "./decisions.js";
import type { Entry } from "../../server/src/review.js";

const root = path.resolve(__dirname, "../..");
let dir: string;
let cwd: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "mt-review-"));
  cpSync(path.join(root, "content"), path.join(dir, "content"), { recursive: true });
  cwd = process.cwd();
  process.chdir(dir);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  process.chdir(cwd);
  vi.restoreAllMocks();
});

const read = (f: string) => readFileSync(path.join(dir, "content", f), "utf8");

describe("content:import of a review export", () => {
  it("writes status and changed texts, one changed entry per decision, layout kept", () => {
    const before = { q: read("questions.json"), quiz: read("quiz.json"), ideas: read("ideas.json") };
    const quizId = (JSON.parse(before.quiz) as { questions: Entry[] }).questions[0]!.id;
    const ideaId = (JSON.parse(before.ideas) as { ideas: Entry[] }).ideas[0]!.id;
    writeFileSync(
      "review.json",
      JSON.stringify({
        kind: "miteinander-review", version: 1, exportedAt: "2026-12-09T10:00:00.000Z",
        questions: [{ id: "q0001", decision: "approved", note: "gut" }],
        quiz: [{ id: quizId, decision: "edited", edit: { de: { text: "Neue Fassung" } } }],
        ideas: [{ id: ideaId, decision: "retired" }],
      }),
    );
    importDecisions("review.json");
    const after = { q: read("questions.json"), quiz: read("quiz.json"), ideas: read("ideas.json") };
    const diff = (a: string, b: string) => b.split("\n").filter((l, i) => l !== a.split("\n")[i]);
    expect(diff(before.q, after.q)).toHaveLength(1);
    expect(diff(before.q, after.q)[0]).toContain('"id":"q0001"');
    expect(diff(before.q, after.q)[0]).toContain('"status":"approved"');
    expect(diff(before.quiz, after.quiz).join("\n")).toMatch(/"status": "approved"[\s\S]*Neue Fassung|Neue Fassung[\s\S]*"status": "approved"/);
    expect(diff(before.ideas, after.ideas)).toEqual(['   "status": "retired",']);
   }, 30_000); // works on the full catalogue (about 2700 questions): slow on shared CI runners

  it("changes nothing when one decision does not fit", () => {
    const lists = { questions: [{ id: "q1", status: "draft", de: { text: "a" }, en: { text: "b" } }], quiz: [], ideas: [] } as Record<"questions" | "quiz" | "ideas", Entry[]>;
    const r = applyDecisions(lists, {
      kind: "miteinander-review", version: 1, exportedAt: "",
      questions: [{ id: "q1", decision: "approved" }, { id: "q2", decision: "approved" }], quiz: [], ideas: [],
    });
    expect(r.errors).toEqual(['questions: unknown id "q2"']);
    expect(lists.questions[0]!.status).toBe("draft");
  });
});
