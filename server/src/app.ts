// Fastify app factory: used by index.ts and by the tests (inject).
import { readFileSync } from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import type { Config } from "./config.js";
import { Couples, VOICE_MAX_BYTES, type Auth, type Fail } from "./couples.js";
import type { DB } from "./db.js";
import { EventHub } from "./events.js";
import { FailureLimiter } from "./ratelimit.js";
import type { Question } from "./shared/logic.js";
import { FakePayments, type Payments } from "./payments.js";
import { PlusService } from "./plus.js";
import { VacationService } from "./vacation.js";

export interface AppOptions {
  cfg: Pick<Config, "hashKey" | "dataKey" | "logLevel">;
  db: DB;
  questions: Question[];
  version: string;
  webRoot?: string;
  now?: () => number;
  logger?: boolean;
  /** M6: payment provider; null means "off" (nothing can be bought yet). */
  payments?: Payments | null;
  /** F-55: trial days after pairing. */
  trialDays?: number;
  /** Tests capture the log here to prove it holds no personal data. */
  logStream?: { write: (line: string) => void };
}

// Content-Security-Policy: everything from our own origin only (N-02, A-11). With real Stripe
// payments (M6) exactly Stripe's hosts are added, as Stripe documents for the Payment Element.
const STRIPE_CSP = { script: " https://js.stripe.com", frame: "https://js.stripe.com https://hooks.stripe.com", connect: " https://api.stripe.com" };
const csp = (stripe: boolean) => [
  "default-src 'self'",
  `script-src 'self'${stripe ? STRIPE_CSP.script : ""}`,
  "style-src 'self'",
  "img-src 'self'",
  // Voice notes play from blob: URLs created on the device (F-11).
  "media-src 'self' blob:",
  "font-src 'self'",
  `connect-src 'self'${stripe ? STRIPE_CSP.connect : ""}`,
  ...(stripe ? [`frame-src ${STRIPE_CSP.frame}`] : []),
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const STATUS: Record<Fail["error"], number> = {
  invalid_name: 400,
  invalid_key: 400,
  invalid_answer: 400,
  invalid: 400,
  too_large: 413,
  expired: 410,
  full: 409,
  locked: 409,
  not_found: 404,
  consent_required: 409,
};
const PLUS_STATUS: Record<string, number> = {
  invalid: 400,
  not_found: 404,
  already: 409,
  claim_required: 409,
  not_owner: 403,
  unavailable: 503,
  locked: 409,
};

function isFail(x: unknown): x is Fail {
  return typeof x === "object" && x !== null && "error" in x;
}

export function loadQuestions(file: string): Question[] {
  return (JSON.parse(readFileSync(file, "utf8")) as { questions: Question[] }).questions;
}

export async function buildApp(opts: AppOptions): Promise<{ app: FastifyInstance; couples: Couples; hub: EventHub; plus: PlusService }> {
  const now = opts.now ?? Date.now;
  const hub = new EventHub();
  const couples = new Couples(opts.db, opts.cfg, opts.questions, hub, now);
  const payments = opts.payments ?? null;
  const plus = new PlusService(opts.db, { hashKey: opts.cfg.hashKey, trialDays: opts.trialDays ?? 14 }, payments, hub, now);
  const vacation = new VacationService(opts.db, opts.cfg.dataKey, hub, now);
  const CSP = csp(payments?.mode === "stripe");
  // N-06: 10 wrong passphrases per IP in 15 minutes, 300 in total, then 429 until the window passes.
  const limiter = new FailureLimiter({ perKey: 10, global: 300, windowMs: 15 * 60 * 1000, now });
  const createLimiter = new FailureLimiter({ perKey: 20, global: 1000, windowMs: 60 * 60 * 1000, now });

  const app = Fastify({
    // Privacy: the default request log has method, URL and status only. No route carries
    // secrets or personal data in its URL; bodies are never logged (CLAUDE.md rule 3).
    logger:
      opts.logger === false
        ? false
        : opts.logStream
          ? { level: opts.cfg.logLevel, stream: opts.logStream }
          : { level: opts.cfg.logLevel },
    // Only the local YunoHost nginx is trusted; req.ip is then the address nginx appended,
    // never one a client wrote into X-Forwarded-For itself (N-06 rate limit).
    trustProxy: ["127.0.0.1", "::1"],
    bodyLimit: 128 * 1024,
  });

  app.addHook("onSend", async (req, reply) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
    reply.header("Content-Security-Policy", CSP);
    const url = req.url.split("?")[0] ?? "";
    if (url.startsWith("/api/")) {
      reply.header("Cache-Control", "no-store");
    } else if (url.startsWith("/assets/")) {
      reply.header("Cache-Control", "public, max-age=31536000, immutable");
    } else {
      reply.header("Cache-Control", "no-cache");
    }
  });

  const send = (reply: FastifyReply, result: unknown) => {
    if (isFail(result)) return reply.code(STATUS[result.error]).send(result);
    return reply.send(result);
  };

  const auth = (req: FastifyRequest): Auth | null => {
    const h = req.headers.authorization;
    return h?.startsWith("Bearer ") ? couples.authenticate(h.slice(7)) : null;
  };

  const withAuth =
    (handler: (a: Auth, req: FastifyRequest, reply: FastifyReply) => unknown) => async (req: FastifyRequest, reply: FastifyReply) => {
      const a = auth(req);
      if (!a) return reply.code(401).send({ error: "unauthorized" });
      return handler(a, req, reply);
    };

  /** Shared Plus parts after the trial (A-21): answering, reacting, voice notes. Reading stays free. */
  const withPlus =
    (handler: (a: Auth, req: FastifyRequest, reply: FastifyReply) => unknown) => async (req: FastifyRequest, reply: FastifyReply) => {
      const a = auth(req);
      if (!a) return reply.code(401).send({ error: "unauthorized" });
      if (!plus.allowed(a)) return reply.code(402).send({ error: "plus_required" });
      return handler(a, req, reply);
    };

  /** Passphrase attempts: counted per IP, failures limited (N-06). */
  const guarded = (fn: (body: Record<string, unknown>) => unknown) => async (req: FastifyRequest, reply: FastifyReply) => {
    if (limiter.blocked(req.ip)) return reply.code(429).header("Retry-After", "900").send({ error: "rate_limited" });
    const result = fn((req.body ?? {}) as Record<string, unknown>);
    if (isFail(result) && (result.error === "invalid" || result.error === "full" || result.error === "expired")) limiter.fail(req.ip);
    return send(reply, result);
  };

  const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;

  app.get("/api/health", async () => ({ status: "ok", app: "miteinander", version: opts.version }));

  app.post("/api/pair/create", async (req, reply) => {
    if (createLimiter.blocked(req.ip)) return reply.code(429).header("Retry-After", "3600").send({ error: "rate_limited" });
    const b = body(req);
    const result = couples.create({ name: b["name"], tz: b["tz"], personalAuth: b["personalAuth"] });
    if (!isFail(result)) createLimiter.fail(req.ip); // counts creations, not failures
    return send(reply, result);
  });
  app.post("/api/pair/preview", guarded((b) => couples.preview(b["passphrase"])));
  app.post("/api/pair/join", guarded((b) => couples.join({ passphrase: b["passphrase"], name: b["name"], personalAuth: b["personalAuth"] })));
  app.post("/api/pair/recover", guarded((b) => couples.recover({ passphrase: b["passphrase"], personalAuth: b["personalAuth"] })));
  app.post("/api/pair/renew", withAuth((a, _req, reply) => send(reply, couples.renewInvite(a))));

  app.get("/api/me", withAuth((a) => couples.me(a)));
  app.delete("/api/device", withAuth((a, _req, reply) => {
    couples.logout(a);
    return reply.code(204).send();
  }));

  app.get("/api/today", withAuth((a) => couples.todayView(a)));
  app.put("/api/today/answer", withPlus((a, req, reply) => send(reply, couples.answer(a, body(req)["value"]))));
  app.put("/api/today/reaction", withPlus((a, req, reply) => send(reply, couples.react(a, body(req)["emoji"] ?? null))));
  app.get("/api/history", withAuth((a) => couples.history(a)));

  // Voice note (F-11): raw audio body, length in a header. Never logged.
  app.addContentTypeParser(/^audio\//, { parseAs: "buffer", bodyLimit: VOICE_MAX_BYTES }, (_req, body, done) => done(null, body));
  app.put("/api/today/voice", withPlus((a, req, reply) =>
    send(reply, couples.voicePut(a, { mime: req.headers["content-type"], durationMs: req.headers["x-duration-ms"], data: req.body })),
  ));
  app.delete("/api/today/voice", withAuth((a, _req, reply) => send(reply, couples.voiceDelete(a))));
  app.get("/api/voice/:date/:who", withAuth((a, req, reply) => {
    const p = req.params as { date?: string; who?: string };
    const r = couples.voiceGet(a, p.date, p.who);
    if (isFail(r)) return send(reply, r);
    return reply.header("Content-Type", r.mime).send(r.data);
  }));

  // Couple configuration (F-81 to F-84). Contents are never logged.
  const config = couples.config;
  app.get("/api/config", withAuth((a) => config.view(a)));
  app.put("/api/config/name", withAuth((a, req, reply) => send(reply, config.setName(a, body(req)["name"]))));
  app.put("/api/config/profile", withAuth((a, req, reply) => send(reply, config.setProfile(a, body(req)["patch"]))));
  app.put("/api/config/consent", withAuth((a, req, reply) => send(reply, config.setConsent(a, body(req)["step"], body(req)["granted"]))));
  app.post("/api/config/propose", withAuth((a, req, reply) => send(reply, config.propose(a, body(req)["field"], body(req)["value"]))));
  app.post("/api/config/accept", withAuth((a, req, reply) => send(reply, config.accept(a, body(req)["field"]))));
  app.post("/api/config/reject", withAuth((a, req, reply) => send(reply, config.reject(a, body(req)["field"]))));
  app.post("/api/config/remove", withAuth((a, req, reply) => send(reply, config.removeShared(a, body(req)["field"]))));
  app.post("/api/config/finish", withAuth((a) => config.finish(a)));

  app.get("/api/export", withAuth((a, _req, reply) => {
    void reply.header("Cache-Control", "no-store");
    return { ...couples.exportMine(a), vacation: vacation.exportMine(a) };
  }));

  // ---------- vacation planning (M7, F-88.8) ----------
  // Changing a plan is Plus after the trial (like answering); reading and deleting stay free.
  const vSend = (reply: FastifyReply, r: unknown) =>
    isFail(r) ? reply.code(PLUS_STATUS[(r as { error: string }).error] ?? 400).send(r) : reply.send(r);
  const planId = (req: FastifyRequest) => (req.params as { id?: string }).id;
  app.get("/api/vacation", withAuth((a, _req, reply) => {
    void reply.header("Cache-Control", "no-store");
    return vacation.list(a);
  }));
  app.post("/api/vacation", withPlus((a, req, reply) => vSend(reply, vacation.create(a, body(req)["from"], body(req)["to"]))));
  app.put("/api/vacation/:id/mine", withPlus((a, req, reply) => vSend(reply, vacation.setMine(a, planId(req), body(req)))));
  app.put("/api/vacation/:id/done", withPlus((a, req, reply) => vSend(reply, vacation.setDone(a, planId(req), body(req)["done"]))));
  app.put("/api/vacation/:id/proposal", withPlus((a, req, reply) => vSend(reply, vacation.propose(a, planId(req), body(req)["days"]))));
  app.post("/api/vacation/:id/accept", withPlus((a, req, reply) => vSend(reply, vacation.accept(a, planId(req), body(req)["version"]))));
  app.delete("/api/vacation/:id", withAuth((a, req, reply) => vSend(reply, vacation.remove(a, planId(req)))));
  // ?account=1 is the account deletion (F-43): it also ends the payer's subscription at once.
  app.delete("/api/couple", withAuth(async (a, req, reply) => {
    await plus.beforeUnpair(a, (req.query as Record<string, string>)["account"] === "1");
    couples.unpair(a);
    return reply.code(204).send();
  }));

  // ---------- Plus (M6) ----------
  const plusSend = (reply: FastifyReply, r: unknown) =>
    isFail(r) ? reply.code(PLUS_STATUS[(r as { error: string }).error] ?? 400).send(r) : reply.send(r);
  app.get("/api/plus", withAuth((a) => plus.state(a)));
  app.post("/api/plus/claim", withAuth((a, req, reply) => plusSend(reply, plus.registerClaim(a, body(req)["claim"]))));
  app.post("/api/plus/checkout", withAuth(async (a, req, reply) => plusSend(reply, await plus.checkout(a, body(req)["plan"], body(req)["email"]))));
  app.post("/api/plus/cancel", withAuth(async (a, req, reply) => plusSend(reply, await plus.setCancel(a, body(req)["cancel"] !== false))));
  if (payments instanceof FakePayments) {
    // Development and tests only: stands in for the payment form and Stripe's webhook.
    app.post("/api/plus/fake-pay", withAuth(async (a, req, reply) => {
      const state = await plus.state(a);
      const ref = body(req)["ref"];
      const own = typeof ref === "string" && (opts.db.prepare("SELECT 1 FROM license l JOIN member m ON m.claim_hash = l.owner_claim WHERE l.ref = ? AND m.id = ?").get(ref, a.memberId));
      if (!own || !state.paired) return reply.code(404).send({ error: "not_found" });
      const ev = payments.pay(ref);
      plus.webhook(ev.body, ev.signature);
      return plus.state(a);
    }));
  }
  // Provider webhook: raw body, signature checked before anything is read.
  await app.register(async (inst) => {
    inst.addContentTypeParser("application/json", { parseAs: "buffer" }, (_req, raw, done) => done(null, raw));
    inst.post("/api/payments/webhook", async (req, reply) => {
      const sig = (req.headers["stripe-signature"] ?? req.headers["x-fake-signature"]) as string | undefined;
      const r = plus.webhook(req.body as Buffer, sig);
      return r === "ok" ? reply.send({ received: true }) : reply.code(400).send({ error: "invalid" });
    });
  });

  app.get("/api/vault", withAuth((a) => couples.vaultGet(a)));
  app.put("/api/vault", withAuth((a, req, reply) => send(reply, couples.vaultPut(a, body(req)["data"]))));

  // Live signals (server-sent events). Content-free: clients re-fetch /api/today.
  app.get("/api/events", withAuth((a, req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 5000\n\n");
    const unsubscribe = hub.subscribe(a.groupId, (event) => {
      res.write(`event: ${event}\ndata: {}\n\n`);
      // After unpairing the device has no access any more: close the stream.
      if (event === "unpaired") res.end();
    });
    const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
    req.raw.on("close", () => {
      clearInterval(ping);
      unsubscribe();
    });
  }));

  if (opts.webRoot) {
    await app.register(fastifyStatic, { root: opts.webRoot, cacheControl: false });
  }

  // Single-page app fallback; unknown API routes stay 404.
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith("/api/") || !opts.webRoot) return reply.code(404).send({ error: "not_found" });
    return reply.sendFile("index.html");
  });

  return { app, couples, hub, plus };
}

export function webRootFrom(dir: string): string {
  return path.resolve(dir, "../web");
}
