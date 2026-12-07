// Android app (M9, A-06): Digital Asset Links from the configuration, nothing without it.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDb } from "./db.js";

const FP = Array.from({ length: 32 }, (_, i) => (i * 7).toString(16).padStart(2, "0").toUpperCase()).join(":");

describe("Android", () => {
  it("reads package and fingerprints from the configuration and refuses bad values", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mt-android-"));
    try {
      const base = { DATA_DIR: dir };
      expect(loadConfig(base).android).toBeNull();
      expect(loadConfig({ ...base, MT_ANDROID_PACKAGE: "app.miteinander.twa", MT_ANDROID_CERT_SHA256: `${FP.toLowerCase()}, nonsense` }).android).toEqual({
        packageName: "app.miteinander.twa",
        fingerprints: [FP],
      });
      expect(loadConfig({ ...base, MT_ANDROID_PACKAGE: "no package", MT_ANDROID_CERT_SHA256: FP }).android).toBeNull();
      expect(loadConfig({ ...base, MT_ANDROID_PACKAGE: "app.x", MT_ANDROID_CERT_SHA256: "AB:CD" }).android).toBeNull();
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("serves assetlinks.json only when configured", async () => {
    const make = (android: { packageName: string; fingerprints: string[] } | null) =>
      buildApp({ cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" }, db: openDb(":memory:"), questions: [], version: "t", logger: false, android });
    const off = (await make(null)).app;
    expect((await off.inject({ url: "/.well-known/assetlinks.json" })).statusCode).toBe(404);
    const on = (await make({ packageName: "app.miteinander.twa", fingerprints: [FP] })).app;
    const r = await on.inject({ url: "/.well-known/assetlinks.json" });
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toContain("application/json");
    expect(r.json()).toEqual([
      { relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "app.miteinander.twa", sha256_cert_fingerprints: [FP] } },
    ]);
    await off.close();
    await on.close();
  });
});
