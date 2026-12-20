// Nightly snapshots of the database in the data folder (M21, decision of 9 December 2026).
// They guard against mistakes and broken updates, not against losing the whole disk: for that,
// YunoHost backups go off the server, encrypted (doc/ADMIN.md). A snapshot older than seven days
// is deleted, so data of an unpaired couple is gone from them after seven days at the latest;
// the separation notice says so (F-42). Snapshots hold only what the database holds: client-side
// encrypted data stays unreadable in them.
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import type { DB } from "./db.js";

export const KEEP_DAYS = 7;
const NAME = /^miteinander-(\d{4}-\d{2}-\d{2})\.db$/;

function day(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Writes today's snapshot if missing and removes those older than KEEP_DAYS. */
export async function snapshot(db: DB, dataDir: string, now: number): Promise<{ written: boolean; removed: number }> {
  const dir = path.join(dataDir, "snapshots");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const today = day(now);
  const existing = readdirSync(dir).filter((f) => NAME.test(f));
  let written = false;
  if (!existing.includes(`miteinander-${today}.db`)) {
    const target = path.join(dir, `miteinander-${today}.db`);
    const partial = `${target}.part`;
    rmSync(partial, { force: true });
    await db.backup(partial);
    // Rename only when complete, so a crash never leaves a half snapshot under the real name.
    renameSync(partial, target);
    written = true;
  }
  const oldest = day(now - (KEEP_DAYS - 1) * 86_400_000);
  let removed = 0;
  for (const f of readdirSync(dir)) {
    const m = NAME.exec(f);
    if (m && m[1]! < oldest) {
      rmSync(path.join(dir, f), { force: true });
      removed++;
    }
  }
  return { written, removed };
}
