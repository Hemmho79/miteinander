// State transitions of the solo ritual, free of storage and timers so they can be unit-tested.
import type { DayEntry, SoloSettings } from "./db";
import { partnerAnswer, partnerReaction, selectQuestion, type AnswerValue } from "./logic";
import { questionById, soloPool } from "./questions";
import { withoutTopics } from "../../../server/src/shared/config";

export function defaultSettings(seed: string): SoloSettings {
  return { ageConfirmed: false, mode: null, seed, partnerName: "", partnerPronouns: "" };
}

/** Ensures today has a question and reveals earlier days that were answered but not revealed (F-10). */
export function settle(
  days: DayEntry[],
  today: string,
  seed: string,
  now: number,
  excluded: readonly string[] = [],
): { days: DayEntry[]; changed: DayEntry[] } {
  const changed: DayEntry[] = [];
  const mapped = days.map((d) => {
    if (d.date < today && d.mine && !d.revealedAt) {
      const q = questionById(d.questionId);
      const next: DayEntry = {
        ...d,
        partner: d.partner ?? (q ? partnerAnswer(q, d.date, seed) : undefined),
        partnerAnsweredAt: d.partnerAnsweredAt ?? now,
        partnerReaction: d.partnerReaction ?? partnerReaction(d.date, seed),
        revealedAt: now,
        revealedBy: "timeout",
      };
      changed.push(next);
      return next;
    }
    return d;
  });
  // A topic excluded after today's question was chosen: choose again while untouched (F-81).
  // The same when the question is no longer served (retired, or not approved in production).
  const pool = soloPool();
  const current = mapped.find((d) => d.date === today);
  const currentQ = current && questionById(current.questionId);
  const hit = current && !current.mine && !current.myVoice && (!currentQ || currentQ.tags.some((t) => excluded.includes(t)) || !pool.includes(currentQ));
  const out = hit ? mapped.filter((d) => d !== current) : mapped;
  if (!out.some((d) => d.date === today)) {
    const q = selectQuestion(withoutTopics(pool, excluded), out, today, seed);
    const entry: DayEntry = { date: today, questionId: q.id };
    out.push(entry);
    changed.push(entry);
  }
  return { days: out, changed };
}

export function answer(day: DayEntry, value: AnswerValue, now: number): DayEntry {
  if (day.revealedAt) return day; // locked after the reveal
  return { ...day, mine: value, answeredAt: now };
}

export function partnerAnswers(day: DayEntry, seed: string, now: number): DayEntry {
  if (!day.mine || day.partner) return day;
  const q = questionById(day.questionId);
  if (!q) return day;
  return { ...day, partner: partnerAnswer(q, day.date, seed), partnerAnsweredAt: now };
}

export function reveal(day: DayEntry, seed: string, now: number): DayEntry {
  if (!day.mine || !day.partner || day.revealedAt) return day;
  return { ...day, revealedAt: now, revealedBy: "both", partnerReaction: partnerReaction(day.date, seed) };
}

export function react(day: DayEntry, emoji: string | undefined): DayEntry {
  if (!day.revealedAt) return day;
  return { ...day, myReaction: emoji };
}
