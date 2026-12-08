// Ideas for a heart day (F-93, M17a). The server knows both people's "no" answers and the
// couple's vetoes; it hands out only idea ids that may be shown, in a random order per round,
// with a random share left out every day. It never says why an idea is missing, who said "no"
// or who vetoed. Nothing here logs.
import { readFileSync } from "node:fs";
import type { Auth } from "./couples.js";
import type { DB } from "./db.js";
import type { EventHub } from "./events.js";
import type { PreferencesService } from "./preferences.js";
import type { ContentMode } from "./shared/logic.js";
import type { VacationFail, VacationService } from "./vacation.js";
import { MAX_ROUNDS, candidates, nosOf, type Idea, type IdeasView } from "./shared/ideas.js";

export type { IdeasView };

export type IdeasFail = VacationFail;

export function loadIdeas(file: string): Idea[] {
  const data = JSON.parse(readFileSync(file, "utf8")) as { ideas: Idea[] };
  return data.ideas;
}

export class IdeasService {
  private ideas: Idea[];
  private ids: Set<string>;

  constructor(
    private db: DB,
    private hub: EventHub,
    private prefs: PreferencesService,
    private vacation: VacationService,
    ideas: Idea[],
    content: ContentMode,
    private now: () => number,
  ) {
    // Same rule as for questions (A-12): in production only approved content.
    this.ideas = content === "approved" ? ideas.filter((i) => i.status === "approved") : ideas;
    this.ids = new Set(this.ideas.map((i) => i.id));
  }

  private vetoed(groupId: string): string[] {
    return (this.db.prepare("SELECT idea_id FROM idea_veto WHERE grp_id = ? ORDER BY idea_id").all(groupId) as { idea_id: string }[]).map((r) => r.idea_id);
  }

  forDay(auth: Auth, planId: unknown, day: unknown, round: unknown): IdeasFail | IdeasView {
    const r = round === undefined ? 0 : Number(round);
    if (!Number.isInteger(r) || r < 0 || r >= MAX_ROUNDS) return { error: "invalid" };
    const info = this.vacation.dayInfo(auth, planId, day);
    if ("error" in info) return info;
    const vetoed = this.vetoed(auth.groupId);
    const ids = candidates(this.ideas, {
      area: info.kind,
      day: day as string,
      // Per couple, not guessable from outside; the group id never leaves the server.
      seed: auth.groupId,
      round: r,
      nos: nosOf(...this.prefs.coupleAnswers(auth.groupId)),
      vetoed: new Set(vetoed),
      blockDays: info.blockDays,
    });
    return { ideas: ids, round: r, maxRounds: MAX_ROUNDS, vetoed };
  }

  /** "Nicht für uns": hides an idea for both, without a sender. */
  veto(auth: Auth, idea: unknown): IdeasFail | { vetoed: string[] } {
    if (typeof idea !== "string" || !this.ids.has(idea)) return { error: "invalid" };
    this.db.prepare("INSERT OR IGNORE INTO idea_veto (grp_id, idea_id, created_at) VALUES (?, ?, ?)").run(auth.groupId, idea, this.now());
    this.hub.publish(auth.groupId, "ideas");
    return { vetoed: this.vetoed(auth.groupId) };
  }

  /** Shows a hidden idea again; either person may do this. */
  unveto(auth: Auth, idea: unknown): IdeasFail | { vetoed: string[] } {
    if (typeof idea !== "string") return { error: "invalid" };
    const n = this.db.prepare("DELETE FROM idea_veto WHERE grp_id = ? AND idea_id = ?").run(auth.groupId, idea).changes;
    if (n) this.hub.publish(auth.groupId, "ideas");
    return { vetoed: this.vetoed(auth.groupId) };
  }

  exportCouple(auth: Auth): { vetoed: string[] } {
    return { vetoed: this.vetoed(auth.groupId) };
  }
}
