import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";

// Layout after `npm run build`: dist/server/index.js (this file), dist/web/ (static PWA).
const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "../web");

const host = process.env["HOST"] ?? "127.0.0.1";
const port = Number(process.env["PORT"] ?? 3100);
// dist/server/index.js -> ../../package.json (also present in the release tarball)
const pkg = JSON.parse(readFileSync(path.resolve(here, "../../package.json"), "utf8")) as { version: string };
const version = pkg.version;

// Privacy: never log request bodies or answers (see CLAUDE.md, rule 3).
const app = Fastify({
  logger: { level: process.env["LOG_LEVEL"] ?? "info" },
  trustProxy: true, // runs behind the YunoHost nginx reverse proxy
});

// Content-Security-Policy: everything from our own origin only (N-02, A-11).
// Extend script-src, frame-src and connect-src for Stripe when the payment element is added (M6).
const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

app.addHook("onSend", async (req, reply) => {
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("Referrer-Policy", "no-referrer");
  reply.header("X-Frame-Options", "DENY");
  reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  reply.header("Content-Security-Policy", csp);
  const url = req.url.split("?")[0] ?? "";
  if (url.startsWith("/api/")) {
    reply.header("Cache-Control", "no-store");
  } else if (url.startsWith("/assets/")) {
    // Vite adds a content hash to every file name in /assets.
    reply.header("Cache-Control", "public, max-age=31536000, immutable");
  } else {
    // index.html, sw.js, manifest, icons: always revalidate so updates arrive.
    reply.header("Cache-Control", "no-cache");
  }
});

app.get("/api/health", async () => ({ status: "ok", app: "miteinander", version }));

await app.register(fastifyStatic, { root: webRoot, cacheControl: false });

// Single-page app fallback; unknown API routes stay 404.
app.setNotFoundHandler((req, reply) => {
  if (req.url.startsWith("/api/")) {
    return reply.code(404).send({ error: "not_found" });
  }
  return reply.sendFile("index.html");
});

try {
  await app.listen({ host, port });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
