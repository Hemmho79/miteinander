// State transitions of the solo ritual, free of storage and timers so they can be unit-tested.
import type { DayEntry, SoloSettings } from "./db";
import { partnerAnswer, partnerReaction, selectQuestion, type AnswerValue } from "./logic";
import { questionById, QUESTIONS } from "./questions";

export function defaultSettings(seed: string): SoloSettings {
  return { ageConfirmed: false, mode: null, seed, partnerName: "", partnerPronouns: "" };
}

/** Ensures today has a question and reveals earlier days that were answered but not revealed (F-10). */
export function settle(days: DayEntry[], today: string, seed: string, now: number): { days: DayEntry[]; changed: DayEntry[] } {
  const changed: DayEntry[] = [];
  const out = days.map((d) => {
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
  if (!out.some((d) => d.date === today)) {
    const q = selectQuestion(QUESTIONS, out, today, seed);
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
