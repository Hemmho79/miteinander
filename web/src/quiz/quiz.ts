// Couple quiz on the web (F-94, M18a): two people at one device, no account, nothing stored.
// Each person picks what fits them; afterwards both see where they chose the same.
// Kinds: "pick" (what fits me), "who" (which of us; the options are the two names) and "fact"
// (a curious fact to guess, one right answer, a source for the content review).
import data from "../../../content/quiz.json";
import type { ContentMode } from "../../../server/src/shared/logic";
import { quizPool as pool, type QuizQuestion } from "../../../server/src/shared/quiz";
export { QUIZ_FACTS, QUIZ_ROUND, kindOf, optionsOf, pickRound, sameCount, type QuizKind, type QuizQuestion, type QuizText } from "../../../server/src/shared/quiz";

export const QUIZ: QuizQuestion[] = (data as { questions: QuizQuestion[] }).questions;

/** Questions the quiz may use on this device (A-12). */
export const quizPool = (mode: ContentMode, all: QuizQuestion[] = QUIZ): QuizQuestion[] => pool(mode, all);
