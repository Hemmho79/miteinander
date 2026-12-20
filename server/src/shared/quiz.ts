// The couple quiz (F-94, F-100), shared by the device and the server: kinds, the round and the
// comparison. The quiz on one device runs only in the browser; the remote quiz (M18e) takes its
// round from the server, which picks it with the same rules.
import { servablePool, type ContentMode, type QuestionStatus } from "./logic.js";

export type QuizKind = "pick" | "who" | "fact";

export interface QuizText {
  text: string;
  /** Not for "who": its options are the two names. */
  options?: string[];
  /** "fact": the explanation shown with the answer. */
  note?: string;
}

export interface QuizQuestion {
  id: string;
  status: QuestionStatus;
  kind?: QuizKind;
  /** "fact": index of the right option. */
  answer?: number;
  /** "fact": where the fact can be checked (content review, A-12); not shown. */
  source?: string;
  de: QuizText;
  en: QuizText;
}

export const QUIZ_ROUND = 10;
/** Facts per round, the rest are pick and who questions. */
export const QUIZ_FACTS = 3;

export const kindOf = (q: QuizQuestion): QuizKind => q.kind ?? "pick";

/** The options as shown: the two names for "who". */
export function optionsOf(q: QuizQuestion, lang: "de" | "en", names: readonly [string, string]): string[] {
  return kindOf(q) === "who" ? [...names] : (q[lang].options ?? []);
}

/**
 * Questions the quiz may use (A-12): approved ones in production. Until enough are approved the
 * drafts are used, marked as such, like the solo mode does.
 */
export function quizPool(mode: ContentMode, all: readonly QuizQuestion[]): QuizQuestion[] {
  const pool = servablePool([...all], mode, []);
  return pool.length >= QUIZ_ROUND ? pool : servablePool([...all], "all", []);
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/**
 * A random round of distinct questions with up to `facts` facts mixed in; `random` returns numbers
 * in [0, 1). Fills up from the other kind when one runs short.
 */
export function pickRound(pool: QuizQuestion[], random: () => number = Math.random, n = QUIZ_ROUND, facts = QUIZ_FACTS): QuizQuestion[] {
  const f = shuffle(pool.filter((q) => kindOf(q) === "fact"), random);
  const other = shuffle(pool.filter((q) => kindOf(q) !== "fact"), random);
  const nf = Math.min(f.length, Math.max(facts, n - other.length));
  return shuffle([...f.slice(0, nf), ...other.slice(0, n - nf)], random);
}

/** The kinds of round: mixed, or only "Wer von uns?" questions (F-15). */
export type RoundMode = "mixed" | "who";

/**
 * A "Wer von uns?" round (F-15): only "who" questions, the same rule for drafts as quizPool
 * (approved ones in production, until enough are approved).
 */
export function pickWhoRound(mode: ContentMode, all: readonly QuizQuestion[], random: () => number = Math.random, n = QUIZ_ROUND): QuizQuestion[] {
  const who = (m: ContentMode) => servablePool([...all], m, []).filter((q) => kindOf(q) === "who");
  const pool = who(mode).length >= n ? who(mode) : who("all");
  return shuffle(pool, random).slice(0, n);
}

/** A round of the chosen kind. */
export function pickRoundOf(kind: RoundMode, mode: ContentMode, all: readonly QuizQuestion[], random: () => number = Math.random): QuizQuestion[] {
  return kind === "who" ? pickWhoRound(mode, all, random) : pickRound(quizPool(mode, all), random);
}

/** How many answers are the same; both lists follow the round's order. */
export function sameCount(a: readonly number[], b: readonly number[]): number {
  return a.reduce((n, x, i) => n + (x === b[i] ? 1 : 0), 0);
}
