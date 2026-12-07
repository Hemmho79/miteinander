// Question pool (F-13). Content is bundled; status "draft" until professionally reviewed.
import data from "../content/questions.json";

export type Lang = "de" | "en";
export type QuestionType = "text" | "choice" | "scale";

export interface LocalizedQuestion {
  text: string;
  impulse: string;
  options?: string[];
  minLabel?: string;
  maxLabel?: string;
}

export interface Question {
  id: string;
  type: QuestionType;
  tags: string[];
  status: "draft" | "approved";
  scale?: { min: number; max: number };
  de: LocalizedQuestion;
  en: LocalizedQuestion;
}

export const QUESTIONS: Question[] = (data as { questions: Question[] }).questions;

export function questionById(id: string): Question | undefined {
  return QUESTIONS.find((q) => q.id === id);
}
