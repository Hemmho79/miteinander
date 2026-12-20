// Question pool (F-13). Content is bundled; status "draft" until professionally reviewed.
import data from "../../../content/questions.json";
import { servablePool, type ContentMode, type Question } from "../../../server/src/shared/logic";

export type { LocalizedQuestion, Question, QuestionType } from "../../../server/src/shared/logic";
export type Lang = "de" | "en";

export const QUESTIONS: Question[] = (data as { questions: Question[] }).questions;

export function questionById(id: string): Question | undefined {
  return QUESTIONS.find((q) => q.id === id);
}

const MODE_KEY = "mt.content";

/** Stores the server's content mode (from /api/health) so the solo mode serves the same, offline too. */
export function rememberContentMode(mode: unknown): void {
  if ((mode === "approved" || mode === "all") && typeof localStorage !== "undefined") localStorage.setItem(MODE_KEY, mode);
}

export function contentMode(): ContentMode {
  const v = typeof localStorage !== "undefined" ? localStorage.getItem(MODE_KEY) : null;
  return v === "all" ? "all" : "approved";
}

/**
 * Questions the solo mode may ask (A-12): approved ones in production, all but retired ones in test
 * and beta. No topic packs: they are Plus, for couples (F-20). While nothing is approved yet the
 * drafts are served, so the solo mode never stands empty.
 */
export function soloPool(mode: ContentMode = contentMode()): Question[] {
  const pool = servablePool(QUESTIONS, mode, []);
  return pool.length > 0 ? pool : servablePool(QUESTIONS, "all", []);
}
