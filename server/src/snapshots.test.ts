import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { openDb } from "./db.js";
import { snapshot } from "./snapshots.js";

describe("nightly snapshots (M21)", () => {
  it("writes one per day, keeps seven days and deletes older ones", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mt-snap-"));
    const db = openDb(dir);
    const day = Date.UTC(2026, 11, 20, 3);
    expect(await snapshot(db, dir, day)).toEqual({ written: true, removed: 0 });
    expect(await snapshot(db, dir, day + 3600_000)).toEqual({ written: false, removed: 0 });
    const snaps = path.join(dir, "snapshots");
    writeFileSync(path.join(snaps, "miteinander-2026-12-13.db"), "");
    writeFileSync(path.join(snaps, "miteinander-2026-12-14.db"), "");
    writeFileSync(path.join(snaps, "other.txt"), "");
    const r = await snapshot(db, dir, day + 86_400_000);
    expect(r).toEqual({ written: true, removed: 2 });
    expect(readdirSync(snaps).sort()).toEqual(["miteinander-2026-12-20.db", "miteinander-2026-12-21.db", "other.txt"]);
    // A snapshot is a complete, readable database.
    const copy = new Database(path.join(snaps, "miteinander-2026-12-20.db"), { readonly: true });
    expect(copy.pragma("user_version", { simple: true })).toBe(db.pragma("user_version", { simple: true }));
    copy.close();
    db.close();
    expect(existsSync(path.join(snaps, "miteinander-2026-12-20.db.part"))).toBe(false);
  });
});
