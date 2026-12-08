// "Euer Jahr in Herzen" (M18c, F-94): counts per year, never content. Revealed days only (A-02),
// heart days only once both submitted (F-91). Seeing the numbers is free; sharing them as a card
// needs paid Plus and the consent of both (F-30, F-31).
import type { Auth } from "./couples.js";
import type { DB } from "./db.js";
import { dateInZone } from "./shared/logic.js";
import { DAY_KINDS, type DayKind } from "./shared/vacation.js";
import { topKind, yearOpen, type YearStats } from "./shared/year.js";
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

  /** Years with something to show, newest first. */
  list(auth: Auth): YearStats[] {
    const days = this.db
      .prepare(
        `SELECT d.date FROM daily d WHERE d.grp_id = ? AND d.revealed_at IS NOT NULL
         AND (SELECT COUNT(*) FROM answer a WHERE a.grp_id = d.grp_id AND a.date = d.date) = 2`,
      )
      .all(auth.groupId) as { date: string }[];
    const hearts = this.vacation.hearts(auth);
    const today = this.today(auth);
    const years = new Map<number, YearStats>();
    const of = (date: string) => {
      const y = Number(date.slice(0, 4));
      if (!years.has(y)) years.set(y, { year: y, questions: 0, hearts: 0, kinds: Object.fromEntries(DAY_KINDS.map((k) => [k, 0])) as Record<DayKind, number>, topKind: null });
      return years.get(y)!;
    };
    for (const d of days) of(d.date).questions++;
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

  get(auth: Auth, year: number): YearStats | null {
    return this.list(auth).find((s) => s.year === year) ?? null;
  }
}
