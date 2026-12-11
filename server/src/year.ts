// "Euer Jahr in Herzen" (M18c, F-94, F-34) and the monthly review (M28, F-33): counts per year
// and month, never content. Revealed days only (A-02),
// heart days only once both submitted (F-91). Seeing the numbers is free; sharing them as a card
// needs paid Plus and the consent of both (F-30, F-31).
import type { Auth } from "./couples.js";
import type { DB } from "./db.js";
import { dateInZone } from "./shared/logic.js";
import { DAY_KINDS, type DayKind } from "./shared/vacation.js";
import { monthDone, topKind, yearOpen, type MonthStats, type YearStats } from "./shared/year.js";
import type { VacationService } from "./vacation.js";

export class YearService {
  constructor(
    private db: DB,
    private vacation: VacationService,
    private now: () => number,
  ) {}

  private today(auth: Auth): string {
    const g = this.db.prepare("SELECT tz FROM grp WHERE id = ?").get(auth.groupId) as { tz: string } | undefined;
    return dateInZone(new Date(this.now()), g?.tz ?? "UTC");
  }

  /** Everything both did together, by local date of the couple (A-02: only what both shared). */
  private events(auth: Auth): { date: string; what: "questions" | "checkins" | "ownQuestions" | "houseRounds" }[] {
    const g = this.db.prepare("SELECT tz FROM grp WHERE id = ?").get(auth.groupId) as { tz: string } | undefined;
    const tz = g?.tz ?? "UTC";
    const local = (ms: number) => dateInZone(new Date(ms), tz);
    const out: ReturnType<YearService["events"]> = [];
    const days = this.db
      .prepare(
        `SELECT d.date FROM daily d WHERE d.grp_id = ? AND d.revealed_at IS NOT NULL
         AND (SELECT COUNT(*) FROM answer a WHERE a.grp_id = d.grp_id AND a.date = d.date) = 2`,
      )
      .all(auth.groupId) as { date: string }[];
    for (const d of days) out.push({ date: d.date, what: "questions" });
    const checkins = this.db.prepare("SELECT period FROM checkin_answer WHERE grp_id = ? GROUP BY period HAVING COUNT(*) = 2").all(auth.groupId) as { period: string }[];
    for (const c of checkins) out.push({ date: c.period, what: "checkins" });
    const own = this.db
      .prepare("SELECT MAX(a.answered_at) AS at FROM own_question q JOIN own_answer a ON a.question_id = q.id WHERE q.grp_id = ? GROUP BY q.id HAVING COUNT(*) = 2")
      .all(auth.groupId) as { at: number }[];
    for (const o of own) out.push({ date: local(o.at), what: "ownQuestions" });
    const house = this.db
      .prepare("SELECT MAX(a.done_at) AS at FROM house_round r JOIN house_answer a ON a.round_id = r.id WHERE r.grp_id = ? GROUP BY r.id HAVING COUNT(*) = 2")
      .all(auth.groupId) as { at: number }[];
    for (const h of house) out.push({ date: local(h.at), what: "houseRounds" });
    return out;
  }

  /** Years with something to show, newest first. */
  list(auth: Auth): YearStats[] {
    const hearts = this.vacation.hearts(auth);
    const today = this.today(auth);
    const years = new Map<number, YearStats>();
    const of = (date: string) => {
      const y = Number(date.slice(0, 4));
      if (!years.has(y))
        years.set(y, { year: y, questions: 0, hearts: 0, kinds: Object.fromEntries(DAY_KINDS.map((k) => [k, 0])) as Record<DayKind, number>, topKind: null, checkins: 0, ownQuestions: 0, houseRounds: 0 });
      return years.get(y)!;
    };
    for (const e of this.events(auth)) of(e.date)[e.what]++;
    // Only heart days up to today: a planned day in the future has not happened yet.
    for (const h of hearts.filter((x) => x.day <= today)) {
      const s = of(h.day);
      s.hearts++;
      if (h.kind) s.kinds[h.kind]++;
    }
    return [...years.values()]
      .filter((s) => yearOpen(s.year, today))
      .map((s) => ({ ...s, topKind: topKind(s.kinds) }))
      .sort((a, b) => b.year - a.year);
  }

  /** Completed months with something to show, newest first, at most twelve (M28, F-33). */
  months(auth: Auth): MonthStats[] {
    const today = this.today(auth);
    const months = new Map<string, MonthStats>();
    const of = (date: string) => {
      const m = date.slice(0, 7);
      if (!months.has(m)) months.set(m, { month: m, questions: 0, hearts: 0, checkins: 0, ownQuestions: 0, houseRounds: 0 });
      return months.get(m)!;
    };
    for (const e of this.events(auth)) of(e.date)[e.what]++;
    for (const h of this.vacation.hearts(auth)) of(h.day).hearts++;
    return [...months.values()]
      .filter((s) => monthDone(s.month, today))
      .sort((a, b) => (a.month < b.month ? 1 : -1))
      .slice(0, 12);
  }

  get(auth: Auth, year: number): YearStats | null {
    return this.list(auth).find((s) => s.year === year) ?? null;
  }
}
