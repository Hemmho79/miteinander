// Daily reminder (F-12, E-07, N-11). The person chooses a time in their own time zone, at most
// one reminder a day, optionally silent. Delivery by Web Push (RFC 8030) with VAPID (RFC 8292).
// Privacy (Entscheidung M9-A): the push carries no payload at all, so the browser's push service
// learns only that "something" is due; the text is on the device. Off until the person turns it
// on. Endpoints are stored encrypted and only for known push services (no requests to arbitrary
// addresses from the server). Nothing here logs endpoints or names.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import type { Auth } from "./couples.js";
import { decrypt, encrypt } from "./crypto.js";
import type { DB } from "./db.js";
import { daysUntil, nextOccurrence } from "./shared/days.js";
import { dateInZone } from "./shared/logic.js";

export type PushMode = "on" | "off" | "fake";

/** Push services of the browsers in use; anything else is refused (no server-side request forgery). */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/, /^[a-z0-9.-]+\.notify\.windows\.com$/];
const MAX_ENDPOINT = 1024;
/** Reminders that are late (restart, sleep) are still sent within this window, never later. */
const CATCH_UP_MIN = 60;

/** Days before an important day that bring a reminder (M27). */
export const REMIND_BEFORE = [7, 1, 0];

const b64url = (b: Buffer) => b.toString("base64url");

export interface Vapid {
  publicKey: string; // uncompressed P-256 point, base64url (applicationServerKey)
  key: KeyObject;
}

/** MT_VAPID_PRIVATE_KEY: PKCS#8 DER, base64. Generated once like the other app keys. */
export function newVapidPrivateKey(): string {
  return generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
}

export function loadVapid(pkcs8: string): Vapid {
  const key = createPrivateKey({ key: Buffer.from(pkcs8, "base64"), format: "der", type: "pkcs8" });
  const jwk = createPublicKey(key).export({ format: "jwk" }) as { x: string; y: string };
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  return { publicKey: b64url(pub), key };
}

export function vapidHeader(v: Vapid, endpoint: string, subject: string, nowMs: number): string {
  const head = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url(Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject })));
  const sig = sign("sha256", Buffer.from(`${head}.${claims}`), { key: v.key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${head}.${claims}.${b64url(sig)}, k=${v.publicKey}`;
}

export function validEndpoint(v: unknown, mode: PushMode): v is string {
  if (typeof v !== "string" || v.length > MAX_ENDPOINT) return false;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  if (mode === "fake") return u.hostname === "push.invalid";
  return PUSH_HOSTS.some((r) => r.test(u.hostname));
}

const validTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function validZone(v: unknown): v is string {
  if (typeof v !== "string" || v.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: v });
    return true;
  } catch {
    return false;
  }
}

/** Minutes since local midnight of an instant in a time zone. */
function localMinutes(instant: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

export interface ReminderView {
  enabled: boolean;
  time: string;
  timeZone: string;
  quiet: boolean;
  /** Whether this device receives pushes. */
  thisDevice: boolean;
  push: { available: boolean; publicKey: string | null };
}

export type PushSender = (endpoint: string) => Promise<number>;

export class ReminderService {
  /** Fake mode: what would have gone out (endpoints), for tests. */
  readonly sent: string[] = [];

  constructor(
    private db: DB,
    private dataKey: Buffer,
    private mode: PushMode,
    private vapid: Vapid | null,
    private subject: string,
    private now: () => number,
    private send: PushSender = (endpoint) => this.httpSend(endpoint),
    /** M27 (F-104): dates ("MM-DD" or "YYYY-MM-DD") worth a reminder for this member, also after answering. */
    private importantDates: (groupId: string, memberId: string) => string[] = () => [],
  ) {}

  /** A week before, the day before and on the day itself. */
  private dayDue(groupId: string, memberId: string, today: string): boolean {
    return this.importantDates(groupId, memberId).some((d) => REMIND_BEFORE.includes(daysUntil(today, nextOccurrence(d, today))));
  }

  private get available() {
    return this.mode !== "off" && this.vapid !== null;
  }

  view(auth: Auth): ReminderView {
    const m = this.db.prepare("SELECT reminder_time, reminder_tz, reminder_quiet FROM member WHERE id = ?").get(auth.memberId) as {
      reminder_time: string | null;
      reminder_tz: string | null;
      reminder_quiet: number;
    };
    const sub = this.db.prepare("SELECT 1 FROM push_sub WHERE device_id = ?").get(auth.deviceId);
    return {
      enabled: m.reminder_time !== null,
      time: m.reminder_time ?? "19:00",
      timeZone: m.reminder_tz ?? "Europe/Berlin",
      quiet: m.reminder_quiet === 1,
      thisDevice: Boolean(sub),
      push: { available: this.available, publicKey: this.available ? this.vapid!.publicKey : null },
    };
  }

  set(auth: Auth, input: { enabled: unknown; time: unknown; timeZone: unknown; quiet: unknown }): { error: "invalid" } | ReminderView {
    if (typeof input.enabled !== "boolean" || typeof input.quiet !== "boolean" || !validTime(input.time) || !validZone(input.timeZone)) return { error: "invalid" };
    const cur = this.db.prepare("SELECT reminder_time, reminder_tz FROM member WHERE id = ?").get(auth.memberId) as { reminder_time: string | null; reminder_tz: string | null };
    // A changed time or zone may fire again today; otherwise "once a day" stays.
    const reset = cur.reminder_time !== (input.enabled ? input.time : null) || cur.reminder_tz !== input.timeZone;
    this.db
      .prepare(`UPDATE member SET reminder_time = ?, reminder_tz = ?, reminder_quiet = ?${reset ? ", reminder_last = NULL" : ""} WHERE id = ?`)
      .run(input.enabled ? input.time : null, input.timeZone, input.quiet ? 1 : 0, auth.memberId);
    return this.view(auth);
  }

  subscribe(auth: Auth, endpoint: unknown): { error: "invalid" | "unavailable" } | ReminderView {
    if (!this.available) return { error: "unavailable" };
    if (!validEndpoint(endpoint, this.mode)) return { error: "invalid" };
    this.db
      .prepare("INSERT INTO push_sub (device_id, member_id, endpoint_enc, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(device_id) DO UPDATE SET endpoint_enc = excluded.endpoint_enc, failures = 0")
      .run(auth.deviceId, auth.memberId, encrypt(this.dataKey, endpoint, `push:${auth.deviceId}`), this.now());
    return this.view(auth);
  }

  unsubscribe(auth: Auth): ReminderView {
    this.db.prepare("DELETE FROM push_sub WHERE device_id = ?").run(auth.deviceId);
    return this.view(auth);
  }

  /** Runs once a minute: everyone whose time has come, who has not answered today and got no reminder today. */
  async tick(): Promise<number> {
    if (!this.available) return 0;
    const at = new Date(this.now());
    const due = this.db
      .prepare(
        `SELECT m.id, m.grp_id, m.reminder_time, m.reminder_tz, m.reminder_last, g.tz AS gtz FROM member m JOIN grp g ON g.id = m.grp_id
         WHERE m.reminder_time IS NOT NULL AND m.memorial_since IS NULL AND g.status = 'paired' AND EXISTS (SELECT 1 FROM push_sub s WHERE s.member_id = m.id)`,
      )
      .all() as { id: string; grp_id: string; reminder_time: string; reminder_tz: string; reminder_last: string | null; gtz: string }[];
    let count = 0;
    for (const m of due) {
      const day = dateInZone(at, m.reminder_tz);
      if (m.reminder_last === day) continue;
      const [h, min] = m.reminder_time.split(":").map(Number) as [number, number];
      const late = localMinutes(at, m.reminder_tz) - (h * 60 + min);
      if (late < 0 || late >= CATCH_UP_MIN) continue;
      // The couple's day follows the couple's zone; who already answered gets no reminder.
      const answered = this.db.prepare("SELECT 1 FROM answer WHERE grp_id = ? AND date = ? AND member_id = ?").get(m.grp_id, dateInZone(at, m.gtz), m.id);
      this.db.prepare("UPDATE member SET reminder_last = ? WHERE id = ?").run(day, m.id);
      // An important day is the one reason to come after answering; the push still carries nothing.
      if (answered && !this.dayDue(m.grp_id, m.id, day)) continue;
      const subs = this.db.prepare("SELECT device_id, endpoint_enc FROM push_sub WHERE member_id = ?").all(m.id) as { device_id: string; endpoint_enc: Buffer }[];
      for (const s of subs) {
        const endpoint = decrypt(this.dataKey, s.endpoint_enc, `push:${s.device_id}`);
        let status = 0;
        try {
          status = await this.send(endpoint);
        } catch {
          status = 0;
        }
        if (status === 404 || status === 410) this.db.prepare("DELETE FROM push_sub WHERE device_id = ?").run(s.device_id);
        else if (status >= 200 && status < 300) count++;
        else this.db.prepare("UPDATE push_sub SET failures = failures + 1 WHERE device_id = ?").run(s.device_id);
      }
    }
    // After many failed attempts the subscription is dropped; the app then shows the in-app hint.
    this.db.prepare("DELETE FROM push_sub WHERE failures >= 7").run();
    return count;
  }

  private async httpSend(endpoint: string): Promise<number> {
    if (this.mode === "fake") {
      this.sent.push(endpoint);
      return 201;
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { TTL: "3600", Urgency: "normal", Authorization: vapidHeader(this.vapid!, endpoint, this.subject, this.now()), "Content-Length": "0" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    return res.status;
  }
}
