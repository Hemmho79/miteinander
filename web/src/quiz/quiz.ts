// Couple quiz on the web (F-94, M18a): two people at one device, no account, nothing stored.
// Each person picks what fits them; afterwards both see where they chose the same.
import data from "../../../content/quiz.json";
import { servablePool, type ContentMode, type QuestionStatus } from "../../../server/src/shared/logic";

export interface QuizQuestion {
  id: string;
  status: QuestionStatus;
  de: { text: string; options: string[] };
  en: { text: string; options: string[] };
}

export const QUIZ: QuizQuestion[] = (data as { questions: QuizQuestion[] }).questions;
export const QUIZ_ROUND = 10;

/**
 * Questions the quiz may use (A-12): approved ones in production. Until enough are approved the
 * drafts are used, marked as such, like the solo mode does.
 */
export function quizPool(mode: ContentMode, all: QuizQuestion[] = QUIZ): QuizQuestion[] {
  const pool = servablePool(all, mode, []);
  return pool.length >= QUIZ_ROUND ? pool : servablePool(all, "all", []);
}

/** A random round of distinct questions; `random` returns numbers in [0, 1). */
export function pickRound(pool: QuizQuestion[], random: () => number = Math.random, n = QUIZ_ROUND): QuizQuestion[] {
  const list = [...pool];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list.slice(0, n);
}

/** How many answers are the same; both lists follow the round's order. */
export function sameCount(a: readonly number[], b: readonly number[]): number {
  return a.reduce((n, x, i) => n + (x === b[i] ? 1 : 0), 0);
}
