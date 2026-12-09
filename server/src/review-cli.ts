// `npm run review -- <command>` on the server (M18f): sign-in for the review tool.
//   link    prints a one-time sign-in link (15 minutes); only its hash is stored
//   logout  ends every review session and unused link
// Opens the database in DATA_DIR with the keys from secrets.env; no network.
import { existsSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.js";
import { openDb } from "./db.js";
import { LINK_MINUTES, ReviewService, SESSION_DAYS } from "./review.js";

const [cmd] = process.argv.slice(2);
const dataDir = path.resolve(process.env["DATA_DIR"] ?? "./data");
if (!existsSync(path.join(dataDir, "miteinander.db"))) {
  console.error(`No database in ${dataDir}. Set DATA_DIR to the app's data folder.`);
  process.exit(1);
}
const cfg = loadConfig();
const db = openDb(cfg.dataDir);
const review = new ReviewService(db, cfg.hashKey, { questions: [], quiz: [], ideas: [] });

if (cmd === "link") {
  const code = review.createLink();
  // The code goes in the fragment (#), so it never reaches a server log.
  console.log(`${cfg.publicUrl}/pruefen#code=${code}`);
  console.log(`Valid once, for ${LINK_MINUTES} minutes. It signs in this device for ${SESSION_DAYS} days.`);
} else if (cmd === "logout") {
  console.log(`Ended ${review.signOutAll()} review session(s).`);
} else {
  console.error("Usage: npm run review -- link | logout");
  process.exit(1);
}
db.close();
