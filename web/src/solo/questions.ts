// Question pool (F-13). Content is bundled; status "draft" until professionally reviewed.
import data from "../../../content/questions.json";
import type { Question } from "../../../server/src/shared/logic";

export type { LocalizedQuestion, Question, QuestionType } from "../../../server/src/shared/logic";
export type Lang = "de" | "en";

export const QUESTIONS: Question[] = (data as { questions: Question[] }).questions;

export function questionById(id: string): Question | undefined {
  return QUESTIONS.find((q) => q.id === id);
}
