// M9 hardening: static files cannot leave the web folder, every response has the security
// headers, made-up tokens and oversized bodies are refused, errors say nothing internal.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";
import { openDb } from "./db.js";

let app: FastifyInstance;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "mt-hard-"));
  mkdirSync(path.join(dir, "web"));
  writeFileSync(path.join(dir, "web", "index.html"), "<!doctype html><title>app</title>");
  writeFileSync(path.join(dir, "secrets.env"), "MT_DATA_KEY=topsecret");
  writeFileSync(path.join(dir, "web", ".hidden"), "hidden");
  // Pre-compressed copies as tools/precompress.mjs writes them at build time.
  mkdirSync(path.join(dir, "web", "assets"));
  const js = "console.log('app');".repeat(100);
  writeFileSync(path.join(dir, "web", "assets", "app.js"), js);
  writeFileSync(path.join(dir, "web", "assets", "app.js.br"), brotliCompressSync(js));
  writeFileSync(path.join(dir, "web", "assets", "app.js.gz"), gzipSync(js));
  writeFileSync(path.join(dir, "web", "index.html.gz"), gzipSync("<!doctype html><title>app</title>"));
  ({ app } = await buildApp({
    cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
    db: openDb(":memory:"),
    questions: [],
    version: "t",
    logger: false,
    webRoot: path.join(dir, "web"),
  }));
});
afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true });
});

describe("hardening", () => {
  it("never serves files outside the web folder or hidden files", async () => {
    for (const url of ["/../secrets.env", "/..%2fsecrets.env", "/%2e%2e/secrets.env", "/..%5csecrets.env", "/web/../secrets.env", "/.hidden", "/%2ehidden"]) {
      const r = await app.inject({ url });
      expect(r.body, url).not.toContain("topsecret");
      expect(r.body, url).not.toBe("hidden");
    }
  });

  it("sends the security headers on pages, API answers and errors", async () => {
    for (const url of ["/", "/api/health", "/api/nothing", "/api/me"]) {
      const h = (await app.inject({ url })).headers;
      expect(h["content-security-policy"], url).toContain("frame-ancestors 'none'");
      expect(h["x-content-type-options"], url).toBe("nosniff");
      expect(h["referrer-policy"], url).toBe("no-referrer");
      expect(h["x-frame-options"], url).toBe("DENY");
    }
  });

  it("sends the pre-compressed copy the browser accepts, API answers stay uncompressed", async () => {
    const br = await app.inject({ url: "/assets/app.js", headers: { "accept-encoding": "gzip, deflate, br" } });
    expect(br.headers["content-encoding"]).toBe("br");
    expect(br.headers["content-type"]).toContain("javascript");
    expect(br.headers["cache-control"]).toContain("immutable");
    expect(String(br.headers["vary"])).toMatch(/accept-encoding/i);
    const gz = await app.inject({ url: "/assets/app.js", headers: { "accept-encoding": "gzip" } });
    expect(gz.headers["content-encoding"]).toBe("gzip");
    const plain = await app.inject({ url: "/assets/app.js", headers: { "accept-encoding": "identity" } });
    expect(plain.headers["content-encoding"]).toBeUndefined();
    expect(plain.body).toContain("console.log");
    const page = await app.inject({ url: "/", headers: { "accept-encoding": "gzip" } });
    expect(page.headers["content-encoding"]).toBe("gzip");
    expect(page.headers["cache-control"]).toBe("no-cache");
    const api = await app.inject({ url: "/api/health", headers: { "accept-encoding": "gzip, br" } });
    expect(api.headers["content-encoding"]).toBeUndefined();
  });

  it("refuses made-up tokens and bad authorization headers", async () => {
    for (const authorization of ["Bearer x", `Bearer ${"a".repeat(43)}`, `Bearer ${"a".repeat(5000)}`, "Basic abc", "Bearer "])
      expect((await app.inject({ url: "/api/me", headers: { authorization } })).statusCode).toBe(401);
  });

  it("refuses oversized bodies and broken JSON without internal details", async () => {
    const big = await app.inject({ method: "POST", url: "/api/pair/create", headers: { "content-type": "application/json" }, payload: JSON.stringify({ name: "x".repeat(200_000) }) });
    expect(big.statusCode).toBe(413);
    const broken = await app.inject({ method: "POST", url: "/api/pair/create", headers: { "content-type": "application/json" }, payload: "{nope" });
    expect(broken.statusCode).toBe(400);
    expect(broken.body).not.toMatch(/at .*\.js|node_modules|stack/i);
  });

  it("logs no IP address and no query string", async () => {
    const lines: string[] = [];
    const logged = (
      await buildApp({
        cfg: { hashKey: randomBytes(32), dataKey: randomBytes(32), logLevel: "info" },
        db: openDb(":memory:"),
        questions: [],
        version: "t",
        logStream: { write: (l: string) => void lines.push(l) },
      })
    ).app;
    await logged.inject({ url: "/api/health?secret=1", remoteAddress: "203.0.113.77" });
    await logged.close();
    const all = lines.join("\n");
    expect(all).toContain("/api/health");
    expect(all).not.toContain("203.0.113.77");
    expect(all).not.toContain("secret=1");
  });

  it("limits wrong passphrases per address (N-06)", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await app.inject({ method: "POST", url: "/api/pair/recover", remoteAddress: "203.0.113.9", payload: { passphrase: "a b c d e f", personalAuth: randomBytes(32).toString("base64url") } });
      codes.push(r.statusCode);
    }
    expect(codes.slice(0, 10).every((c) => c === 400)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
  });
});
