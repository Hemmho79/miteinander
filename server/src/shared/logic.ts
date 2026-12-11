// Pure logic shared by server and web app: question selection (F-13), answer
// validation and the simulated test partner (F-03). No storage, no DOM, no Node APIs.

export type QuestionType = "text" | "choice" | "scale";

export interface LocalizedQuestion {
  text: string;
  impulse: string;
  options?: string[];
  minLabel?: string;
  maxLabel?: string;
}

/** Editorial status (F-60): only "approved" questions are served in production (A-12). */
export const QUESTION_STATUS = ["draft", "review", "approved", "retired"] as const;
export type QuestionStatus = (typeof QUESTION_STATUS)[number];

/** Topic packs (F-20). Questions without a pack belong to the base pool. */
export const PACKS = ["distance", "queer", "patchwork", "longterm", "fresh"] as const;
export type Pack = (typeof PACKS)[number];

/**
 * Seasonal packs (F-94, M18d): one fixed question per day of the season, only when both chose the
 * pack (F-82). Advent: 1 to 24 December. Valentine's week: 8 to 14 February.
 */
export const SEASONS = ["advent", "valentine"] as const;
export type Season = (typeof SEASONS)[number];
export const SEASON_DAYS: Record<Season, number> = { advent: 24, valentine: 7 };

/** The day of the season for a date (1 = first day), or null outside the season. */
export function seasonDay(season: Season, date: string): number | null {
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  if (season === "advent") return m === 12 && d >= 1 && d <= 24 ? d : null;
  return m === 2 && d >= 8 && d <= 14 ? d - 7 : null;
}

/** Days a seasonal question stays open for the person who has not answered yet (M18d). */
export const CATCH_UP_DAYS = 3;

/** "approved": production (A-12). "all": test and beta, drafts shown with their label. */
export type ContentMode = "approved" | "all";

export interface Question {
  id: string;
  type: QuestionType;
  tags: string[];
  status: QuestionStatus;
  pack?: Pack;
  /** Seasonal packs (M18d): the season and its day; never in the normal pool. */
  season?: Season;
  day?: number;
  scale?: { min: number; max: number };
  de: LocalizedQuestion;
  en: LocalizedQuestion;
  /** A/B test (F-60): a second wording of the question text; options and labels stay the same. */
  ab?: { de: { text: string }; en: { text: string } };
}

export type Variant = "a" | "b";

/** The wording a couple sees: fixed per couple and question. */
export function variantFor(q: Pick<Question, "id" | "ab">, seed: string): Variant {
  return q.ab ? (hash(`ab|${seed}|${q.id}`) % 2 === 0 ? "a" : "b") : "a";
}

/** The question text in a language and variant. */
export function questionText(q: Question, lang: "de" | "en", variant: Variant = "a"): string {
  return variant === "b" && q.ab ? q.ab[lang].text : q[lang].text;
}

/**
 * The questions a couple can get (F-13, F-20, A-12): served status, base pool plus chosen packs.
 * Excluded topics are applied afterwards (withoutTopics). Never empty if the pool is not.
 */
export function servablePool<Q extends Pick<Question, "status" | "pack"> & { season?: string }>(pool: Q[], mode: ContentMode, packs: readonly string[]): Q[] {
  const served = pool.filter((q) => (mode === "approved" ? q.status === "approved" : q.status !== "retired"));
  return served.filter((q) => !q.season && (!q.pack || packs.includes(q.pack)));
}

/**
 * The seasonal question for a date (M18d), if a chosen season is running and its question is
 * served (A-12). The caller applies excluded topics and falls back to the normal pool.
 */
export function seasonalQuestion(pool: Question[], mode: ContentMode, seasons: readonly string[], date: string): Question | null {
  for (const season of SEASONS) {
    if (!seasons.includes(season)) continue;
    const day = seasonDay(season, date);
    if (day === null) continue;
    const q = pool.find((x) => x.season === season && x.day === day);
    if (q && (mode === "approved" ? q.status === "approved" : q.status !== "retired")) return q;
  }
  return null;
}

export const REPEAT_AFTER_DAYS = 365; // F-13: repeat at the earliest after 12 months

/** Local calendar date as YYYY-MM-DD. */
export function localDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** The date `n` days after `date` (negative: before), as YYYY-MM-DD. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + n)).toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  const toUtc = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/** FNV-1a 32-bit hash: stable, fast, good enough to pick deterministically. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export interface AskedEntry {
  date: string;
  questionId: string;
}

/**
 * Picks the question for `date`. Same seed and history give the same result.
 * A question asked within the last 365 days is not repeated; if every question
 * was asked in that period, the one asked longest ago is used.
 */
export function selectQuestion(pool: Question[], history: AskedEntry[], date: string, seed: string): Question {
  if (pool.length === 0) throw new Error("empty question pool");
  const existing = history.find((h) => h.date === date);
  const fromHistory = existing && pool.find((q) => q.id === existing.questionId);
  if (fromHistory) return fromHistory;

  const lastAsked = new Map<string, string>();
  for (const h of history) {
    if (h.date >= date) continue;
    const prev = lastAsked.get(h.questionId);
    if (!prev || h.date > prev) lastAsked.set(h.questionId, h.date);
  }
  const sorted = [...pool].sort((a, b) => a.id.localeCompare(b.id));
  const fresh = sorted.filter((q) => {
    const last = lastAsked.get(q.id);
    return !last || daysBetween(last, date) >= REPEAT_AFTER_DAYS;
  });
  if (fresh.length > 0) return fresh[hash(`${seed}|${date}`) % fresh.length]!;

  // Pool exhausted within a year: oldest first, ties broken by id.
  return sorted.reduce((best, q) => ((lastAsked.get(q.id) ?? "") < (lastAsked.get(best.id) ?? "") ? q : best));
}

export type AnswerValue = { kind: "text"; text: string } | { kind: "choice"; index: number } | { kind: "scale"; value: number };

export const SAMPLE_TEXT_ANSWERS = 5; // keys solo.sample.0 .. solo.sample.4 in the locale files
export const REACTIONS = ["❤️", "😂", "😮", "🤔", "🙏"] as const;

/** The simulated test partner's answer: deterministic per seed, date and question. */
export function partnerAnswer(q: Question, date: string, seed: string): AnswerValue {
  const h = hash(`partner|${seed}|${date}|${q.id}`);
  if (q.type === "choice") return { kind: "choice", index: h % (q.de.options?.length ?? 1) };
  if (q.type === "scale") {
    const min = q.scale?.min ?? 1;
    const max = q.scale?.max ?? 5;
    return { kind: "scale", value: min + (h % (max - min + 1)) };
  }
  return { kind: "text", text: `sample:${h % SAMPLE_TEXT_ANSWERS}` };
}

export function partnerReaction(date: string, seed: string): string {
  return REACTIONS[hash(`reaction|${seed}|${date}`) % REACTIONS.length]!;
}

/** Validates an answer value against its question; returns a normalised value or null. */
export function validateAnswer(q: Question, v: unknown): AnswerValue | null {
  if (!v || typeof v !== "object") return null;
  const a = v as Record<string, unknown>;
  if (q.type === "text" && a["kind"] === "text" && typeof a["text"] === "string") {
    const text = a["text"].trim();
    return text.length > 0 && text.length <= 1000 ? { kind: "text", text } : null;
  }
  if (q.type === "choice" && a["kind"] === "choice" && Number.isInteger(a["index"])) {
    const index = a["index"] as number;
    return index >= 0 && index < (q.de.options?.length ?? 0) ? { kind: "choice", index } : null;
  }
  if (q.type === "scale" && a["kind"] === "scale" && Number.isInteger(a["value"])) {
    const value = a["value"] as number;
    return value >= (q.scale?.min ?? 1) && value <= (q.scale?.max ?? 5) ? { kind: "scale", value } : null;
  }
  return null;
}

/** Local calendar date (YYYY-MM-DD) of an instant in an IANA time zone. */
export function dateInZone(instant: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
  } catch {
    return instant.toISOString().slice(0, 10);
  }
}
