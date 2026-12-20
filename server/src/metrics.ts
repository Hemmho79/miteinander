// Data-minimal evaluation (F-64, Entscheidung M10-A/B) and reports (F-62, Entscheidung M10-C).
// Opt-in per person; a couple counts only when both agreed, because every figure combines data
// of both. Once a day the server stores aggregates only: per metric how many couples were looked
// at and how many met the goal. No couple, person, device, IP, name or content goes into it, and
// nothing is sent anywhere: the operator reads the figures on the server (`npm run metrics`).
// Figures for fewer than MIN_COUPLES couples are not stored, so no single couple stands out.
import type { Auth } from "./couples.js";
import { keyedHash } from "./crypto.js";
import type { DB } from "./db.js";
import { variantFor, type Question } from "./shared/logic.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const MIN_COUPLES = 10;

/** Goals of Tor 2b (Lastenheft section 5). */
export const METRICS = {
  /** Couples paired at least 48 h ago: both answered within 48 h after pairing. */
  activation: "activation",
  /** Couples paired at least 4 weeks ago: at least 3 revealed days in the last 7 days. */
  habit: "habit",
  /** Couples paired at least 60 days ago: Plus through a license (not the trial). */
  paying: "paying",
  /** All couples: exported a share card in the last 30 days (M11). Posting cannot be seen. */
  sharing: "sharing",
  /**
   * Couples paired in the last 30 days (M18a): the invited person answered the first question before
   * joining (F-94). Read from the answer's time, which equals the join time; nothing extra is stored.
   */
  invite: "invite",
} as const;
export type MetricName = keyof typeof METRICS;

export const REPORT_REASONS = ["unsuitable", "hurtful", "mistake"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export interface MetricRow {
  day: string;
  name: string;
  couples: number;
  hits: number | null;
}

export class MetricsService {
  constructor(
    private db: DB,
    private hashKey: Buffer,
    private questions: Question[],
    private now: () => number,
    /** Ideas (M17a) can be reported like questions (F-62). */
    ideaIds: readonly string[] = [],
  ) {
    this.questionIds = new Set([...questions.map((q) => q.id), ...ideaIds]);
  }

  private questionIds: Set<string>;

  /** Only the person's own choice; whether the other person agreed is not shown (no pressure, E-02). */
  view(auth: Auth): { enabled: boolean } {
    const m = this.db.prepare("SELECT metrics_ok FROM member WHERE id = ?").get(auth.memberId) as { metrics_ok: number };
    return { enabled: m.metrics_ok === 1 };
  }

  set(auth: Auth, enabled: unknown): { error: "invalid" } | { enabled: boolean } {
    if (typeof enabled !== "boolean") return { error: "invalid" };
    this.db.transaction(() => {
      this.db.prepare("UPDATE member SET metrics_ok = ? WHERE id = ?").run(enabled ? 1 : 0, auth.memberId);
      this.db.prepare("INSERT INTO consent_log (member_id, step, granted, at) VALUES (?, 'metrics', ?, ?)").run(auth.memberId, enabled ? 1 : 0, this.now());
    })();
    return this.view(auth);
  }

  /** Couples where both agreed, with the time the second person joined. */
  private couples(): { grp: string; seed: string; paired: number; members: { id: string; claim: string | null }[] }[] {
    const rows = this.db
      .prepare(
        `SELECT g.id AS grp, g.seed, m.id, m.slot, m.joined_at, m.claim_hash FROM grp g JOIN member m ON m.grp_id = g.id
         WHERE g.status = 'paired' AND NOT EXISTS (SELECT 1 FROM member x WHERE x.grp_id = g.id AND x.metrics_ok = 0)
         ORDER BY g.id, m.slot`,
      )
      .all() as { grp: string; seed: string; id: string; slot: number; joined_at: number; claim_hash: string | null }[];
    const out = new Map<string, { grp: string; seed: string; paired: number; members: { id: string; claim: string | null }[] }>();
    for (const r of rows) {
      const c = out.get(r.grp) ?? { grp: r.grp, seed: r.seed, paired: 0, members: [] };
      c.members.push({ id: r.id, claim: r.claim_hash });
      if (r.slot === 2) c.paired = r.joined_at;
      out.set(r.grp, c);
    }
    return [...out.values()].filter((c) => c.members.length === 2 && c.paired > 0);
  }

  /** Today's aggregates; computed in memory, only the totals are kept. */
  compute(): Record<MetricName, { couples: number; hits: number }> {
    const t = this.now();
    const all = this.couples();
    const result = { activation: { couples: 0, hits: 0 }, habit: { couples: 0, hits: 0 }, paying: { couples: 0, hits: 0 }, sharing: { couples: 0, hits: 0 }, invite: { couples: 0, hits: 0 } };
    // M18c: date-match cards and "Euer Jahr in Herzen" count as sharing too.
    const shared = this.db.prepare(
      "SELECT 1 FROM share WHERE grp_id = ? AND last_export_at >= ? UNION ALL SELECT 1 FROM card_share WHERE grp_id = ? AND last_export_at >= ? LIMIT 1",
    );
    const answeredBy = this.db.prepare("SELECT COUNT(DISTINCT member_id) AS n FROM answer WHERE grp_id = ? AND answered_at <= ?");
    const revealed = this.db.prepare("SELECT COUNT(*) AS n FROM daily WHERE grp_id = ? AND revealed_at >= ? AND revealed_at < ?");
    const firstAtJoin = this.db.prepare(
      "SELECT 1 FROM member m JOIN answer a ON a.grp_id = m.grp_id AND a.member_id = m.id AND a.answered_at = m.joined_at WHERE m.grp_id = ? AND m.slot = 2 LIMIT 1",
    );
    for (const c of all) {
      if (c.paired > t - 30 * DAY) {
        result.invite.couples++;
        if (firstAtJoin.get(c.grp)) result.invite.hits++;
      }
      result.sharing.couples++;
      if (shared.get(c.grp, t - 30 * DAY, c.grp, t - 30 * DAY)) result.sharing.hits++;
      if (c.paired <= t - 48 * HOUR) {
        result.activation.couples++;
        if ((answeredBy.get(c.grp, c.paired + 48 * HOUR) as { n: number }).n === 2) result.activation.hits++;
      }
      if (c.paired <= t - 28 * DAY) {
        result.habit.couples++;
        if ((revealed.get(c.grp, t - 7 * DAY, t) as { n: number }).n >= 3) result.habit.hits++;
      }
      if (c.paired <= t - 60 * DAY) {
        result.paying.couples++;
        const claims = c.members.map((m) => m.claim).filter((x): x is string => Boolean(x));
        const paid =
          claims.length > 0 &&
          this.db
            .prepare(`SELECT 1 FROM license WHERE owner_claim IN (${claims.map(() => "?").join(",")}) AND status = 'active' AND (period_end IS NULL OR period_end > ?)`)
            .get(...claims, t);
        if (paid) result.paying.hits++;
      }
    }
    return result;
  }

  /**
   * F-60: per question with a second wording and per variant, how many couples got it in the last
   * 30 days and how many of them both answered. Only consenting couples; the variant is fixed per
   * couple (variantFor), so nothing about it needs to be stored.
   */
  computeAb(): Record<string, { couples: number; hits: number }> {
    const t = this.now();
    const withAb = new Map(this.questions.filter((q) => q.ab).map((q) => [q.id, q]));
    const out: Record<string, { couples: number; hits: number }> = {};
    if (withAb.size === 0) return out;
    const from = new Date(t - 30 * DAY).toISOString().slice(0, 10);
    const days = this.db.prepare(
      `SELECT d.question_id, (SELECT COUNT(DISTINCT a.member_id) FROM answer a WHERE a.grp_id = d.grp_id AND a.date = d.date) AS n
       FROM daily d WHERE d.grp_id = ? AND d.date >= ?`,
    );
    for (const c of this.couples()) {
      const seen = new Map<string, boolean>();
      for (const d of days.all(c.grp, from) as { question_id: string; n: number }[]) {
        if (!withAb.has(d.question_id)) continue;
        seen.set(d.question_id, (seen.get(d.question_id) ?? false) || d.n === 2);
      }
      for (const [qid, both] of seen) {
        const key = `ab:${qid}:${variantFor(withAb.get(qid)!, c.seed)}`;
        const r = (out[key] ??= { couples: 0, hits: 0 });
        r.couples++;
        if (both) r.hits++;
      }
    }
    return out;
  }

  /** Stores today's aggregates (UTC day); a later run on the same day replaces them. */
  snapshot(): void {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    const r = this.compute();
    const put = this.db.prepare("INSERT OR REPLACE INTO metric_day (day, name, couples, hits) VALUES (?, ?, ?, ?)");
    this.db.transaction(() => {
      for (const name of Object.keys(METRICS) as MetricName[]) {
        const { couples, hits } = r[name];
        put.run(day, name, couples, couples >= MIN_COUPLES ? hits : null);
      }
      for (const [name, { couples, hits }] of Object.entries(this.computeAb())) put.run(day, name, couples, couples >= MIN_COUPLES ? hits : null);
    })();
  }

  history(days = 30): MetricRow[] {
    const from = new Date(this.now() - days * DAY).toISOString().slice(0, 10);
    return this.db.prepare("SELECT day, name, couples, hits FROM metric_day WHERE day >= ? ORDER BY day, name").all(from) as MetricRow[];
  }

  /** F-62: a question is reported with a fixed reason, no free text, once per person and question. */
  report(auth: Auth, questionId: unknown, reason: unknown): { error: "invalid" } | { ok: true } {
    // A question, an idea (M17a) or a place of the packs as "place:<Wikidata id>" (F-62, F-93).
    const known = typeof questionId === "string" && (this.questionIds.has(questionId) || /^place:Q[1-9]\d{0,11}$/.test(questionId));
    if (!known) return { error: "invalid" };
    if (typeof reason !== "string" || !(REPORT_REASONS as readonly string[]).includes(reason)) return { error: "invalid" };
    const day = new Date(this.now()).toISOString().slice(0, 10);
    this.db
      .prepare("INSERT OR IGNORE INTO report (question_id, reason, day, dedupe) VALUES (?, ?, ?, ?)")
      .run(questionId, reason, day, keyedHash(this.hashKey, "report", `${auth.memberId}:${questionId}`));
    return { ok: true };
  }

  reports(): { question_id: string; reason: string; n: number; last: string }[] {
    return this.db
      .prepare("SELECT question_id, reason, COUNT(*) AS n, MAX(day) AS last FROM report GROUP BY question_id, reason ORDER BY n DESC, question_id")
      .all() as { question_id: string; reason: string; n: number; last: string }[];
  }
}
