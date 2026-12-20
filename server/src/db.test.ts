import Database from "better-sqlite3";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, openDb } from "./db.js";

describe("migrations", () => {
  it("M18b keeps existing licenses when the license table is rebuilt", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mt-db-"));
    const raw = new Database(path.join(dir, "miteinander.db"));
    raw.pragma("foreign_keys = ON");
    for (let v = 0; v < 15; v++) raw.exec(MIGRATIONS[v]!);
    raw.pragma("user_version = 15");
    raw
      .prepare("INSERT INTO license (id, owner_claim, source, plan, status, ref, period_end, created_at, updated_at) VALUES ('l1', 'c1', 'stripe', 'year', 'active', 'sub_1', 99, 1, 2)")
      .run();
    raw.close();
    const db = openDb(dir);
    expect(db.prepare("SELECT id, owner_claim, source, plan, status, ref, period_end FROM license").all()).toEqual([
      { id: "l1", owner_claim: "c1", source: "stripe", plan: "year", status: "active", ref: "sub_1", period_end: 99 },
    ]);
    db.prepare("INSERT INTO license (id, owner_claim, source, plan, status, created_at, updated_at) VALUES ('l2', 'c2', 'gift', 'lifetime', 'active', 1, 1)").run();
    expect(() => db.prepare("INSERT INTO license (id, owner_claim, source, plan, status, created_at, updated_at) VALUES ('l3', 'c3', 'other', 'year', 'active', 1, 1)").run()).toThrow();
    expect(db.pragma("user_version", { simple: true })).toBe(MIGRATIONS.length);
    db.close();
  });
});
