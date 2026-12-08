// Reading and writing content/questions.json in its editorial layout: one question per line, so a
// change to a question is one changed line in git (git is the editorial system, M12).
import { readFileSync, writeFileSync } from "node:fs";
import type { Question } from "../../server/src/shared/logic.js";

export interface Catalogue {
  _comment: string;
  questions: Question[];
}

export const CATALOGUE = "content/questions.json";

export function readCatalogue(file = CATALOGUE): Catalogue {
  return JSON.parse(readFileSync(file, "utf8")) as Catalogue;
}

export function formatCatalogue(c: Catalogue): string {
  const lines = c.questions.map((q) => `  ${JSON.stringify(q)}`);
  return `{\n "_comment": ${JSON.stringify(c._comment)},\n "questions": [\n${lines.join(",\n")}\n ]\n}\n`;
}

export function writeCatalogue(c: Catalogue, file = CATALOGUE): void {
  writeFileSync(file, formatCatalogue(c));
}
