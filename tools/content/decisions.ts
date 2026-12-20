// M18f: takes the review tool's export (review-YYYY-MM-DD.json) into the three catalogues.
// Status and changed texts only; ids, types, answers and tags stay. Notes are printed for the
// editor and stay out of git. Every file keeps its layout, so git shows one change per entry.
import { readFileSync, writeFileSync } from "node:fs";
import { applyEdit, CATALOGUES, DECISIONS, statusOf, validEdit, type Catalogue, type Entry, type ReviewExport } from "../../server/src/review.js";
import { formatCatalogue, type Catalogue as QuestionFile } from "./io.js";

export const FILES: Record<Catalogue, { file: string; list: "questions" | "ideas" }> = {
  questions: { file: "content/questions.json", list: "questions" },
  quiz: { file: "content/quiz.json", list: "questions" },
  ideas: { file: "content/ideas.json", list: "ideas" },
};

export function isReviewExport(v: unknown): v is ReviewExport {
  return typeof v === "object" && v !== null && (v as { kind?: unknown }).kind === "miteinander-review" && (v as { version?: unknown }).version === 1;
}

/** Applies the decisions to the entries in place; nothing is changed when there is an error. */
export function applyDecisions(lists: Record<Catalogue, Entry[]>, exp: ReviewExport): { changed: number; notes: string[]; errors: string[] } {
  const errors: string[] = [];
  const notes: string[] = [];
  const todo: { list: Entry[]; i: number; next: Entry }[] = [];
  for (const c of CATALOGUES) {
    const list = lists[c];
    for (const d of exp[c] ?? []) {
      const i = list.findIndex((e) => e.id === d.id);
      if (i < 0) { errors.push(`${c}: unknown id "${d.id}"`); continue; }
      if (!(DECISIONS as readonly string[]).includes(d.decision)) { errors.push(`${c} ${d.id}: unknown decision "${d.decision}"`); continue; }
      if (d.decision === "edited" && !validEdit(list[i]!, d.edit)) { errors.push(`${c} ${d.id}: the change does not fit the entry`); continue; }
      if (d.note) notes.push(`${c} ${d.id}: ${d.note}`);
      const next = { ...(d.edit ? applyEdit(list[i]!, d.edit) : list[i]!), status: statusOf(d.decision) };
      todo.push({ list, i, next });
    }
  }
  if (errors.length) return { changed: 0, notes, errors };
  let changed = 0;
  for (const t of todo) {
    if (JSON.stringify(t.list[t.i]) !== JSON.stringify(t.next)) changed++;
    t.list[t.i] = t.next;
  }
  return { changed, notes, errors };
}

/** Reads, applies and writes all three catalogues; exits with an error and changes nothing on a problem. */
export function importDecisions(file: string): void {
  const exp = JSON.parse(readFileSync(file, "utf8")) as unknown;
  if (!isReviewExport(exp)) throw new Error(`${file} is not an export of the review tool`);
  const raw = Object.fromEntries(CATALOGUES.map((c) => [c, readFileSync(FILES[c].file, "utf8")])) as Record<Catalogue, string>;
  const docs = Object.fromEntries(CATALOGUES.map((c) => [c, JSON.parse(raw[c])])) as Record<Catalogue, Record<string, Entry[]>>;
  const lists = Object.fromEntries(CATALOGUES.map((c) => [c, docs[c][FILES[c].list]!])) as Record<Catalogue, Entry[]>;
  const r = applyDecisions(lists, exp);
  for (const n of r.notes) console.log(`note ${n}`);
  if (r.errors.length) {
    for (const e of r.errors) console.error(`error ${e}`);
    console.error("Nothing changed.");
    process.exit(1);
  }
  for (const c of CATALOGUES) {
    const doc = docs[c];
    const out =
      c === "questions"
        ? formatCatalogue(doc as unknown as QuestionFile)
        : JSON.stringify(doc, null, c === "ideas" ? 1 : 2) + (raw[c].endsWith("\n") ? "\n" : "");
    if (out !== raw[c]) writeFileSync(FILES[c].file, out);
  }
  console.log(`${r.changed} entries changed. Check with npm run check:content, then commit and release.`);
}
