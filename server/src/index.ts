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

// Conservative defaults. Extend the CSP when Stripe (embedded payment element) is added.
app.addHook("onSend", async (req, reply) => {
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("Referrer-Policy", "no-referrer");
  reply.header("X-Frame-Options", "DENY");
  reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (req.url.startsWith("/api/")) {
    reply.header("Cache-Control", "no-store");
  }
});

app.get("/api/health", async () => ({ status: "ok", app: "miteinander", version }));

await app.register(fastifyStatic, { root: webRoot });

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
