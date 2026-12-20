// Professional review (M12, F-61, Lastenheft 11 item 6).
//   npm run content:review [-- file.csv] [-- --status draft]  writes a CSV for the reviewer
//   npm run content:review -- beta.csv --beta                 120 base questions for the beta (M14)
//   npm run content:import -- file.csv                        takes the reviewer's statuses back
//   npm run content:import -- review-2026-12-09.json          takes the review tool's decisions (M18f)
// The CSV uses ";" and a byte order mark, so spreadsheet programs open it directly. The reviewer
// fills in "new_status" (draft, review, approved, retired) and may leave a note. Only the status
// goes back into content/questions.json; notes are printed for the editor and stay out of git.
import { readFileSync, writeFileSync } from "node:fs";
import { QUESTION_STATUS, type Question, type QuestionStatus } from "../../server/src/shared/logic.js";
import { importDecisions } from "./decisions.js";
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

/**
 * Review package for the beta (M14, Tor 2a): 120 base questions, enough for more than 90 days of
 * one question a day. Picked round robin over the tags and then by type, so the reviewer sees the
 * whole range and not the first 120 lines. Retired questions are left out. Deterministic.
 */
export function betaSelection(questions: Question[], n = 120): Question[] {
  const base = questions.filter((q) => !q.pack && q.status !== "retired");
  const byTag = new Map<string, Question[]>();
  for (const q of base) {
    const tag = q.tags[0] ?? "";
    byTag.set(tag, [...(byTag.get(tag) ?? []), q]);
  }
  // Within a tag interleave the types, so choices and scales are not all at the end.
  const queues = [...byTag.keys()].sort().map((tag) => {
    const list = byTag.get(tag)!;
    const types = [...new Set(list.map((q) => q.type))].sort();
    const per = types.map((t) => list.filter((q) => q.type === t));
    const out: Question[] = [];
    for (let i = 0; out.length < list.length; i++) for (const p of per) if (p[i]) out.push(p[i]!);
    return out;
  });
  const picked: Question[] = [];
  for (let i = 0; picked.length < Math.min(n, base.length); i++)
    for (const q of queues) if (q[i] && picked.length < n) picked.push(q[i]!);
  return picked.sort((a, b) => a.id.localeCompare(b.id));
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
    const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--status") ?? (args.includes("--beta") ? "beta-review.csv" : "review.csv");
    const beta = args.includes("--beta");
    const list = beta ? betaSelection(cat.questions) : only ? cat.questions.filter((q) => q.status === only) : cat.questions;
    writeFileSync(file, toCsv(list));
    console.log(`${list.length} questions written to ${file}. Fill in "new_status" (${QUESTION_STATUS.join(", ")}).`);
  } else if (cmd === "import") {
    const file = args[0];
    if (!file) throw new Error("usage: npm run content:import -- review.csv | review-YYYY-MM-DD.json");
    // M18f: the export of the review tool on the server.
    if (file.endsWith(".json")) return importDecisions(file);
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
    console.error("usage: review.ts export [file.csv] [--status draft | --beta] | import file.csv");
    process.exit(1);
  }
}

if (process.argv[1]?.endsWith("review.ts")) main();
