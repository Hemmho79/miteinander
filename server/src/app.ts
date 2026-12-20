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
import type { ContentMode, Question } from "./shared/logic.js";
import { GoogleService, type OidcProvider } from "./google.js";
import { FakePayments, type Payments } from "./payments.js";
import { createPlay, FakePlay, type PlayConfig } from "./play.js";
import { loadVapid, ReminderService, type PushMode, type PushSender } from "./push.js";
import { MetricsService } from "./metrics.js";
import { GiftService } from "./gifts.js";
import { CardShareService, ShareService } from "./share.js";
import { YearService } from "./year.js";
import { PlusService } from "./plus.js";
import { VacationService } from "./vacation.js";
import { PreferencesService } from "./preferences.js";
import { IdeasService } from "./ideas.js";
import type { Idea } from "./shared/ideas.js";
import { PasskeyService } from "./passkey.js";
import { RemoteQuizService } from "./quiz.js";
import { OwnQuestionService } from "./ownq.js";
import { CheckinService } from "./checkin.js";
import { HouseService } from "./house.js";
import { SpecialDayService } from "./days.js";
import { WishService } from "./wishes.js";
import { StoryService } from "./story.js";
import { CoupleTimeService } from "./coupletime.js";
import type { QuizQuestion } from "./shared/quiz.js";
import { REVIEW_COOKIE, ReviewService, reviewToken, SESSION_DAYS, type Entry } from "./review.js";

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
  /** M8: Google sign-in provider (F-08); null or missing means "off". */
  google?: { provider: OidcProvider; clientId: string } | null;
  /** Public address without trailing slash (Google redirect URI). */
  publicUrl?: string;
  /** M9: Web Push for reminders; missing means "off". */
  push?: { mode: PushMode; vapidPrivateKey: string; sender?: PushSender; intervalMs?: number };
  /** M9: Google Play Billing in the Android app (F-52); missing means "off". */
  play?: PlayConfig;
  /** M9: Android app for the Digital Asset Links file; null means no Android app yet. */
  android?: { packageName: string; fingerprints: string[] } | null;
  /** M10: support address (F-62), from secrets.env; null hides the contact. */
  supportEmail?: string | null;
  /** M10: how often the daily aggregates are refreshed (F-64); missing means only on demand. */
  metricsIntervalMs?: number;
  /** M14: beta limit of couples; missing or null means no limit. */
  maxCouples?: number | null;
  /** M12: which questions are served (A-12); default "all" (tests, development). */
  content?: ContentMode;
  /** M17a: idea catalogue (F-93); same content rule as the questions. */
  ideas?: Idea[];
  /** M18f: quiz catalogue, only for the review tool (the quiz itself runs on the device). */
  quiz?: Entry[];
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
  // Share card previews (M11) are blob: URLs drawn on the device.
  "img-src 'self' blob:",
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

/** Request line for the log: method and path only. No query string, no headers and no IP
 *  address (M9, data minimisation: the rate limit keeps addresses in memory only). */
function logReq(req: { method: string; url: string }) {
  return { method: req.method, url: req.url.split("?")[0] };
}

function isFail(x: unknown): x is Fail {
  return typeof x === "object" && x !== null && "error" in x;
}

export function loadQuestions(file: string): Question[] {
  return (JSON.parse(readFileSync(file, "utf8")) as { questions: Question[] }).questions;
}

export async function buildApp(
  opts: AppOptions,
): Promise<{ app: FastifyInstance; couples: Couples; hub: EventHub; plus: PlusService; play: ReturnType<typeof createPlay>; metrics: MetricsService }> {
  const now = opts.now ?? Date.now;
  const hub = new EventHub();
  const couples = new Couples(opts.db, opts.cfg, opts.questions, hub, now, opts.content ?? "all");
  const payments = opts.payments ?? null;
  const play = createPlay(opts.play ?? { mode: "off" }, now);
  const plus = new PlusService(opts.db, { hashKey: opts.cfg.hashKey, trialDays: opts.trialDays ?? 14 }, payments, hub, now, play);
  const metrics = new MetricsService(opts.db, opts.cfg.hashKey, opts.questions, now, (opts.ideas ?? []).map((i) => i.id));
  const share = new ShareService(opts.db, hub, now);
  const vacation = new VacationService(opts.db, opts.cfg.dataKey, hub, now);
  const year = new YearService(opts.db, vacation, now);
  // M18c: a heart day can be shared while its kind is agreed; a year while it has numbers.
  const cards = new CardShareService(opts.db, hub, now, (a, subject) => {
    const [kind, x, day] = subject.split(":");
    if (kind === "year") return year.get(a, Number(x)) !== null;
    return !("error" in vacation.dayInfo(a, x, day));
  });
  const preferences = new PreferencesService(opts.db, opts.cfg.dataKey, hub, now);
  const ideas = new IdeasService(opts.db, opts.cfg.dataKey, hub, preferences, vacation, opts.ideas ?? [], opts.content ?? "all", now);
  const google = new GoogleService(
    opts.db,
    opts.cfg,
    opts.google ?? null,
    `${opts.publicUrl ?? ""}/api/google/callback`,
    now,
    (memberId) => couples.addDevice(memberId),
    (memberId, personalAuth) => couples.checkPersonal(memberId, personalAuth),
  );
  const reminders = new ReminderService(
    opts.db,
    opts.cfg.dataKey,
    opts.push?.mode ?? "off",
    opts.push && opts.push.mode !== "off" ? loadVapid(opts.push.vapidPrivateKey) : null,
    opts.publicUrl?.startsWith("https://") ? opts.publicUrl : "https://miteinander.invalid",
    now,
    opts.push?.sender,
    (groupId, memberId) => [...config.importantDates(groupId, memberId), ...days.agreedDates(groupId)],
  );
  const passkeys = new PasskeyService(opts.db, opts.cfg.hashKey, opts.publicUrl ?? "", now, (memberId) => couples.addDevice(memberId));
  const CSP = csp(payments?.mode === "stripe");
  // N-06: 10 wrong passphrases per IP in 15 minutes, 300 in total, then 429 until the window passes.
  const limiter = new FailureLimiter({ perKey: 10, global: 300, windowMs: 15 * 60 * 1000, now });
  const createLimiter = new FailureLimiter({ perKey: 20, global: 1000, windowMs: 60 * 60 * 1000, now });
  // M14: passkey challenges handed out without sign-in, so a flood cannot push out real ones.
  const challengeLimiter = new FailureLimiter({ perKey: 60, global: 2000, windowMs: 15 * 60 * 1000, now });
  // M14: live streams per person; a few devices are normal, hundreds are not.
  const MAX_STREAMS = 8;
  const streams = new Map<string, number>();

  const app = Fastify({
    // Privacy: the request log has method, path and status only. The query string is cut off,
    // because Google's callback carries a code and a state there (M8); bodies are never logged
    // (CLAUDE.md rule 3).
    logger:
      opts.logger === false
        ? false
        : { level: opts.cfg.logLevel, ...(opts.logStream ? { stream: opts.logStream } : {}), serializers: { req: logReq } },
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

  // Digital Asset Links: proves to Android that the app and this site belong together (TWA, M9).
  app.get("/.well-known/assetlinks.json", async (_req, reply) => {
    if (!opts.android) return reply.code(404).send({ error: "not_found" });
    return [
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: { namespace: "android_app", package_name: opts.android.packageName, sha256_cert_fingerprints: opts.android.fingerprints },
      },
    ];
  });

  // M18f (A-12, F-61): the operator's review tool. Session in an HttpOnly cookie limited to
  // /api/review; SameSite=Strict and JSON bodies keep other sites out. Sign-in codes are counted
  // like passphrases (N-06). Texts, edits and notes are never logged.
  const review = new ReviewService(
    opts.db,
    opts.cfg.hashKey,
    { questions: opts.questions as unknown as Entry[], quiz: opts.quiz ?? [], ideas: (opts.ideas ?? []) as unknown as Entry[] },
    now,
  );
  const reviewLimiter = new FailureLimiter({ perKey: 10, global: 100, windowMs: 15 * 60 * 1000, now });
  const secureCookie = (opts.publicUrl ?? "").startsWith("https://") ? "; Secure" : "";
  const withReview =
    (handler: (req: FastifyRequest, reply: FastifyReply) => unknown) => async (req: FastifyRequest, reply: FastifyReply) => {
      if (!review.valid(reviewToken(req.headers.cookie))) return reply.code(401).send({ error: "unauthorized" });
      return handler(req, reply);
    };
  app.post("/api/review/login", async (req, reply) => {
    if (reviewLimiter.blocked(req.ip)) return reply.code(429).header("Retry-After", "900").send({ error: "rate_limited" });
    const token = review.signIn(body(req)["code"]);
    if (!token) {
      reviewLimiter.fail(req.ip);
      return reply.code(401).send({ error: "invalid" });
    }
    reply.header("Set-Cookie", `${REVIEW_COOKIE}=${token}; Path=/api/review; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86_400}${secureCookie}`);
    return { ok: true };
  });
  app.post("/api/review/logout", async (req, reply) => {
    review.signOut(reviewToken(req.headers.cookie));
    reply.header("Set-Cookie", `${REVIEW_COOKIE}=; Path=/api/review; HttpOnly; SameSite=Strict; Max-Age=0${secureCookie}`);
    return { ok: true };
  });
  // The decisions for every device (questions, quiz, ideas): catalogue texts only, no sign-in.
  app.get("/api/content/overlay", async () => review.overlay());
  app.get("/api/review/session", async (req) => ({ signedIn: review.valid(reviewToken(req.headers.cookie)) }));
  app.get("/api/review/counts", withReview(() => review.counts()));
  app.get(
    "/api/review/items/:catalogue",
    withReview((req, reply) => {
      const c = (req.params as { catalogue: string }).catalogue;
      if (c !== "questions" && c !== "quiz" && c !== "ideas") return reply.code(404).send({ error: "not_found" });
      return review.items(c);
    }),
  );
  app.put(
    "/api/review/decision",
    withReview((req, reply) => {
      const b = body(req);
      return send(reply, review.decide(b["catalogue"], b["id"], b["decision"], b["edit"], b["note"]));
    }),
  );
  app.delete(
    "/api/review/decision",
    withReview((req, reply) => {
      const b = body(req);
      return send(reply, review.undo(b["catalogue"], b["id"]));
    }),
  );
  app.get(
    "/api/review/export",
    withReview((_req, reply) => {
      const day = new Date(now()).toISOString().slice(0, 10);
      reply.header("Content-Disposition", `attachment; filename="review-${day}.json"`);
      return review.export();
    }),
  );

  // M18e (F-100): the remote quiz. Starting and answering are Plus (usable in the trial); looking
  // and ending stay free. The other person's choices only come with both done (A-02).
  const remoteQuiz = new RemoteQuizService(opts.db, opts.cfg.dataKey, hub, (opts.quiz ?? []) as unknown as QuizQuestion[], opts.content ?? "all", now);
  const Q_STATUS: Record<string, number> = { invalid: 400, exists: 409, not_paired: 409, not_found: 404, locked: 409 };
  const sendQuiz = (reply: FastifyReply, r: unknown) =>
    isFail(r) ? reply.code(Q_STATUS[(r as { error: string }).error] ?? 400).send(r) : reply.send(r);
  app.get("/api/quiz/remote", withAuth((a) => remoteQuiz.view(a)));
  app.post("/api/quiz/remote", withPlus((a, req, reply) => sendQuiz(reply, remoteQuiz.start(a, body(req)["kind"]))));
  app.put("/api/quiz/remote/answers", withPlus((a, req, reply) => sendQuiz(reply, remoteQuiz.answer(a, body(req)["answers"]))));
  app.post("/api/quiz/remote/seen", withAuth((a) => remoteQuiz.seen(a)));
  app.delete("/api/quiz/remote", withAuth((a) => remoteQuiz.cancel(a)));

  // M24 (F-16): own questions. Asking and answering like the daily question (trial or Plus);
  // reading and deleting stay free. The other person's answer only with both answered (A-02).
  const own = new OwnQuestionService(opts.db, opts.cfg.dataKey, hub, now);
  const O_STATUS: Record<string, number> = { invalid: 400, not_paired: 409, not_found: 404, locked: 409, too_many: 409 };
  const sendOwn = (reply: FastifyReply, r: unknown) =>
    isFail(r) ? reply.code(O_STATUS[(r as { error: string }).error] ?? 400).send(r) : reply.send(r);
  const oid = (req: FastifyRequest) => (req.params as { id?: string }).id;
  app.get("/api/own", withAuth((a) => own.list(a)));
  app.post("/api/own", withPlus((a, req, reply) => sendOwn(reply, own.ask(a, body(req)["text"]))));
  app.put("/api/own/:id/answer", withPlus((a, req, reply) => sendOwn(reply, own.reply(a, oid(req), body(req)["value"]))));
  app.delete("/api/own/:id", withAuth((a, req, reply) => sendOwn(reply, own.remove(a, oid(req)))));

  // M25 (F-102): weekly check-in. Answering like the daily question (trial or Plus); reading free.
  const checkin = new CheckinService(opts.db, opts.cfg.dataKey, hub, (g) => couples.config.checkinDay(g), now);
  const C_STATUS: Record<string, number> = { invalid: 400, not_paired: 409, locked: 409 };
  app.get("/api/checkin", withAuth((a, _req, reply) => {
    void reply.header("Cache-Control", "no-store");
    return checkin.view(a);
  }));
  // M26 (F-103): household estimate. Changing is like answering (trial or Plus); reading,
  // keeping and deleting stay free. The other estimate only once both are done (A-02).
  const house = new HouseService(opts.db, opts.cfg.dataKey, hub, now);
  const H_STATUS: Record<string, number> = { invalid: 400, not_paired: 409, not_found: 404, locked: 409, exists: 409, too_many: 409 };
  const sendHouse = (reply: FastifyReply, r: unknown) =>
    isFail(r) ? reply.code(H_STATUS[(r as { error: string }).error] ?? 400).send(r) : reply.send(r);
  const hid = (req: FastifyRequest) => (req.params as { id?: string }).id;
  app.get("/api/house", withAuth((a, _req, reply) => {
    void reply.header("Cache-Control", "no-store");
    return house.view(a);
  }));
  app.post("/api/house", withPlus((a, _req, reply) => sendHouse(reply, house.start(a))));
  app.post("/api/house/tasks", withPlus((a, req, reply) => sendHouse(reply, house.addTask(a, body(req)["text"]))));
  app.delete("/api/house/tasks/:id", withAuth((a, req, reply) => sendHouse(reply, house.removeTask(a, hid(req)))));
  app.put("/api/house/estimate", withPlus((a, req, reply) => sendHouse(reply, house.estimate(a, body(req)["answers"]))));
  app.put("/api/house/keep", withAuth((a, req, reply) => sendHouse(reply, house.keep(a, body(req)["keep"]))));
  app.delete("/api/house/:id", withAuth((a, req, reply) => sendHouse(reply, house.remove(a, hid(req)))));
  // M27 (F-104): important shared days; a proposal applies once the other agrees (F-82). Free.
  const days = new SpecialDayService(opts.db, opts.cfg.dataKey, hub, now);
  const D_STATUS: Record<string, number> = { invalid: 400, not_paired: 409, not_found: 404, too_many: 409, locked: 409 };
  const sendDays = (reply: FastifyReply, r: unknown) =>
    isFail(r) ? reply.code(D_STATUS[(r as { error: string }).error] ?? 400).send(r) : reply.send(r);
  const did = (req: FastifyRequest) => (req.params as { id?: string }).id;
  app.get("/api/days", withAuth((a) => days.list(a)));
  app.post("/api/days", withAuth((a, req, reply) => sendDays(reply, days.propose(a, body(req)["title"], body(req)["date"]))));
  app.post("/api/days/:id/agree", withAuth((a, req, reply) => sendDays(reply, days.agree(a, did(req)))));
  app.delete("/api/days/:id", withAuth((a, req, reply) => sendDays(reply, days.remove(a, did(req)))));
  // M29 (F-22): couple time planner; part of the calendar, so Plus (usable in the trial).
  const coupleTime = new CoupleTimeService(opts.db, opts.cfg.dataKey, hub, now);
  app.get("/api/coupletime", withAuth((a) => coupleTime.view(a)));
  app.put("/api/coupletime", withPlus((a, req, reply) => sendDays(reply, coupleTime.set(a, body(req)["pattern"]))));
  // M27 (F-24): timeline, only dates and counts of what both share.
  const story = new StoryService(opts.db);
  app.get("/api/story", withAuth((a) => story.view(a)));
  // M27 (F-104): wish lists with covert reservation; the owner's view never shows it. Free.
  const wishes = new WishService(opts.db, opts.cfg.dataKey, hub, now);
  app.get("/api/wishes", withAuth((a) => wishes.view(a)));
  app.post("/api/wishes", withAuth((a, req, reply) => sendDays(reply, wishes.add(a, body(req)["text"]))));
  app.delete("/api/wishes/:id", withAuth((a, req, reply) => sendDays(reply, wishes.remove(a, did(req)))));
  app.put("/api/wishes/:id/reserve", withAuth((a, req, reply) => sendDays(reply, wishes.reserve(a, did(req), body(req)["reserved"]))));
  app.put("/api/checkin", withPlus((a, req, reply) => {
    const r = checkin.answer(a, body(req)["answers"]);
    return isFail(r) ? reply.code(C_STATUS[(r as { error: string }).error] ?? 400).send(r) : reply.send(r);
  }));

  const full = () => Boolean(opts.maxCouples && couples.activeCount() >= opts.maxCouples);
  app.get("/api/health", async () => ({ status: "ok", app: "miteinander", version: opts.version, support: opts.supportEmail ?? null, content: opts.content ?? "all", full: full() }));

  app.post("/api/pair/create", async (req, reply) => {
    if (createLimiter.blocked(req.ip)) return reply.code(429).header("Retry-After", "3600").send({ error: "rate_limited" });
    // M14: the beta takes a limited number of couples; the solo mode stays open to everyone.
    if (full()) return reply.code(409).send({ error: "beta_full" });
    const b = body(req);
    const result = couples.create({ name: b["name"], tz: b["tz"], personalAuth: b["personalAuth"] });
    if (!isFail(result)) createLimiter.fail(req.ip); // counts creations, not failures
    return send(reply, result);
  });
  app.post("/api/pair/preview", guarded((b) => couples.preview(b["passphrase"])));
  app.post("/api/pair/join", guarded((b) => couples.join({ passphrase: b["passphrase"], name: b["name"], personalAuth: b["personalAuth"], first: b["first"] })));
  app.post("/api/pair/recover", guarded((b) => couples.recover({ passphrase: b["passphrase"], personalAuth: b["personalAuth"] })));
  app.post("/api/pair/renew", withAuth((a, _req, reply) => send(reply, couples.renewInvite(a))));

  app.get("/api/me", withAuth((a) => couples.me(a)));
  app.put("/api/memorial", withAuth((a, req, reply) => send(reply, couples.setMemorial(a, body(req)["memorial"]))));
  app.delete("/api/device", withAuth((a, _req, reply) => {
    couples.logout(a);
    return reply.code(204).send();
  }));

  app.get("/api/today", withAuth((a) => couples.todayView(a)));
  app.put("/api/today/answer", withPlus((a, req, reply) => send(reply, couples.answer(a, body(req)["value"]))));
  // M18d: a seasonal day that stays open for the person who has not answered it yet.
  app.put("/api/catchup/answer", withPlus((a, req, reply) => send(reply, couples.answerCatchUp(a, body(req)["date"], body(req)["value"]))));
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
  // Topic packs are Plus (M12-C, F-20); the trial counts. Removing them is always possible.
  const packsNeedPlus = (a: Auth, field: unknown, reply: FastifyReply) =>
    field === "packs" && !plus.allowed(a) ? reply.code(402).send({ error: "plus_required" }) : null;
  app.post("/api/config/propose", withAuth((a, req, reply) => packsNeedPlus(a, body(req)["field"], reply) ?? send(reply, config.propose(a, body(req)["field"], body(req)["value"]))));
  app.post("/api/config/accept", withAuth((a, req, reply) => packsNeedPlus(a, body(req)["field"], reply) ?? send(reply, config.accept(a, body(req)["field"]))));
  app.post("/api/config/reject", withAuth((a, req, reply) => send(reply, config.reject(a, body(req)["field"]))));
  app.post("/api/config/remove", withAuth((a, req, reply) => send(reply, config.removeShared(a, body(req)["field"]))));
  app.post("/api/config/finish", withAuth((a) => config.finish(a)));

  app.get("/api/export", withAuth((a, _req, reply) => {
    void reply.header("Cache-Control", "no-store");
    const g = google.status(a);
    return { ...couples.exportMine(a), vacation: vacation.exportMine(a), preferences: preferences.exportMine(a), travel: preferences.exportTravel(a), ideas: ideas.exportCouple(a), google: { linked: g.linked, keyStored: g.escrow }, reminder: reminderExport(reminders.view(a)), metrics: metrics.view(a), ownQuestions: own.exportMine(a), checkins: checkin.exportMine(a), household: house.exportMine(a), specialDays: days.exportCouple(a), wishes: wishes.exportMine(a), coupleTime: coupleTime.exportMine(a) };
  }));

  // ---------- preferences (M16, F-92): free, own consent, the other person sees only "both like" ----------
  app.get("/api/preferences", withAuth((a) => preferences.view(a)));
  app.put("/api/preferences", withAuth((a, req, reply) => send(reply, preferences.update(a, body(req)))));
  app.delete("/api/preferences", withAuth((a) => preferences.withdraw(a)));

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
  // Withdrawing is a safety function (E-02) and stays free; submitting needs Plus after the trial.
  app.put("/api/vacation/:id/submit", withAuth((a, req, reply) => {
    const on = body(req)["submitted"];
    if (on !== false && !plus.allowed(a)) return reply.code(402).send({ error: "plus_required" });
    return vSend(reply, vacation.setSubmitted(a, planId(req), on));
  }));
  // M20 (F-101): the calendar and its events.
  app.post("/api/vacation/main", withPlus((a, _req, reply) => vSend(reply, vacation.createMain(a))));
  app.put("/api/vacation/:id/event", withPlus((a, req, reply) => vSend(reply, vacation.event(a, planId(req), body(req)))));
  app.put("/api/vacation/:id/kind", withPlus((a, req, reply) => vSend(reply, vacation.setKind(a, planId(req), body(req)["day"], body(req)["kind"]))));
  app.delete("/api/vacation/:id", withAuth((a, req, reply) => vSend(reply, vacation.remove(a, planId(req)))));

  // ---------- ideas (M17a, F-93): Plus, usable in the trial; never a "no" or a sender ----------
  app.get("/api/vacation/:id/ideas", withPlus((a, req, reply) => {
    void reply.header("Cache-Control", "no-store");
    const q = req.query as Record<string, string>;
    return vSend(reply, ideas.forDay(a, planId(req), q["day"], q["round"]));
  }));
  app.put("/api/ideas/veto", withPlus((a, req, reply) => vSend(reply, ideas.veto(a, body(req)["idea"]))));
  app.delete("/api/ideas/veto", withPlus((a, req, reply) => vSend(reply, ideas.unveto(a, body(req)["idea"]))));
  // M17b (F-97): hearts (only matches leave the server), own ideas, an idea as the plan of a day.
  app.get("/api/ideas", withPlus((a, _req, reply) => {
    void reply.header("Cache-Control", "no-store");
    return ideas.couple(a);
  }));
  app.put("/api/ideas/like", withPlus((a, req, reply) => vSend(reply, ideas.like(a, body(req)["idea"], true))));
  app.delete("/api/ideas/like", withPlus((a, req, reply) => vSend(reply, ideas.like(a, body(req)["idea"], false))));
  app.post("/api/ideas/own", withPlus((a, req, reply) => vSend(reply, ideas.ownCreate(a, body(req)))));
  app.put("/api/ideas/own/:id", withPlus((a, req, reply) => vSend(reply, ideas.ownUpdate(a, planId(req), body(req)))));
  app.delete("/api/ideas/own/:id", withPlus((a, req, reply) => vSend(reply, ideas.ownDelete(a, planId(req)))));
  // M17c (F-99): budget per plan and "Wie war's?"; withdrawing the budget stays free (E-02).
  app.put("/api/vacation/:id/budget", withAuth((a, req, reply) => {
    const data = body(req)["budget"] ?? null;
    const cur = vacation.ownBudget(a, planId(req));
    const d = data as { amount?: unknown; shared?: unknown } | null;
    const withdrawing = data === null || (cur !== null && d?.shared === false && d.amount === cur.amount);
    if (!withdrawing && !plus.allowed(a)) return reply.code(402).send({ error: "plus_required" });
    return vSend(reply, vacation.setBudget(a, planId(req), data));
  }));
  app.put("/api/vacation/:id/review", withPlus((a, req, reply) => vSend(reply, ideas.review(a, planId(req), body(req)["day"], body(req)["review"] ?? null))));
  app.put("/api/vacation/:id/day-idea", withPlus((a, req, reply) => vSend(reply, ideas.assign(a, planId(req), body(req)["day"], body(req)["idea"] ?? null))));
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
  // M18b: redeem a gift code. Wrong codes count like wrong passphrases (per address, limited).
  app.post("/api/plus/redeem", withAuth(async (a, req, reply) => {
    if (limiter.blocked(req.ip)) return reply.code(429).header("Retry-After", "900").send({ error: "rate_limited" });
    const r = plus.redeemGift(a, body(req)["code"]);
    if ("error" in r && r.error === "invalid") limiter.fail(req.ip);
    if ("error" in r) return plusSend(reply, r);
    return plus.state(a);
  }));
  app.post("/api/plus/cancel", withAuth(async (a, req, reply) => plusSend(reply, await plus.setCancel(a, body(req)["cancel"] !== false))));
  app.post("/api/plus/play", withAuth(async (a, req, reply) => plusSend(reply, await plus.playPurchase(a, body(req)["productId"], body(req)["purchaseToken"]))));
  if (play instanceof FakePlay) {
    // Development and tests only: the token the Play billing sheet would hand the app.
    app.post("/api/plus/fake-play-token", withAuth((_a, req, reply) => {
      const id = body(req)["productId"];
      return typeof id === "string" && /^plus_(month|year|lifetime)$/.test(id) ? { purchaseToken: FakePlay.token(id) } : reply.code(400).send({ error: "invalid" });
    }));
  }
  // Background jobs run only in the real server (index.ts sets the interval), not in tests.
  if (play && opts.push?.intervalMs) {
    const timer = setInterval(() => void plus.refreshPlay().catch(() => undefined), 60 * 60_000);
    app.addHook("onClose", async () => clearInterval(timer));
  }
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
  // ---------- gifts (M18b, F-94): bought without an account ----------
  const gifts = new GiftService(opts.db, { hashKey: opts.cfg.hashKey, dataKey: opts.cfg.dataKey }, payments, now);
  const giftSend = (reply: FastifyReply, r: unknown) =>
    isFail(r) ? reply.code(({ invalid: 400, unavailable: 503, not_found: 404 } as Record<string, number>)[(r as { error: string }).error] ?? 400).send(r) : reply.send(r);
  app.get("/api/gift/offer", async () => ({ offer: await gifts.offer() }));
  app.post("/api/gift/checkout", async (req, reply) => {
    // Counts purchases started per address, like creating a couple.
    if (createLimiter.blocked(req.ip)) return reply.code(429).header("Retry-After", "3600").send({ error: "rate_limited" });
    const b = body(req);
    const r = await gifts.checkout(b["plan"], b["email"]);
    if (!isFail(r)) createLimiter.fail(req.ip);
    return giftSend(reply, r);
  });
  app.post("/api/gift/status", async (req, reply) => {
    if (limiter.blocked(req.ip)) return reply.code(429).header("Retry-After", "900").send({ error: "rate_limited" });
    const r = gifts.status(body(req)["id"], body(req)["secret"]);
    if (isFail(r)) limiter.fail(req.ip);
    return giftSend(reply, r);
  });
  if (payments instanceof FakePayments) {
    // Development and tests only: stands in for the payment form and Stripe's webhook.
    app.post("/api/gift/fake-pay", async (req, reply) => {
      const ref = gifts.refFor(body(req)["id"], body(req)["secret"]);
      if (!ref) return reply.code(404).send({ error: "not_found" });
      const ev = payments.payGift(ref);
      plus.webhook(ev.body, ev.signature);
      return gifts.status(body(req)["id"], body(req)["secret"]);
    });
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

  // ---------- Passkeys (M13, F-01) ----------
  const P_STATUS: Record<string, number> = { invalid: 400, not_found: 404, full: 409, unavailable: 503 };
  const pSend = (reply: FastifyReply, r: unknown) =>
    isFail(r) ? reply.code(P_STATUS[(r as { error: string }).error] ?? 400).send(r) : reply.send(r);
  app.get("/api/passkeys/config", async () => ({ available: passkeys.available }));
  app.get("/api/passkeys", withAuth((a) => passkeys.list(a)));
  app.post("/api/passkeys/register/options", withAuth(async (a, _req, reply) => pSend(reply, await passkeys.registerOptions(a))));
  app.post("/api/passkeys/register/verify", withAuth(async (a, req, reply) => pSend(reply, await passkeys.registerVerify(a, body(req)["response"]))));
  app.put("/api/passkeys/:id/wrap", withAuth((a, req, reply) => pSend(reply, passkeys.setWrap(a, (req.params as Record<string, unknown>)["id"], body(req)["wrap"]))));
  app.delete("/api/passkeys/:id", withAuth((a, req, reply) => pSend(reply, passkeys.remove(a, (req.params as Record<string, unknown>)["id"]))));
  // Sign-in on a new device: counted like wrong passphrases (N-06).
  app.post("/api/passkeys/login/options", async (req, reply) => {
    if (limiter.blocked(req.ip) || challengeLimiter.blocked(req.ip)) return reply.code(429).header("Retry-After", "900").send({ error: "rate_limited" });
    challengeLimiter.fail(req.ip); // counts requests, not failures
    return pSend(reply, await passkeys.loginOptions());
  });
  app.post("/api/passkeys/login/verify", async (req, reply) => {
    if (limiter.blocked(req.ip)) return reply.code(429).header("Retry-After", "900").send({ error: "rate_limited" });
    const r = await passkeys.loginVerify(body(req)["response"]);
    if (isFail(r) && r.error === "invalid") limiter.fail(req.ip);
    return pSend(reply, r);
  });

  // ---------- Google sign-in (M8, F-08) ----------
  const G_STATUS: Record<string, number> = { invalid: 400, not_found: 404, locked: 409, unavailable: 503 };
  const gSend = (reply: FastifyReply, r: unknown) =>
    isFail(r) ? reply.code(G_STATUS[(r as { error: string }).error] ?? 400).send(r) : reply.send(r);
  app.get("/api/google/config", async () => ({ available: google.available }));
  app.post("/api/google/start", async (req, reply) => {
    if (limiter.blocked(req.ip)) return reply.code(429).header("Retry-After", "900").send({ error: "rate_limited" });
    return gSend(reply, google.start(body(req)["intent"], auth(req)));
  });
  // Google sends the browser here. The result goes to the app in the URL fragment, which the
  // browser keeps to itself; a sign-in hands over a short one-time code, never a token.
  app.get("/api/google/callback", async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    if (limiter.blocked(req.ip)) return reply.redirect("/google#error=rate_limited", 303);
    const r = await google.callback(q["code"], q["state"]);
    if (r === "failed") limiter.fail(req.ip);
    return reply.redirect(typeof r === "object" ? `/google#code=${r.code}` : r === "linked" ? "/google#result=linked" : `/google#error=${r}`, 303);
  });
  app.post("/api/google/redeem", guarded((b) => google.redeem(b["code"])));
  app.get("/api/google/status", withAuth((a) => google.status(a)));
  app.delete("/api/google", withAuth((a) => google.unlink(a)));
  app.get("/api/google/escrow", withAuth((a, _req, reply) => gSend(reply, google.getEscrow(a))));
  app.put("/api/google/escrow", withAuth((a, req, reply) => {
    if (limiter.blocked(req.ip)) return reply.code(429).header("Retry-After", "900").send({ error: "rate_limited" });
    const r = google.setEscrow(a, body(req)["personalAuth"], body(req)["key"]);
    if (isFail(r) && r.error === "invalid") limiter.fail(req.ip);
    return gSend(reply, r);
  }));
  app.delete("/api/google/escrow", withAuth((a) => google.removeEscrow(a)));
  const fake = google.fake;
  if (fake) {
    // Development and tests only: a stand-in for Google's sign-in page. Plain English, no
    // translations, never reachable with MT_GOOGLE=google.
    app.get("/api/google/fake-authorize", async (req, reply) => {
      const q = req.query as Record<string, string>;
      const hidden = ["state", "nonce", "challenge"].map((k) => `<input type="hidden" name="${k}" value="${esc(q[k] ?? "")}">`).join("");
      return reply
        .type("text/html; charset=utf-8")
        .send(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Fake Google sign-in</title></head><body><main><h1>Fake Google sign-in (development)</h1><form method="get" action="/api/google/fake-approve">${hidden}<label for="account">Test account</label> <input id="account" name="account" required pattern="[a-z0-9]{1,32}"> <button type="submit">Continue</button></form></main></body></html>`,
        );
    });
    app.get("/api/google/fake-approve", async (req, reply) => {
      const q = req.query as Record<string, string>;
      if (!/^[a-z0-9]{1,32}$/.test(q["account"] ?? "")) return reply.code(400).send({ error: "invalid" });
      const code = fake.issueCode(q["account"]!, q["nonce"] ?? "", q["challenge"] ?? "");
      // Always back to our own callback, never to an address from the query.
      return reply.redirect(`/api/google/callback?${new URLSearchParams({ code, state: q["state"] ?? "" }).toString()}`, 303);
    });
  }

  // ---------- reminder (M9, F-12) ----------
  app.get("/api/reminder", withAuth((a) => reminders.view(a)));
  app.put("/api/reminder", withAuth((a, req, reply) => {
    const b = body(req);
    return gSend(reply, reminders.set(a, { enabled: b["enabled"], time: b["time"], timeZone: b["timeZone"], quiet: b["quiet"] }));
  }));
  app.put("/api/push/subscription", withAuth((a, req, reply) => gSend(reply, reminders.subscribe(a, body(req)["endpoint"]))));
  app.delete("/api/push/subscription", withAuth((a) => reminders.unsubscribe(a)));
  if (opts.push?.mode === "fake") {
    // Development and tests only: run the scheduler now and see which endpoints it would push to.
    app.post("/api/push/fake-tick", async () => ({ sent: await reminders.tick(), endpoints: reminders.sent.splice(0) }));
  }
  // ---------- share card (M11, F-30, F-31) ----------
  // Asking, agreeing and exporting need paid Plus (not the trial); declining and revoking never do.
  const paid = (a: Auth, reply: FastifyReply) => (plus.paid(a) ? null : reply.code(402).send({ error: "plus_required" }));
  const date = (req: FastifyRequest) => (req.params as { date?: string }).date;
  app.get("/api/share", withAuth((a) => share.list(a)));
  app.post("/api/share/:date/request", withAuth((a, req, reply) => paid(a, reply) ?? send(reply, share.request(a, date(req)))));
  app.post("/api/share/:date/decide", withAuth((a, req, reply) => {
    const approve = body(req)["approve"];
    return (approve === true && paid(a, reply)) || send(reply, share.decide(a, date(req), approve));
  }));
  app.post("/api/share/:date/revoke", withAuth((a, req, reply) => send(reply, share.revoke(a, date(req)))));
  app.post("/api/share/:date/export", withAuth((a, req, reply) => paid(a, reply) ?? send(reply, share.exported(a, date(req)))));

  // ---------- date-match card and "Euer Jahr in Herzen" (M18c, F-94, F-30, F-31) ----------
  const subject = (req: FastifyRequest) => body(req)["subject"];
  app.get("/api/year", withAuth((a) => ({ years: year.list(a) })));
  app.get("/api/months", withAuth((a) => ({ months: year.months(a) })));
  app.get("/api/cards", withAuth((a) => cards.list(a)));
  app.post("/api/cards/request", withAuth((a, req, reply) => paid(a, reply) ?? send(reply, cards.request(a, subject(req)))));
  app.post("/api/cards/decide", withAuth((a, req, reply) => {
    const approve = body(req)["approve"];
    return (approve === true && paid(a, reply)) || send(reply, cards.decide(a, subject(req), approve));
  }));
  app.post("/api/cards/revoke", withAuth((a, req, reply) => send(reply, cards.revoke(a, subject(req)))));
  app.post("/api/cards/export", withAuth((a, req, reply) => paid(a, reply) ?? send(reply, cards.exported(a, subject(req)))));

  // ---------- evaluation and reports (M10, F-64, F-62) ----------
  app.get("/api/metrics", withAuth((a) => metrics.view(a)));
  app.put("/api/metrics", withAuth((a, req, reply) => send(reply, metrics.set(a, body(req)["enabled"]))));
  app.post("/api/report", withAuth((a, req, reply) => send(reply, metrics.report(a, body(req)["questionId"], body(req)["reason"]))));
  if (opts.metricsIntervalMs) {
    const timer = setInterval(() => {
      try {
        metrics.snapshot();
      } catch {
        /* next run */
      }
    }, opts.metricsIntervalMs);
    app.addHook("onClose", async () => clearInterval(timer));
  }

  if (opts.push?.intervalMs) {
    const timer = setInterval(() => void reminders.tick().catch(() => undefined), opts.push.intervalMs);
    app.addHook("onClose", async () => clearInterval(timer));
  }

  app.get("/api/vault", withAuth((a) => couples.vaultGet(a)));
  app.put("/api/vault", withAuth((a, req, reply) => send(reply, couples.vaultPut(a, body(req)["data"]))));
  app.put("/api/vault/wrap", withAuth((a, req, reply) => send(reply, couples.vaultWrapPut(a, body(req)["wrap"], body(req)["personalAuth"]))));

  // Live signals (server-sent events). Content-free: clients re-fetch /api/today.
  app.get("/api/events", withAuth((a, req, reply) => {
    const open = streams.get(a.memberId) ?? 0;
    if (open >= MAX_STREAMS) return reply.code(429).header("Retry-After", "60").send({ error: "rate_limited" });
    streams.set(a.memberId, open + 1);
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
      const left = (streams.get(a.memberId) ?? 1) - 1;
      if (left > 0) streams.set(a.memberId, left);
      else streams.delete(a.memberId);
    });
  }));

  if (opts.webRoot) {
    // Sends the .br/.gz copies written at build time (tools/precompress.mjs) when the browser accepts them.
    await app.register(fastifyStatic, { root: opts.webRoot, cacheControl: false, preCompressed: true });
  }

  // Single-page app fallback; unknown API routes stay 404.
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith("/api/") || !opts.webRoot) return reply.code(404).send({ error: "not_found" });
    return reply.sendFile("index.html");
  });

  return { app, couples, hub, plus, play, metrics };
}

const reminderExport = (v: { enabled: boolean; time: string; timeZone: string; quiet: boolean }) => ({ enabled: v.enabled, time: v.time, timeZone: v.timeZone, quiet: v.quiet });

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function webRootFrom(dir: string): string {
  return path.resolve(dir, "../web");
}
