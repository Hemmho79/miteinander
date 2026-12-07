// Runtime configuration. Secrets come from the environment (systemd EnvironmentFile
// $DATA_DIR/secrets.env on the server). For local development a missing secret is
// generated once and appended to $DATA_DIR/secrets.env, never committed.
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

export interface Config {
  host: string;
  port: number;
  dataDir: string;
  logLevel: string;
  /** HMAC key for passphrase and token hashes (32 bytes). */
  hashKey: Buffer;
  /** AES-256-GCM key for answers and names at rest (N-04, 32 bytes). */
  dataKey: Buffer;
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
  };
}
