// Timeline "Unsere Geschichte" (M27, F-24): only what both share, nothing one-sided. The pairing
// day and milestones of questions revealed together; the app adds the anniversary and agreed
// days with a year. No content of answers, only dates and counts.
import type { Database as DB } from "better-sqlite3";
import type { Auth } from "./couples.js";
import { dateInZone } from "./shared/logic.js";

export const STORY_MILESTONES = [1, 10, 25, 50, 100, 200, 365, 500, 1000] as const;

export interface StoryView {
  pairedOn: string | null;
  revealed: number;
  milestones: { n: number; date: string }[];
}

export class StoryService {
  constructor(private db: DB) {}

  view(auth: Auth): StoryView {
    const g = this.db.prepare("SELECT tz FROM grp WHERE id = ?").get(auth.groupId) as { tz: string } | undefined;
    const joined = this.db.prepare("SELECT MAX(joined_at) AS at, COUNT(*) AS n FROM member WHERE grp_id = ?").get(auth.groupId) as { at: number | null; n: number };
    const dates = (this.db.prepare("SELECT date FROM daily WHERE grp_id = ? AND revealed_at IS NOT NULL ORDER BY date").all(auth.groupId) as { date: string }[]).map((r) => r.date);
    return {
      pairedOn: joined.n >= 2 && joined.at !== null && g ? dateInZone(new Date(joined.at), g.tz) : null,
      revealed: dates.length,
      milestones: STORY_MILESTONES.filter((n) => n <= dates.length).map((n) => ({ n, date: dates[n - 1]! })),
    };
  }
}
