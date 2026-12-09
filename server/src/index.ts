import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp, loadQuestions } from "./app.js";
import { loadIdeas } from "./ideas.js";
import { fakeModesInProduction, loadConfig } from "./config.js";
import { openDb } from "./db.js";
import { createOidc } from "./google.js";
import { approvedShortfall, MIN_APPROVED_BASE } from "./shared/catalogue.js";
import { createPayments } from "./payments.js";
import { snapshot } from "./snapshots.js";
import type { Entry } from "./review.js";

// Layout after `npm run build`: dist/server/index.js (this file), dist/web/ (static PWA),
// content/ (question catalogue) and package.json two levels up. Same with tsx in development.
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };

const cfg = loadConfig();
const questions = loadQuestions(path.join(root, "content/questions.json"));
const fakes = fakeModesInProduction(cfg, process.env["NODE_ENV"]);
if (fakes.length) {
  console.error(`Development stand-ins are not allowed in production: ${fakes.join(", ")}. Remove them from secrets.env.`);
  process.exit(1);
}
const db = openDb(cfg.dataDir);
const { app } = await buildApp({
  cfg,
  db,
  questions,
  ideas: loadIdeas(path.join(root, "content/ideas.json")),
  quiz: (JSON.parse(readFileSync(path.join(root, "content/quiz.json"), "utf8")) as { questions: Entry[] }).questions,
  content: cfg.content,
  version: pkg.version,
  webRoot: path.join(root, "dist/web"),
  payments: createPayments(cfg.payments),
  trialDays: cfg.trialDays,
  google: createOidc(cfg.google, Date.now),
  publicUrl: cfg.publicUrl,
  android: cfg.android,
  play: cfg.play,
  push: { mode: cfg.push, vapidPrivateKey: cfg.vapidPrivateKey, intervalMs: 60_000 },
  supportEmail: cfg.supportEmail,
  maxCouples: cfg.maxCouples,
  metricsIntervalMs: 60 * 60_000,
});

// A-12 and Tor 2a: in production only reviewed questions are served, and at least 90 days of
// reviewed base questions must exist. Otherwise refuse to start rather than run dry after a few
// days; MT_CONTENT=all is the explicit choice for test and beta operation with drafts. Counted
// after buildApp, so the decisions of the review tool (M18f, in the data folder) count too.
const missing = cfg.content === "approved" ? approvedShortfall(questions) : 0;
if (missing) {
  console.error(
    `Only ${MIN_APPROVED_BASE - missing} approved base questions, at least ${MIN_APPROVED_BASE} are needed. ` +
      "Approve more at /pruefen, or set MT_CONTENT=all in secrets.env for test or beta operation (see doc/ADMIN.md).",
  );
  await app.close();
  db.close();
  process.exit(1);
}

// M21: a snapshot per night in the data folder, kept seven days. Errors are logged without content.
const takeSnapshot = () =>
  snapshot(db, cfg.dataDir, Date.now()).catch((e: unknown) => app.log.error(`Snapshot failed: ${(e as { code?: string }).code ?? "error"}`));
void takeSnapshot();
const snapshotTimer = setInterval(() => void takeSnapshot(), 60 * 60_000);
snapshotTimer.unref();

const shutdown = async () => {
  clearInterval(snapshotTimer);
  await app.close();
  db.close();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());

try {
  await app.listen({ host: cfg.host, port: cfg.port });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
