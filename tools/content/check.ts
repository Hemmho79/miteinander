// `npm run check:content`: form check of content/questions.json (M12). Exit code 1 on errors.
// Prints the counts per pool against the plan, per status, type and tag.
import { readFileSync } from "node:fs";
import path from "node:path";
import { checkCatalogue, TARGETS } from "../../server/src/shared/catalogue.js";
import type { Question } from "../../server/src/shared/logic.js";

const file = path.resolve(process.argv[2] ?? "content/questions.json");
const { questions } = JSON.parse(readFileSync(file, "utf8")) as { questions: Question[] };
const r = checkCatalogue(questions);

console.log(`${questions.length} questions in ${path.relative(process.cwd(), file)}`);
for (const [pool, target] of Object.entries(TARGETS)) console.log(`  ${pool.padEnd(10)} ${String(r.counts["pool"]![pool] ?? 0).padStart(4)} of ${target}`);
for (const k of ["status", "type", "tag"] as const) {
  console.log(`  ${k}: ${Object.entries(r.counts[k]!).map(([n, c]) => `${n} ${c}`).join(", ")}`);
}
const withAb = questions.filter((q) => q.ab).length;
console.log(`  second wording (F-60): ${withAb}`);
if (r.warnings.length) {
  console.log(`\n${r.warnings.length} warnings:`);
  for (const w of r.warnings.slice(0, 50)) console.log(`  ${w}`);
}
if (r.errors.length) {
  console.error(`\n${r.errors.length} errors:`);
  for (const e of r.errors) console.error(`  ${e}`);
  process.exit(1);
}
console.log("\nok");
