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

export interface Question {
  id: string;
  type: QuestionType;
  tags: string[];
  status: "draft" | "approved";
  scale?: { min: number; max: number };
  de: LocalizedQuestion;
  en: LocalizedQuestion;
}

export const REPEAT_AFTER_DAYS = 365; // F-13: repeat at the earliest after 12 months

/** Local calendar date as YYYY-MM-DD. */
export function localDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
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
