// `npm run gift -- <command>` on the server (M18b): test codes for Plus as a gift.
//   test [year|lifetime]  creates a test code and prints it once (only its hash is stored)
//   remove-test           removes all test codes and the Plus redeemed with them
//   list                  counts per source and status, never a code
// Opens the database in DATA_DIR with the keys from secrets.env; no network.
import { existsSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.js";
import { openDb } from "./db.js";
import { createTestGift, giftSummary, removeTestGifts } from "./gifts.js";
import { formatGift, GIFT_PLANS, type GiftPlan } from "./shared/gift.js";

const [cmd, arg] = process.argv.slice(2);
const dataDir = path.resolve(process.env["DATA_DIR"] ?? "./data");
if (!existsSync(path.join(dataDir, "miteinander.db"))) {
  console.error(`No database in ${dataDir}. Set DATA_DIR to the app's data folder.`);
  process.exit(1);
}
const cfg = loadConfig();
const db = openDb(cfg.dataDir);

if (cmd === "test") {
  const plan = (arg ?? "year") as GiftPlan;
  if (!GIFT_PLANS.includes(plan)) {
    console.error("Plan must be year or lifetime.");
    process.exit(1);
  }
  const code = createTestGift(db, cfg.hashKey, plan);
  console.log(`Test code (${plan}, single use, marked as test): ${formatGift(code)}`);
  console.log("Redeem it under Plus. Remove all test codes and their Plus with: npm run gift -- remove-test");
} else if (cmd === "remove-test") {
  const r = removeTestGifts(db);
  console.log(`Removed ${r.gifts} test code(s) and ${r.licenses} Plus license(s) redeemed with them.`);
} else if (cmd === "list") {
  const rows = giftSummary(db);
  if (rows.length === 0) console.log("No gift codes.");
  for (const r of rows) console.log(`${r.source}\t${r.status}\t${r.n}`);
} else {
  console.error("Usage: npm run gift -- test [year|lifetime] | remove-test | list");
  process.exit(1);
}
db.close();
