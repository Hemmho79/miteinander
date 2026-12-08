// Runtime configuration. Secrets come from the environment (systemd EnvironmentFile
// $DATA_DIR/secrets.env on the server). For local development a missing secret is
// generated once and appended to $DATA_DIR/secrets.env, never committed.
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { GoogleConfig } from "./google.js";
import { newVapidPrivateKey, type PushMode } from "./push.js";
import type { PlayConfig } from "./play.js";
import type { PaymentsConfig } from "./payments.js";
import type { ContentMode } from "./shared/logic.js";

export interface Config {
  host: string;
  port: number;
  dataDir: string;
  logLevel: string;
  /** HMAC key for passphrase and token hashes (32 bytes). */
  hashKey: Buffer;
  /** AES-256-GCM key for answers and names at rest (N-04, 32 bytes). */
  dataKey: Buffer;
  /** F-55: days of shared use after pairing, free and without payment data. */
  trialDays: number;
  /** M6: "off" until Stripe keys exist, "fake" for development and tests. */
  payments: PaymentsConfig;
  /** M8: Google sign-in (F-08). "off" by default; "fake" for development and tests. */
  google: GoogleConfig;
  /** M9: Web Push for the daily reminder (F-12). "on" by default; each person opts in. */
  push: PushMode;
  /** VAPID private key, PKCS#8 DER base64; generated once. */
  vapidPrivateKey: string;
  /** M9: Google Play Billing (F-52). "off" by default; "fake" for development and tests. */
  play: PlayConfig;
  /** M9: Android app (Trusted Web Activity), for /.well-known/assetlinks.json. */
  android: { packageName: string; fingerprints: string[] } | null;
  /** Public address without a trailing slash, for the Google redirect URI. */
  publicUrl: string;
  /** M10: support contact shown in the app (F-62); null hides it. */
  supportEmail: string | null;
  /** M12: "approved" serves only reviewed questions (A-12); "all" for test and beta operation. */
  content: ContentMode;
  /** M14: at most this many couples (paired or with an open invitation); null means no limit. */
  maxCouples: number | null;
}

const SECRET_NAMES = ["MT_HASH_KEY", "MT_DATA_KEY"] as const;

function readSecretsFile(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && m[1] && m[2] !== undefined) out[m[1]] = m[2];
  }
  return out;
}

function decodeKey(name: string, value: string): Buffer {
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) throw new Error(`${name} must be 32 bytes, base64 encoded`);
  return key;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const dataDir = path.resolve(env["DATA_DIR"] ?? "./data");
  mkdirSync(dataDir, { recursive: true });
  const secretsFile = path.join(dataDir, "secrets.env");
  const fromFile = readSecretsFile(secretsFile);

  const secrets: Record<string, string> = {};
  for (const name of SECRET_NAMES) {
    let value = env[name] ?? fromFile[name];
    if (!value) {
      value = randomBytes(32).toString("base64");
      appendFileSync(secretsFile, `${name}=${value}\n`, { mode: 0o600 });
      chmodSync(secretsFile, 0o600);
    }
    secrets[name] = value;
  }

  return {
    host: env["HOST"] ?? "127.0.0.1",
    port: Number(env["PORT"] ?? 3100),
    dataDir,
    logLevel: env["LOG_LEVEL"] ?? "info",
    hashKey: decodeKey("MT_HASH_KEY", secrets["MT_HASH_KEY"]!),
    dataKey: decodeKey("MT_DATA_KEY", secrets["MT_DATA_KEY"]!),
    trialDays: Number(env["MT_TRIAL_DAYS"] ?? fromFile["MT_TRIAL_DAYS"] ?? 14),
    payments: paymentsConfig({ ...fromFile, ...env }),
    google: googleConfig({ ...fromFile, ...env }),
    push: ((m) => (m === "off" || m === "fake" ? m : "on"))(env["MT_PUSH"] ?? fromFile["MT_PUSH"]),
    vapidPrivateKey: vapidKey(env, fromFile, secretsFile),
    android: androidConfig({ ...fromFile, ...env }),
    play: playConfig({ ...fromFile, ...env }),
    content: contentMode(env["MT_CONTENT"] ?? fromFile["MT_CONTENT"], env["NODE_ENV"]),
    supportEmail: supportEmail(env["MT_SUPPORT_EMAIL"] ?? fromFile["MT_SUPPORT_EMAIL"]),
    maxCouples: maxCouples(env["MT_MAX_COUPLES"] ?? fromFile["MT_MAX_COUPLES"]),
    publicUrl: (env["PUBLIC_URL"] ?? `http://127.0.0.1:${env["PORT"] ?? 3100}`).replace(/\/+$/, ""),
  };
}

/** MT_CONTENT: "approved" or "all". Unset: "approved" in production, "all" otherwise. */
export function contentMode(v: string | undefined, nodeEnv: string | undefined): ContentMode {
  if (v === "approved" || v === "all") return v;
  return nodeEnv === "production" ? "approved" : "all";
}

/**
 * M14 (A-09): the development stand-ins must never run in production. A fake payment would hand out
 * Plus for free, a fake Google sign-in would let anyone in. Returns the names of offending settings.
 */
export function fakeModesInProduction(cfg: Pick<Config, "payments" | "google" | "play" | "push">, nodeEnv: string | undefined): string[] {
  if (nodeEnv !== "production") return [];
  const out: string[] = [];
  if (cfg.payments.mode === "fake") out.push("MT_PAYMENTS");
  if (cfg.google.mode === "fake") out.push("MT_GOOGLE");
  if (cfg.play.mode === "fake") out.push("MT_PLAY");
  if (cfg.push === "fake") out.push("MT_PUSH");
  return out;
}

/** MT_MAX_COUPLES: a positive whole number; 0, empty or anything else means no limit. */
export function maxCouples(v: string | undefined): number | null {
  const n = Number(v?.trim());
  return v && Number.isInteger(n) && n > 0 ? n : null;
}

/** A plain address only; anything else is ignored rather than shown. */
export function supportEmail(v: string | undefined): string | null {
  const s = v?.trim() ?? "";
  return s.length <= 254 && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(s) ? s : null;
}

/** Stripe keys come from secrets.env like the other secrets (never from the repo). */
function paymentsConfig(v: Record<string, string | undefined>): PaymentsConfig {
  const mode = v["MT_PAYMENTS"] === "stripe" || v["MT_PAYMENTS"] === "fake" ? v["MT_PAYMENTS"] : "off";
  return {
    mode,
    secretKey: v["MT_STRIPE_SECRET_KEY"],
    publishableKey: v["MT_STRIPE_PUBLISHABLE_KEY"],
    webhookSecret: v["MT_STRIPE_WEBHOOK_SECRET"],
    priceIds: { month: v["MT_STRIPE_PRICE_MONTH"], year: v["MT_STRIPE_PRICE_YEAR"], lifetime: v["MT_STRIPE_PRICE_LIFETIME"] },
  };
}

/** Google client id and secret come from secrets.env (never from the repo). */
function googleConfig(v: Record<string, string | undefined>): GoogleConfig {
  const mode = v["MT_GOOGLE"] === "google" || v["MT_GOOGLE"] === "fake" ? v["MT_GOOGLE"] : "off";
  return { mode, clientId: v["MT_GOOGLE_CLIENT_ID"], clientSecret: v["MT_GOOGLE_CLIENT_SECRET"] };
}

/** The VAPID key identifies this server to the push services; generated once, kept in secrets.env. */
function vapidKey(env: NodeJS.ProcessEnv, fromFile: Record<string, string>, secretsFile: string): string {
  const v = env["MT_VAPID_PRIVATE_KEY"] ?? fromFile["MT_VAPID_PRIVATE_KEY"];
  if (v) return v;
  const key = newVapidPrivateKey();
  appendFileSync(secretsFile, `MT_VAPID_PRIVATE_KEY=${key}\n`, { mode: 0o600 });
  chmodSync(secretsFile, 0o600);
  return key;
}

/** Package name and signing certificate fingerprints (SHA-256, from Play App Signing). */
function androidConfig(v: Record<string, string | undefined>): Config["android"] {
  const packageName = v["MT_ANDROID_PACKAGE"];
  const fingerprints = (v["MT_ANDROID_CERT_SHA256"] ?? "").split(",").map((f) => f.trim().toUpperCase()).filter((f) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f));
  if (!packageName || !/^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/.test(packageName) || fingerprints.length === 0) return null;
  return { packageName, fingerprints };
}

/** MT_PLAY_SERVICE_ACCOUNT: the service account key file (JSON), base64 encoded, from secrets.env. */
function playConfig(v: Record<string, string | undefined>): PlayConfig {
  const mode = v["MT_PLAY"] === "google" || v["MT_PLAY"] === "fake" ? v["MT_PLAY"] : "off";
  let serviceAccount: PlayConfig["serviceAccount"];
  if (v["MT_PLAY_SERVICE_ACCOUNT"]) {
    const j = JSON.parse(Buffer.from(v["MT_PLAY_SERVICE_ACCOUNT"], "base64").toString("utf8")) as { client_email?: string; private_key?: string };
    if (j.client_email && j.private_key) serviceAccount = { client_email: j.client_email, private_key: j.private_key };
  }
  return { mode, packageName: v["MT_ANDROID_PACKAGE"], serviceAccount };
}
