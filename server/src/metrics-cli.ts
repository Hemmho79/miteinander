// `npm run metrics` (Entscheidung M10-B): the operator reads the aggregates on the server.
// No web page, no network: it opens the database in DATA_DIR, refreshes today's aggregates and
// prints the last 30 days and the reports per question. Nothing personal can be printed,
// because nothing personal is stored for it.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "./db.js";
import { METRICS, MIN_COUPLES, MetricsService, type MetricName } from "./metrics.js";
import type { Question } from "./shared/logic.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const questions = (JSON.parse(readFileSync(path.join(root, "content/questions.json"), "utf8")) as { questions: Question[] }).questions;

const dataDir = path.resolve(process.env["DATA_DIR"] ?? "./data");
if (!existsSync(path.join(dataDir, "miteinander.db"))) {
  console.error(`No database in ${dataDir}. Set DATA_DIR to the app's data folder.`);
  process.exit(1);
}
const db = openDb(dataDir);
const m = new MetricsService(db, Buffer.alloc(32), questions, Date.now);
m.snapshot();

const pct = (hits: number | null, n: number) => (hits === null ? `fewer than ${MIN_COUPLES} couples` : `${((hits / n) * 100).toFixed(1)} % (${hits} of ${n})`);
const rows = m.history(30);
console.log("Evaluation (F-64): couples where both agreed. Goals for gate 2b: activation >= 50 %, habit >= 30 %, paying 3-5 %, sharing >= 10 %. Invite: share of new couples that started with the first question (no goal).\n");
for (const name of Object.keys(METRICS) as MetricName[]) {
  console.log(name);
  const mine = rows.filter((r) => r.name === name);
  if (mine.length === 0) console.log("  no data yet");
  for (const r of mine) console.log(`  ${r.day}  ${pct(r.hits, r.couples)}`);
}
// F-60: answer rate per wording variant (couples who got the question / both answered), today's figures.
const today = new Date().toISOString().slice(0, 10);
const ab = rows.filter((r) => r.name.startsWith("ab:") && r.day === today);
console.log("\nWording variants (F-60), last 30 days, couples where both agreed:");
if (ab.length === 0) console.log("  no data yet");
for (const r of ab) console.log(`  ${r.name.slice(3)}  ${pct(r.hits, r.couples)}`);

const reports = m.reports();
console.log("\nReports (F-62) per question and reason:");
if (reports.length === 0) console.log("  none");
for (const r of reports) console.log(`  ${r.question_id}  ${r.reason}  ${r.n}  (last ${r.last})`);
db.close();
