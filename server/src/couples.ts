// Couple pairing (F-02, F-07), devices, the shared daily question and the reveal rule (A-02).
// Privacy: no method logs. Names and answers are stored encrypted (N-04).
import type { Config } from "./config.js";
import { decrypt, decryptBytes, encrypt, keyedHash, newId, newPassphrase, newToken, normalizePassphrase, sameHash } from "./crypto.js";
import type { DB } from "./db.js";
import type { EventHub } from "./events.js";
import { CoupleConfig } from "./config.service.js";
import { withoutTopics } from "./shared/config.js";
import {
  addDays,
  CATCH_UP_DAYS,
  dateInZone,
  REACTIONS,
  seasonalQuestion,
  seasonDay,
  selectQuestion,
  servablePool,
  validateAnswer,
  variantFor,
  type AnswerValue,
  type ContentMode,
  type Question,
  type Season,
  type Variant,
} from "./shared/logic.js";

/** Which question an invitation shows (F-94): no answer, no name beyond the inviting person. */
export interface InviteQuestion {
  date: string;
  questionId: string;
  variant: Variant;
}

function parseFirst(v: unknown): { date: string; questionId: string; value: unknown } | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o["date"] !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o["date"])) return null;
  if (typeof o["questionId"] !== "string" || o["questionId"].length > 40) return null;
  return { date: o["date"], questionId: o["questionId"], value: o["value"] };
}

export const INVITE_TTL_MS = 24 * 60 * 60 * 1000; // F-02: invitation expires after 24 hours
const NAME_MAX = 40;
const VAULT_MAX_BYTES = 64 * 1024;

export interface Auth {
  deviceId: string;
  memberId: string;
  groupId: string;
  slot: number;
}

export interface DayView {
  date: string;
  questionId: string;
  /** A/B wording of the question for this couple (F-60); "a" without a test. */
  variant: Variant;
  mine: AnswerValue | null;
  myReaction: string | null;
  partnerAnswered: boolean;
  revealed: boolean;
  revealedBy: "both" | "timeout" | null;
  /** Only present when revealed (A-02). */
  partner: AnswerValue | null;
  partnerReaction: string | null;
  /** Length of the own voice note in ms, if any (F-11). */
  myVoiceMs: number | null;
  /** Only present when revealed (A-02). */
  partnerVoiceMs: number | null;
  /** A day of a seasonal pack (M18d), e.g. Advent day 5. */
  season: { name: Season; day: number } | null;
  /**
   * Only in today's view, only for the person who has not answered it: a seasonal day that stays
   * open for a few days (M18d). Never says anything about the other person's answer (A-02).
   */
  catchUp?: CatchUp | null;
  /**
   * Only in today's view: a season both chose is running, but today's question was already
   * answered before, so it stays; the season's questions start on this date (M18d).
   */
  seasonStarts?: { name: Season; date: string } | null;
}

export interface CatchUp {
  date: string;
  questionId: string;
  variant: Variant;
  season: { name: Season; day: number };
}

export const VOICE_MAX_BYTES = 2 * 1024 * 1024;
export const VOICE_MAX_MS = 60_000;
const VOICE_MIME = /^audio\/(webm|ogg|mp4)(;\s*codecs="?[\w.,\s-]+"?)?$/;

/** Checks that the bytes really are the container the type claims (no arbitrary uploads). */
function looksLikeAudio(mime: string, data: Buffer): boolean {
  if (mime.startsWith("audio/webm")) return data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (mime.startsWith("audio/ogg")) return data.subarray(0, 4).toString("latin1") === "OggS";
  return data.subarray(4, 8).toString("latin1") === "ftyp";
}

export type Fail = { error: "invalid_name" | "invalid_key" | "invalid" | "expired" | "full" | "locked" | "invalid_answer" | "not_found" | "too_large" | "consent_required" };

interface GroupRow {
  id: string;
  created_at: number;
  tz: string;
  seed: string;
  status: "open" | "paired";
  pass_hash: string;
  invite_expires_at: number;
}
interface MemberRow {
  id: string;
  grp_id: string;
  slot: number;
  name_enc: Buffer;
  personal_hash: string;
  vault: Buffer | null;
  vault_updated_at: number | null;
  memorial_since: number | null;
}

function cleanName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const n = name.normalize("NFC").replace(/\s+/g, " ").trim();
  return n.length >= 1 && n.length <= NAME_MAX ? n : null;
}

/** Client-derived key for the personal passphrase: 32 bytes, base64url (43 chars). */
function validPersonalAuth(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);
}

function validTimeZone(tz: unknown): string {
  if (typeof tz === "string" && tz.length <= 64) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return tz;
    } catch {
      /* fall through */
    }
  }
  return "Europe/Berlin";
}

export class Couples {
  constructor(
    private db: DB,
    private cfg: Pick<Config, "hashKey" | "dataKey">,
    private questions: Question[],
    private hub: EventHub,
    private now: () => number = Date.now,
    private content: ContentMode = "all",
  ) {
    this.config = new CoupleConfig(db, cfg, hub, now);
  }

  readonly config: CoupleConfig;

  // ---------- hashing helpers ----------

  private passHash(passphrase: string): string {
    return keyedHash(this.cfg.hashKey, "pass", normalizePassphrase(passphrase));
  }
  private personalHash(auth: string): string {
    return keyedHash(this.cfg.hashKey, "personal", auth);
  }
  private tokenHash(token: string): string {
    return keyedHash(this.cfg.hashKey, "token", token);
  }

  private encName(memberId: string, name: string): Buffer {
    return encrypt(this.cfg.dataKey, name, `name:${memberId}`);
  }
  private decName(m: MemberRow): string {
    return decrypt(this.cfg.dataKey, m.name_enc, `name:${m.id}`);
  }

  /** Couples that take a seat (M14 beta limit): paired, or with an invitation that is still valid. */
  activeCount(): number {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM grp WHERE status = 'paired' OR invite_expires_at > ?").get(this.now()) as { n: number };
    return r.n;
  }

  /** New device token for a person (also used by the Google sign-in, M8). */
  addDevice(memberId: string): string {
    const token = newToken();
    const t = this.now();
    this.db
      .prepare("INSERT INTO device (id, member_id, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)")
      .run(newId(), memberId, this.tokenHash(token), t, t);
    return token;
  }

  /** A new random passphrase whose hash is not in use yet. */
  private freshPassphrase(): { words: string[]; hash: string } {
    for (;;) {
      const words = newPassphrase();
      const hash = this.passHash(words.join(" "));
      if (!this.db.prepare("SELECT 1 FROM grp WHERE pass_hash = ?").get(hash)) return { words, hash };
    }
  }

  private group(id: string): GroupRow {
    return this.db.prepare("SELECT * FROM grp WHERE id = ?").get(id) as GroupRow;
  }
  private members(groupId: string): MemberRow[] {
    return this.db.prepare("SELECT * FROM member WHERE grp_id = ? ORDER BY slot").all(groupId) as MemberRow[];
  }

  // ---------- pairing ----------

  create(input: { name: unknown; tz: unknown; personalAuth: unknown }): Fail | { token: string; passphrase: string[]; expiresAt: number } {
    const name = cleanName(input.name);
    if (!name) return { error: "invalid_name" };
    if (!validPersonalAuth(input.personalAuth)) return { error: "invalid_key" };
    const t = this.now();
    const groupId = newId();
    const memberId = newId();
    const { words, hash } = this.freshPassphrase();
    const expiresAt = t + INVITE_TTL_MS;
    let token = "";
    this.db.transaction(() => {
      this.db
        .prepare("INSERT INTO grp (id, created_at, tz, seed, status, pass_hash, invite_expires_at) VALUES (?, ?, ?, ?, 'open', ?, ?)")
        .run(groupId, t, validTimeZone(input.tz), newId(), hash, expiresAt);
      this.db
        .prepare("INSERT INTO member (id, grp_id, slot, name_enc, personal_hash, joined_at) VALUES (?, ?, 1, ?, ?, ?)")
        .run(memberId, groupId, this.encName(memberId, name), this.personalHash(input.personalAuth as string), t);
      token = this.addDevice(memberId);
    })();
    return { token, passphrase: words, expiresAt };
  }

  private findByPassphrase(passphrase: unknown): GroupRow | undefined {
    if (typeof passphrase !== "string" || passphrase.length > 300) return undefined;
    const hash = this.passHash(passphrase);
    const row = this.db.prepare("SELECT * FROM grp WHERE pass_hash = ?").get(hash) as GroupRow | undefined;
    return row && sameHash(row.pass_hash, hash) ? row : undefined;
  }

  /** E-10: before joining, show who invited. Reveals nothing once the couple is complete. */
  preview(passphrase: unknown): Fail | { creatorName: string; expiresAt: number; today: InviteQuestion } {
    const g = this.findByPassphrase(passphrase);
    if (!g) return { error: "invalid" };
    if (g.status === "paired") return { error: "full" };
    if (g.invite_expires_at < this.now()) return { error: "expired" };
    const creator = this.members(g.id)[0]!;
    // F-94: the couple's question of today, so the invited person can answer before joining.
    // Only which question it is: never whether or what the other person answered (A-02).
    const date = this.today(g);
    const questionId = this.ensureDaily(g, date);
    const q = this.questions.find((x) => x.id === questionId);
    return { creatorName: this.decName(creator), expiresAt: g.invite_expires_at, today: { date, questionId, variant: q ? variantFor(q, g.seed) : "a" } };
  }

  join(input: { passphrase: unknown; name: unknown; personalAuth: unknown; first?: unknown }): Fail | { token: string; first?: "saved" | "stale" } {
    const name = cleanName(input.name);
    if (!name) return { error: "invalid_name" };
    if (!validPersonalAuth(input.personalAuth)) return { error: "invalid_key" };
    const g = this.findByPassphrase(input.passphrase);
    if (!g) return { error: "invalid" };
    if (g.status === "paired") return { error: "full" };
    if (g.invite_expires_at < this.now()) return { error: "expired" };
    // F-94: an answer to the invitation's question, kept on the device until now. It counts only
    // for today's question; after midnight or a changed question the person answers again.
    const firstIn = parseFirst(input.first);
    if (input.first !== undefined && input.first !== null && !firstIn) return { error: "invalid_answer" };
    const memberId = newId();
    const t = this.now();
    let token = "";
    let first: "saved" | "stale" | undefined;
    let revealed = false;
    const ok = this.db.transaction(() => {
      // Re-check inside the transaction: the seat can be taken only once.
      const updated = this.db.prepare("UPDATE grp SET status = 'paired' WHERE id = ? AND status = 'open'").run(g.id);
      if (updated.changes !== 1) return false;
      this.db
        .prepare("INSERT INTO member (id, grp_id, slot, name_enc, personal_hash, joined_at) VALUES (?, ?, 2, ?, ?, ?)")
        .run(memberId, g.id, this.encName(memberId, name), this.personalHash(input.personalAuth as string), t);
      token = this.addDevice(memberId);
      if (firstIn) {
        const date = this.today(g);
        const questionId = this.ensureDaily(g, date);
        const q = this.questions.find((x) => x.id === questionId);
        const valid = q && firstIn.date === date && firstIn.questionId === questionId ? validateAnswer(q, firstIn.value) : null;
        if (valid) {
          revealed = this.storeAnswer(g, date, memberId, valid, t) === "revealed";
          first = "saved";
        } else first = "stale";
      }
      return true;
    })();
    if (!ok) return { error: "full" };
    this.hub.publish(g.id, "paired");
    if (revealed) this.hub.publish(g.id, "revealed");
    return first ? { token, first } : { token };
  }

  /** Proves the personal passphrase of a person (M8: consent to the key escrow). */
  checkPersonal(memberId: string, personalAuth: unknown): boolean {
    if (!validPersonalAuth(personalAuth)) return false;
    const m = this.db.prepare("SELECT personal_hash FROM member WHERE id = ?").get(memberId) as { personal_hash: string } | undefined;
    return Boolean(m && sameHash(m.personal_hash, this.personalHash(personalAuth)));
  }

  /** New device with the own personal passphrase (F-07, M21). The shared passphrase is no longer
   *  needed: the invited person never saw it, and only the person themselves knows the personal one.
   *  A shared passphrase that is still sent must match, as before. */
  recover(input: { passphrase?: unknown; personalAuth: unknown }): Fail | { token: string } {
    if (!validPersonalAuth(input.personalAuth)) return { error: "invalid" };
    const hash = this.personalHash(input.personalAuth);
    if (input.passphrase !== undefined && input.passphrase !== "") {
      const g = this.findByPassphrase(input.passphrase);
      if (!g) return { error: "invalid" };
      const member = this.members(g.id).find((m) => sameHash(m.personal_hash, hash));
      return member ? { token: this.addDevice(member.id) } : { error: "invalid" };
    }
    const rows = this.db.prepare("SELECT id FROM member WHERE personal_hash = ? LIMIT 2").all(hash) as { id: string }[];
    // Two people with the same six random words is all but impossible; if it happens, ask for more.
    if (rows.length !== 1) return { error: "invalid" };
    return { token: this.addDevice(rows[0]!.id) };
  }

  /** New invitation while the second seat is still free (old passphrase stops working). */
  renewInvite(auth: Auth): Fail | { passphrase: string[]; expiresAt: number } {
    const g = this.group(auth.groupId);
    if (g.status !== "open") return { error: "full" };
    const { words, hash } = this.freshPassphrase();
    const expiresAt = this.now() + INVITE_TTL_MS;
    this.db.prepare("UPDATE grp SET pass_hash = ?, invite_expires_at = ? WHERE id = ?").run(hash, expiresAt, g.id);
    return { passphrase: words, expiresAt };
  }

  // ---------- devices ----------

  authenticate(token: unknown): Auth | null {
    if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
    const hash = this.tokenHash(token);
    const row = this.db
      .prepare(
        `SELECT d.id AS deviceId, d.token_hash AS th, d.last_seen_at AS seen, m.id AS memberId, m.grp_id AS groupId, m.slot AS slot
         FROM device d JOIN member m ON m.id = d.member_id WHERE d.token_hash = ?`,
      )
      .get(hash) as (Auth & { th: string; seen: number }) | undefined;
    if (!row || !sameHash(row.th, hash)) return null;
    const t = this.now();
    if (t - row.seen > 60_000) this.db.prepare("UPDATE device SET last_seen_at = ? WHERE id = ?").run(t, row.deviceId);
    return { deviceId: row.deviceId, memberId: row.memberId, groupId: row.groupId, slot: row.slot };
  }

  logout(auth: Auth): void {
    this.db.prepare("DELETE FROM device WHERE id = ?").run(auth.deviceId);
  }

  me(auth: Auth) {
    const g = this.group(auth.groupId);
    const ms = this.members(auth.groupId);
    const mine = ms.find((m) => m.id === auth.memberId)!;
    const partner = ms.find((m) => m.id !== auth.memberId);
    return {
      name: this.decName(mine),
      slot: mine.slot,
      partnerName: partner ? this.decName(partner) : null,
      status: g.status,
      inviteExpiresAt: g.status === "open" ? g.invite_expires_at : null,
      timeZone: g.tz,
      // Only the person's own memorial mode (F-47); the other person never learns of it.
      memorial: mine.memorial_since !== null,
    };
  }

  /** Memorial mode (F-47): one person alone starts or ends it, for themselves only. */
  setMemorial(auth: Auth, on: unknown): Fail | { memorial: boolean } {
    if (typeof on !== "boolean") return { error: "invalid" };
    this.db.prepare("UPDATE member SET memorial_since = ? WHERE id = ?").run(on ? this.now() : null, auth.memberId);
    return { memorial: on };
  }

  // ---------- daily ritual ----------

  private today(g: GroupRow): string {
    return dateInZone(new Date(this.now()), g.tz);
  }

  /** The seasonal question of a date (M18d) if both chose the season and its topic is not excluded. */
  private seasonalFor(g: GroupRow, date: string, excluded: readonly string[]): Question | null {
    const q = seasonalQuestion(this.questions, this.content, this.config.seasons(g.id), date);
    return q && !q.tags.some((t) => excluded.includes(t)) ? q : null;
  }

  private ensureDaily(g: GroupRow, date: string): string {
    const row = this.db.prepare("SELECT question_id FROM daily WHERE grp_id = ? AND date = ?").get(g.id, date) as
      | { question_id: string }
      | undefined;
    const excluded = this.config.excludedTopics(g.id);
    // Served status (A-12), base pool plus the packs both chose (F-20), then excluded topics.
    const pool = servablePool(this.questions, this.content, this.config.packs(g.id));
    // A running season both chose (M18d) gives the question of its day instead.
    const seasonal = this.seasonalFor(g, date, excluded);
    if (row) {
      // A topic excluded after today's question was chosen (F-81): choose again while nobody answered.
      // The same when the question is no longer served (retired, or a pack or season was turned off).
      const q = this.questions.find((x) => x.id === row.question_id);
      const hit = seasonal
        ? q?.id !== seasonal.id
        : !q || Boolean(q.season) || q.tags.some((t) => excluded.includes(t)) || (pool.length > 0 && !pool.some((x) => x.id === q.id));
      const untouched =
        !this.db.prepare("SELECT 1 FROM answer WHERE grp_id = ? AND date = ?").get(g.id, date) &&
        !this.db.prepare("SELECT 1 FROM voice WHERE grp_id = ? AND date = ?").get(g.id, date);
      if (!hit || !untouched) return row.question_id;
      this.db.prepare("DELETE FROM daily WHERE grp_id = ? AND date = ?").run(g.id, date);
    }
    if (seasonal) {
      this.db.prepare("INSERT OR IGNORE INTO daily (grp_id, date, question_id) VALUES (?, ?, ?)").run(g.id, date, seasonal.id);
      return (this.db.prepare("SELECT question_id FROM daily WHERE grp_id = ? AND date = ?").get(g.id, date) as { question_id: string })
        .question_id;
    }
    const history = (
      this.db.prepare("SELECT date, question_id FROM daily WHERE grp_id = ?").all(g.id) as { date: string; question_id: string }[]
    ).map((h) => ({ date: h.date, questionId: h.question_id }));
    const q = selectQuestion(withoutTopics(pool.length ? pool : this.questions, excluded), history, date, g.seed);
    this.db.prepare("INSERT OR IGNORE INTO daily (grp_id, date, question_id) VALUES (?, ?, ?)").run(g.id, date, q.id);
    return (this.db.prepare("SELECT question_id FROM daily WHERE grp_id = ? AND date = ?").get(g.id, date) as { question_id: string })
      .question_id;
  }

  private readAnswer(row: { value_enc: Buffer; member_id: string }, groupId: string, date: string): AnswerValue {
    return JSON.parse(decrypt(this.cfg.dataKey, row.value_enc, `answer:${groupId}:${date}:${row.member_id}`)) as AnswerValue;
  }

  /** The single place that decides what a member may see of a day (A-02). */
  private view(auth: Auth, g: GroupRow, date: string, questionId: string, revealedAt: number | null): DayView {
    const rows = this.db
      .prepare("SELECT member_id, value_enc, reaction FROM answer WHERE grp_id = ? AND date = ?")
      .all(g.id, date) as { member_id: string; value_enc: Buffer; reaction: string | null }[];
    const voices = this.db.prepare("SELECT member_id, duration_ms FROM voice WHERE grp_id = ? AND date = ?").all(g.id, date) as {
      member_id: string;
      duration_ms: number;
    }[];
    const mineRow = rows.find((r) => r.member_id === auth.memberId);
    const otherRow = rows.find((r) => r.member_id !== auth.memberId);
    const over = date < this.today(g);
    // A seasonal day still open for the other person is not revealed by the end of the day (M18d).
    const revealed = revealedAt !== null || (over && rows.length > 0 && !(rows.length === 1 && this.openCatchUp(g)?.date === date));
    const q = this.questions.find((x) => x.id === questionId);
    return {
      date,
      questionId,
      variant: q ? variantFor(q, g.seed) : "a",
      mine: mineRow ? this.readAnswer(mineRow, g.id, date) : null,
      myReaction: mineRow?.reaction ?? null,
      partnerAnswered: Boolean(otherRow),
      revealed,
      revealedBy: revealedAt !== null ? "both" : revealed ? "timeout" : null,
      partner: revealed && otherRow ? this.readAnswer(otherRow, g.id, date) : null,
      partnerReaction: revealed ? (otherRow?.reaction ?? null) : null,
      myVoiceMs: voices.find((v) => v.member_id === auth.memberId)?.duration_ms ?? null,
      partnerVoiceMs: revealed ? (voices.find((v) => v.member_id !== auth.memberId)?.duration_ms ?? null) : null,
      season: q?.season && q.day ? { name: q.season, day: q.day } : null,
    };
  }

  /**
   * The one seasonal day that is still open (M18d): of the last CATCH_UP_DAYS days, the latest
   * seasonal day with exactly one answer and no reveal. Older ones reveal as usual, so at most one
   * day is ever open and nobody waits for long.
   */
  private openCatchUp(g: GroupRow): { date: string; questionId: string } | null {
    const today = this.today(g);
    const memberCount = (this.db.prepare("SELECT COUNT(*) AS n FROM member WHERE grp_id = ?").get(g.id) as { n: number }).n;
    if (memberCount < 2) return null;
    const rows = this.db
      .prepare(
        `SELECT d.date, d.question_id FROM daily d
         WHERE d.grp_id = ? AND d.date < ? AND d.date >= ? AND d.revealed_at IS NULL
           AND (SELECT COUNT(*) FROM answer a WHERE a.grp_id = d.grp_id AND a.date = d.date) = 1
         ORDER BY d.date DESC`,
      )
      .all(g.id, today, addDays(today, -CATCH_UP_DAYS)) as { date: string; question_id: string }[];
    const hit = rows.find((r) => this.questions.find((q) => q.id === r.question_id)?.season);
    return hit ? { date: hit.date, questionId: hit.question_id } : null;
  }

  todayView(auth: Auth): DayView {
    const g = this.group(auth.groupId);
    const date = this.today(g);
    const questionId = this.ensureDaily(g, date);
    const d = this.db.prepare("SELECT revealed_at FROM daily WHERE grp_id = ? AND date = ?").get(g.id, date) as { revealed_at: number | null };
    const view = this.view(auth, g, date, questionId, d.revealed_at);
    return { ...view, catchUp: this.catchUpFor(auth, g), seasonStarts: view.season ? null : this.seasonStartsFor(g, date) };
  }

  /** A running season both chose, while today's question is still the usual one (chosen and answered before). */
  private seasonStartsFor(g: GroupRow, date: string): { name: Season; date: string } | null {
    const seasonal = this.seasonalFor(g, date, this.config.excludedTopics(g.id));
    if (!seasonal?.season) return null;
    const next = addDays(date, 1);
    return seasonDay(seasonal.season, next) === null ? null : { name: seasonal.season, date: next };
  }

  /** The open seasonal day, only for the person who has not answered it (M18d). */
  private catchUpFor(auth: Auth, g: GroupRow): CatchUp | null {
    const open = this.openCatchUp(g);
    if (!open) return null;
    if (this.db.prepare("SELECT 1 FROM answer WHERE grp_id = ? AND date = ? AND member_id = ?").get(g.id, open.date, auth.memberId)) return null;
    const q = this.questions.find((x) => x.id === open.questionId);
    if (!q?.season || !q.day) return null;
    return { date: open.date, questionId: q.id, variant: variantFor(q, g.seed), season: { name: q.season, day: q.day } };
  }

  /** Answers the open seasonal day (M18d); reveals it once both answered. */
  answerCatchUp(auth: Auth, date: unknown, value: unknown): Fail | DayView {
    const g = this.group(auth.groupId);
    const result = this.db.transaction((): Fail | "answered" | "revealed" => {
      const open = this.catchUpFor(auth, g);
      if (!open || open.date !== date) return { error: "locked" };
      const q = this.questions.find((x) => x.id === open.questionId);
      const valid = q ? validateAnswer(q, value) : null;
      if (!valid) return { error: "invalid_answer" };
      return this.storeAnswer(g, open.date, auth.memberId, valid, this.now());
    })();
    if (typeof result === "object") return result;
    this.hub.publish(g.id, result);
    return this.todayView(auth);
  }

  answer(auth: Auth, value: unknown): Fail | DayView {
    const g = this.group(auth.groupId);
    const date = this.today(g);
    const questionId = this.ensureDaily(g, date);
    const q = this.questions.find((x) => x.id === questionId);
    const valid = q ? validateAnswer(q, value) : null;
    if (!valid) return { error: "invalid_answer" };
    const result = this.db.transaction((): Fail | "answered" | "revealed" => {
      const d = this.db.prepare("SELECT revealed_at FROM daily WHERE grp_id = ? AND date = ?").get(g.id, date) as { revealed_at: number | null };
      if (d.revealed_at !== null) return { error: "locked" };
      return this.storeAnswer(g, date, auth.memberId, valid, this.now());
    })();
    if (typeof result === "object") return result;
    this.hub.publish(g.id, result);
    return this.todayView(auth);
  }

  /** Stores an answer and reveals the day once everybody answered. Runs inside a transaction. */
  private storeAnswer(g: GroupRow, date: string, memberId: string, valid: AnswerValue, t: number): "answered" | "revealed" {
    this.db
      .prepare(
        `INSERT INTO answer (grp_id, date, member_id, value_enc, answered_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (grp_id, date, member_id) DO UPDATE SET value_enc = excluded.value_enc, answered_at = excluded.answered_at`,
      )
      .run(g.id, date, memberId, encrypt(this.cfg.dataKey, JSON.stringify(valid), `answer:${g.id}:${date}:${memberId}`), t);
    const count = (this.db.prepare("SELECT COUNT(*) AS n FROM answer WHERE grp_id = ? AND date = ?").get(g.id, date) as { n: number }).n;
    const memberCount = (this.db.prepare("SELECT COUNT(*) AS n FROM member WHERE grp_id = ?").get(g.id) as { n: number }).n;
    if (memberCount >= 2 && count >= memberCount) {
      this.db.prepare("UPDATE daily SET revealed_at = ? WHERE grp_id = ? AND date = ?").run(t, g.id, date);
      return "revealed";
    }
    return "answered";
  }

  react(auth: Auth, emoji: unknown): Fail | DayView {
    if (emoji !== null && !(REACTIONS as readonly unknown[]).includes(emoji)) return { error: "invalid" };
    const view = this.todayView(auth);
    if (!view.revealed || !view.mine) return { error: "locked" };
    this.db
      .prepare("UPDATE answer SET reaction = ? WHERE grp_id = ? AND date = ? AND member_id = ?")
      .run(emoji, auth.groupId, view.date, auth.memberId);
    this.hub.publish(auth.groupId, "reaction");
    return this.todayView(auth);
  }

  /** Revealed days, newest first. */
  history(auth: Auth): DayView[] {
    const g = this.group(auth.groupId);
    const today = this.today(g);
    const days = this.db
      .prepare(
        `SELECT d.date, d.question_id, d.revealed_at FROM daily d
         WHERE d.grp_id = ? AND (d.revealed_at IS NOT NULL OR d.date < ?)
           AND EXISTS (SELECT 1 FROM answer a WHERE a.grp_id = d.grp_id AND a.date = d.date)
         ORDER BY d.date DESC LIMIT 400`,
      )
      .all(g.id, today) as { date: string; question_id: string; revealed_at: number | null }[];
    return days.map((d) => this.view(auth, g, d.date, d.question_id, d.revealed_at));
  }

  // ---------- voice note (F-11) ----------

  /** Adds or replaces today's own voice note. Locked once the day is revealed. */
  voicePut(auth: Auth, input: { mime: unknown; durationMs: unknown; data: unknown }): Fail | DayView {
    const { mime, durationMs, data } = input;
    if (typeof mime !== "string" || !VOICE_MIME.test(mime)) return { error: "invalid" };
    if (!Buffer.isBuffer(data) || data.length < 16 || !looksLikeAudio(mime, data)) return { error: "invalid" };
    if (data.length > VOICE_MAX_BYTES) return { error: "too_large" };
    const ms = Number(durationMs);
    if (!Number.isInteger(ms) || ms < 1 || ms > VOICE_MAX_MS + 1500) return { error: "invalid" };
    const view = this.todayView(auth);
    if (view.revealed) return { error: "locked" };
    this.db
      .prepare(
        `INSERT INTO voice (grp_id, date, member_id, mime, duration_ms, data_enc, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (grp_id, date, member_id) DO UPDATE SET mime = excluded.mime, duration_ms = excluded.duration_ms,
           data_enc = excluded.data_enc, created_at = excluded.created_at`,
      )
      .run(auth.groupId, view.date, auth.memberId, mime, Math.min(ms, VOICE_MAX_MS), encrypt(this.cfg.dataKey, data, this.voiceAad(auth.groupId, view.date, auth.memberId)), this.now());
    return this.todayView(auth);
  }

  voiceDelete(auth: Auth): Fail | DayView {
    const view = this.todayView(auth);
    if (view.revealed) return { error: "locked" };
    this.db.prepare("DELETE FROM voice WHERE grp_id = ? AND date = ? AND member_id = ?").run(auth.groupId, view.date, auth.memberId);
    return this.todayView(auth);
  }

  /** The own note any time; the partner's only after the reveal (A-02). */
  voiceGet(auth: Auth, date: unknown, who: unknown): Fail | { mime: string; data: Buffer } {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || (who !== "mine" && who !== "partner")) return { error: "invalid" };
    const g = this.group(auth.groupId);
    const d = this.db.prepare("SELECT question_id, revealed_at FROM daily WHERE grp_id = ? AND date = ?").get(g.id, date) as
      | { question_id: string; revealed_at: number | null }
      | undefined;
    if (!d) return { error: "not_found" };
    if (who === "partner" && !this.view(auth, g, date, d.question_id, d.revealed_at).revealed) return { error: "not_found" };
    const row = this.db
      .prepare(`SELECT member_id, mime, data_enc FROM voice WHERE grp_id = ? AND date = ? AND member_id ${who === "mine" ? "=" : "!="} ?`)
      .get(g.id, date, auth.memberId) as { member_id: string; mime: string; data_enc: Buffer } | undefined;
    if (!row) return { error: "not_found" };
    return { mime: row.mime, data: decryptBytes(this.cfg.dataKey, row.data_enc, this.voiceAad(g.id, date, row.member_id)) };
  }

  private voiceAad(groupId: string, date: string, memberId: string): string {
    return `voice:${groupId}:${date}:${memberId}`;
  }

  // ---------- separation and export (F-42, F-43, F-44, F-90) ----------

  /**
   * Unpairing: one person, at once, no consent, no reason (F-42, E-03). Deletes the whole couple
   * space for both: members, devices, answers, voice notes, profiles, shared values, proposals,
   * logs and versions (ON DELETE CASCADE). Nothing is archived. The other person gets a signal
   * without content; their devices are signed out because their tokens no longer exist.
   * Deleting the account is the same on the server: a member exists only inside a couple.
   */
  unpair(auth: Auth): void {
    this.db.prepare("DELETE FROM grp WHERE id = ?").run(auth.groupId);
    // Move the deleted pages out of the write-ahead log, so no copy stays in a side file.
    this.db.pragma("wal_checkpoint(TRUNCATE)");
    this.hub.publish(auth.groupId, "unpaired");
  }

  /** Own content only (F-44): never the other person's answers, voice notes or excluded topics. */
  exportMine(auth: Auth) {
    const config = this.config.view(auth);
    const g = this.group(auth.groupId);
    const variantOf = (id: string) => {
      const q = this.questions.find((x) => x.id === id);
      return q ? variantFor(q, g.seed) : "a";
    };
    const rows = this.db
      .prepare(
        `SELECT a.date, d.question_id, a.member_id, a.value_enc, a.reaction, a.answered_at FROM answer a
         JOIN daily d ON d.grp_id = a.grp_id AND d.date = a.date
         WHERE a.grp_id = ? AND a.member_id = ? ORDER BY a.date`,
      )
      .all(auth.groupId, auth.memberId) as { date: string; question_id: string; member_id: string; value_enc: Buffer; reaction: string | null; answered_at: number }[];
    const voices = this.db.prepare("SELECT date, mime, duration_ms, data_enc FROM voice WHERE grp_id = ? AND member_id = ? ORDER BY date").all(auth.groupId, auth.memberId) as {
      date: string;
      mime: string;
      duration_ms: number;
      data_enc: Buffer;
    }[];
    return {
      format: "miteinander-export",
      version: 1,
      exportedAt: new Date(this.now()).toISOString(),
      me: { name: config.me.name, profile: config.me.profile, consents: config.me.consents },
      sharedAgreed: config.shared,
      answers: rows.map((r) => ({
        date: r.date,
        questionId: r.question_id,
        variant: variantOf(r.question_id),
        answer: this.readAnswer(r, auth.groupId, r.date),
        myReaction: r.reaction,
        answeredAt: new Date(r.answered_at).toISOString(),
      })),
      voiceNotes: voices.map((v) => ({
        date: v.date,
        mime: v.mime,
        durationMs: v.duration_ms,
        base64: decryptBytes(this.cfg.dataKey, v.data_enc, this.voiceAad(auth.groupId, v.date, auth.memberId)).toString("base64"),
      })),
    };
  }

  // ---------- personal vault (client-side encrypted, F-07) ----------

  vaultGet(auth: Auth): { data: string | null; updatedAt: number | null; wrap: string | null } {
    const m = this.db.prepare("SELECT vault, vault_updated_at, vault_wrap FROM member WHERE id = ?").get(auth.memberId) as Pick<MemberRow, "vault" | "vault_updated_at"> & {
      vault_wrap: Buffer | null;
    };
    return { data: m.vault ? m.vault.toString("base64") : null, updatedAt: m.vault_updated_at, wrap: m.vault_wrap ? m.vault_wrap.toString("base64") : null };
  }

  /** M21: the vault key wrapped with the key from the personal passphrase, done on the device.
   *  The passphrase is proven, so no device can store a wrap that the passphrase cannot open. */
  vaultWrapPut(auth: Auth, wrap: unknown, personalAuth: unknown): Fail | { ok: true } {
    const bytes = wrapBytes(wrap);
    if (!bytes || !this.checkPersonal(auth.memberId, personalAuth)) return { error: "invalid" };
    this.db.prepare("UPDATE member SET vault_wrap = ? WHERE id = ?").run(bytes, auth.memberId);
    return { ok: true };
  }

  vaultPut(auth: Auth, data: unknown): Fail | { updatedAt: number } {
    if (typeof data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return { error: "invalid" };
    const bytes = Buffer.from(data, "base64");
    if (bytes.length > VAULT_MAX_BYTES) return { error: "too_large" };
    const t = this.now();
    this.db.prepare("UPDATE member SET vault = ?, vault_updated_at = ? WHERE id = ?").run(bytes, t, auth.memberId);
    return { updatedAt: t };
  }
}

/** A wrapped vault key: base64 of iv (12) + 32-byte key + tag (16) = 60 bytes. */
export function wrapBytes(wrap: unknown): Buffer | null {
  if (typeof wrap !== "string" || wrap.length > 200 || !/^[A-Za-z0-9+/]+={0,2}$/.test(wrap)) return null;
  const b = Buffer.from(wrap, "base64");
  return b.length === 60 ? b : null;
}
