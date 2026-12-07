// Professional review (M12, F-61, Lastenheft 11 item 6).
//   npm run content:review [-- file.csv] [-- --status draft]  writes a CSV for the reviewer
//   npm run content:import -- file.csv                        takes the reviewer's statuses back
// The CSV uses ";" and a byte order mark, so spreadsheet programs open it directly. The reviewer
// fills in "new_status" (draft, review, approved, retired) and may leave a note. Only the status
// goes back into content/questions.json; notes are printed for the editor and stay out of git.
import { readFileSync, writeFileSync } from "node:fs";
import { QUESTION_STATUS, type Question, type QuestionStatus } from "../../server/src/shared/logic.js";
import { readCatalogue, writeCatalogue } from "./io.js";

const COLUMNS = [
  "id", "pool", "status", "type", "tags",
  "de_text", "de_impulse", "de_choices", "de_ab",
  "en_text", "en_impulse", "en_choices", "en_ab",
  "new_status", "note",
] as const;

const cell = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

function choices(q: Question, lang: "de" | "en"): string {
  const l = q[lang];
  if (q.type === "choice") return (l.options ?? []).join(" | ");
  if (q.type === "scale") return `1 = ${l.minLabel ?? ""} | 5 = ${l.maxLabel ?? ""}`;
  return "";
}

export function toCsv(questions: Question[]): string {
  const rows = questions.map((q) =>
    [q.id, q.pack ?? "base", q.status, q.type, q.tags.join(" "),
      q.de.text, q.de.impulse, choices(q, "de"), q.ab?.de.text ?? "",
      q.en.text, q.en.impulse, choices(q, "en"), q.ab?.en.text ?? "",
      "", ""].map(cell).join(";"),
  );
  return `\uFEFF${[COLUMNS.join(";"), ...rows].join("\r\n")}\r\n`;
}

/** RFC 4180; the separator is ";" unless the header row has none (some programs save with ","). */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, "");
  const sep = s.split(/\r?\n/, 1)[0]!.includes(";") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let f = "";
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { f += '"'; i++; }
      else if (c === '"') quoted = false;
      else f += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(f); f = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else f += c;
  }
  row.push(f);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

export function applyReview(questions: Question[], rows: string[][]): { changed: number; notes: string[]; errors: string[] } {
  const [head, ...body] = rows;
  const col = (name: string) => head?.indexOf(name) ?? -1;
  const [iId, iStatus, iNote] = [col("id"), col("new_status"), col("note")];
  if (iId < 0 || iStatus < 0) return { changed: 0, notes: [], errors: ['columns "id" and "new_status" are required'] };
  const byId = new Map(questions.map((q) => [q.id, q]));
  let changed = 0;
  const notes: string[] = [];
  const errors: string[] = [];
  for (const r of body) {
    const id = r[iId]?.trim() ?? "";
    const status = (r[iStatus] ?? "").trim().toLowerCase();
    const note = iNote >= 0 ? (r[iNote] ?? "").trim() : "";
    const q = byId.get(id);
    if (!q) { errors.push(`unknown id "${id}"`); continue; }
    if (note) notes.push(`${id}: ${note}`);
    if (!status) continue;
    if (!(QUESTION_STATUS as readonly string[]).includes(status)) { errors.push(`${id}: unknown status "${status}"`); continue; }
    if (q.status !== status) { q.status = status as QuestionStatus; changed++; }
  }
  return { changed, notes, errors };
}

function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const cat = readCatalogue();
  if (cmd === "export") {
    const si = args.indexOf("--status");
    const only = si >= 0 ? args[si + 1] : undefined;
    const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--status") ?? "review.csv";
    const list = only ? cat.questions.filter((q) => q.status === only) : cat.questions;
    writeFileSync(file, toCsv(list));
    console.log(`${list.length} questions written to ${file}. Fill in "new_status" (${QUESTION_STATUS.join(", ")}).`);
  } else if (cmd === "import") {
    const file = args[0];
    if (!file) throw new Error("usage: npm run content:import -- review.csv");
    const r = applyReview(cat.questions, parseCsv(readFileSync(file, "utf8")));
    for (const n of r.notes) console.log(`note ${n}`);
    if (r.errors.length) {
      for (const e of r.errors) console.error(`error ${e}`);
      console.error("Nothing changed.");
      process.exit(1);
    }
    writeCatalogue(cat);
    console.log(`${r.changed} statuses changed. Check with npm run check:content, then commit.`);
  } else {
    console.error("usage: review.ts export [file.csv] [--status draft] | import file.csv");
    process.exit(1);
  }
}

if (process.argv[1]?.endsWith("review.ts")) main();
