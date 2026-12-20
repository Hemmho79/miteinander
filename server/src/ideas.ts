// Ideas for a heart day (F-93, M17a). The server knows both people's "no" answers and the
// couple's vetoes; it hands out only idea ids that may be shown, in a random order per round,
// with a random share left out every day. It never says why an idea is missing, who said "no"
// or who vetoed. M17b (F-97): hearts per person (only ideas both kept leave the server), own ideas
// of the couple (encrypted) and an idea as the plan of a day. Nothing here logs.
import { readFileSync } from "node:fs";
import type { Auth } from "./couples.js";
import { decrypt, encrypt, newId } from "./crypto.js";
import type { DB } from "./db.js";
import type { EventHub } from "./events.js";
import type { PreferencesService } from "./preferences.js";
import type { ContentMode } from "./shared/logic.js";
import type { VacationFail, VacationService } from "./vacation.js";
import {
  MAX_ROUNDS,
  OWN_MAX,
  OWN_PREFIX,
  candidates,
  nosOf,
  validOwnIdea,
  type CoupleIdeasView,
  type Idea,
  type IdeasView,
  type OwnIdeaData,
  type OwnIdeaView,
} from "./shared/ideas.js";
import type { DayKind, VacationPlanView } from "./shared/vacation.js";
import { maxLevel, restPerDay } from "./shared/budget.js";

export type { CoupleIdeasView, IdeasView };

interface OwnRow {
  id: string;
  created_by: string;
  data_enc: Buffer;
}

export type IdeasFail = VacationFail;

export function loadIdeas(file: string): Idea[] {
  const data = JSON.parse(readFileSync(file, "utf8")) as { ideas: Idea[] };
  return data.ideas;
}

export class IdeasService {
  /** All ideas as shipped; the review tool (M18f) changes their status and texts while running. */
  private all: Idea[];
  private content: ContentMode;

  constructor(
    private db: DB,
    private dataKey: Buffer,
    private hub: EventHub,
    private prefs: PreferencesService,
    private vacation: VacationService,
    ideas: Idea[],
    content: ContentMode,
    private now: () => number,
  ) {
    this.all = ideas;
    this.content = content;
  }

  /** Same rule as for questions (A-12): in production only approved content; never discarded ones. */
  private get ideas(): Idea[] {
    return this.content === "approved" ? this.all.filter((i) => i.status === "approved") : this.all.filter((i) => i.status !== "retired");
  }

  private vetoed(groupId: string): string[] {
    return (this.db.prepare("SELECT idea_id FROM idea_veto WHERE grp_id = ? ORDER BY idea_id").all(groupId) as { idea_id: string }[]).map((r) => r.idea_id);
  }

  private byId(id: string): Idea | undefined {
    return this.ideas.find((i) => i.id === id);
  }

  private ownRows(groupId: string): OwnRow[] {
    return this.db.prepare("SELECT id, created_by, data_enc FROM own_idea WHERE grp_id = ? ORDER BY created_at, id").all(groupId) as OwnRow[];
  }

  private ownData(groupId: string, r: OwnRow): OwnIdeaData {
    return JSON.parse(decrypt(this.dataKey, r.data_enc, `own_idea:${groupId}:${r.id}`)) as OwnIdeaData;
  }

  private own(auth: Auth): OwnIdeaView[] {
    return this.ownRows(auth.groupId).map((r) => ({ id: r.id, byMe: r.created_by === auth.memberId, ...this.ownData(auth.groupId, r) }));
  }

  private ownArea(groupId: string, id: string): DayKind | null {
    const r = this.db.prepare("SELECT id, created_by, data_enc FROM own_idea WHERE id = ? AND grp_id = ?").get(id, groupId) as OwnRow | undefined;
    return r ? this.ownData(groupId, r).area : null;
  }

  /** An idea the couple may use: from the catalogue (as served) or one of its own. */
  private exists(groupId: string, id: string): boolean {
    return id.startsWith(OWN_PREFIX) ? this.ownArea(groupId, id) !== null : this.ideas.some((i) => i.id === id);
  }

  /**
   * Ideas both kept, minus vetoed ones and catalogue ideas a "no" excludes (so a match never
   * brings back what someone ruled out).
   */
  private matched(groupId: string): string[] {
    const rows = this.db
      .prepare("SELECT idea_id FROM idea_like WHERE grp_id = ? GROUP BY idea_id HAVING COUNT(DISTINCT member_id) = 2 ORDER BY idea_id")
      .all(groupId) as { idea_id: string }[];
    const vetoed = new Set(this.vetoed(groupId));
    const nos = nosOf(...this.prefs.coupleAnswers(groupId));
    return rows
      .map((r) => r.idea_id)
      .filter((id) => !vetoed.has(id) && this.exists(groupId, id))
      .filter((id) => id.startsWith(OWN_PREFIX) || !this.byId(id)!.tags.some((t) => nos.has(t)));
  }

  private liked(auth: Auth): string[] {
    return (this.db.prepare("SELECT idea_id FROM idea_like WHERE member_id = ? ORDER BY idea_id").all(auth.memberId) as { idea_id: string }[]).map((r) => r.idea_id);
  }

  /** Own hearts, matches, own ideas and vetoes. Never the other person's one-sided hearts. */
  couple(auth: Auth): CoupleIdeasView {
    return { liked: this.liked(auth), matched: this.matched(auth.groupId), own: this.own(auth), vetoed: this.vetoed(auth.groupId) };
  }

  /**
   * A heart on or off. The live signal goes out only when the matches change: a one-sided heart
   * must not even show as activity to the other person.
   */
  like(auth: Auth, idea: unknown, on: boolean): IdeasFail | CoupleIdeasView {
    if (typeof idea !== "string" || (on && !this.exists(auth.groupId, idea))) return { error: "invalid" };
    const before = this.matched(auth.groupId).join(",");
    if (on) this.db.prepare("INSERT OR IGNORE INTO idea_like (member_id, grp_id, idea_id, created_at) VALUES (?, ?, ?, ?)").run(auth.memberId, auth.groupId, idea, this.now());
    else this.db.prepare("DELETE FROM idea_like WHERE member_id = ? AND idea_id = ?").run(auth.memberId, idea);
    if (this.matched(auth.groupId).join(",") !== before) this.hub.publish(auth.groupId, "ideas");
    return this.couple(auth);
  }

  ownCreate(auth: Auth, data: unknown): IdeasFail | CoupleIdeasView {
    if (!validOwnIdea(data)) return { error: "invalid" };
    if (this.ownRows(auth.groupId).length >= OWN_MAX) return { error: "invalid" };
    const id = OWN_PREFIX + newId();
    const clean: OwnIdeaData = { area: data.area, budget: data.budget, title: data.title.trim(), text: data.text.trim() };
    this.db
      .prepare("INSERT INTO own_idea (id, grp_id, created_by, data_enc, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, auth.groupId, auth.memberId, encrypt(this.dataKey, JSON.stringify(clean), `own_idea:${auth.groupId}:${id}`), this.now());
    // The author keeps the own idea; it is a match once the other person keeps it too.
    this.db.prepare("INSERT OR IGNORE INTO idea_like (member_id, grp_id, idea_id, created_at) VALUES (?, ?, ?, ?)").run(auth.memberId, auth.groupId, id, this.now());
    this.hub.publish(auth.groupId, "ideas");
    return this.couple(auth);
  }

  /** Only the author changes an own idea (nobody sets what the other person wrote). */
  ownUpdate(auth: Auth, id: unknown, data: unknown): IdeasFail | CoupleIdeasView {
    if (typeof id !== "string" || !validOwnIdea(data)) return { error: "invalid" };
    const r = this.db.prepare("SELECT id, created_by, data_enc FROM own_idea WHERE id = ? AND grp_id = ?").get(id, auth.groupId) as OwnRow | undefined;
    if (!r) return { error: "not_found" };
    if (r.created_by !== auth.memberId) return { error: "locked" };
    const before = this.ownData(auth.groupId, r);
    const clean: OwnIdeaData = { area: data.area, budget: data.budget, title: data.title.trim(), text: data.text.trim() };
    this.db.prepare("UPDATE own_idea SET data_enc = ? WHERE id = ?").run(encrypt(this.dataKey, JSON.stringify(clean), `own_idea:${auth.groupId}:${id}`), id);
    // A plan for a day of another kind no longer fits.
    if (before.area !== clean.area) this.vacation.dropIdea(auth.groupId, id);
    this.hub.publish(auth.groupId, "ideas");
    return this.couple(auth);
  }

  /** The author deletes an own idea; hearts, vetoes and plans with it go too. */
  ownDelete(auth: Auth, id: unknown): IdeasFail | CoupleIdeasView {
    if (typeof id !== "string") return { error: "invalid" };
    const r = this.db.prepare("SELECT created_by FROM own_idea WHERE id = ? AND grp_id = ?").get(id, auth.groupId) as { created_by: string } | undefined;
    if (!r) return { error: "not_found" };
    if (r.created_by !== auth.memberId) return { error: "locked" };
    this.db.transaction(() => {
      this.db.prepare("DELETE FROM own_idea WHERE id = ?").run(id);
      this.db.prepare("DELETE FROM idea_like WHERE grp_id = ? AND idea_id = ?").run(auth.groupId, id);
      this.db.prepare("DELETE FROM idea_veto WHERE grp_id = ? AND idea_id = ?").run(auth.groupId, id);
      this.vacation.dropIdea(auth.groupId, id);
    })();
    this.hub.publish(auth.groupId, "ideas");
    this.hub.publish(auth.groupId, "vacation");
    return this.couple(auth);
  }

  private level(groupId: string, id: string) {
    if (!id.startsWith(OWN_PREFIX)) return this.byId(id)?.budget ?? 0;
    const r = this.db.prepare("SELECT id, created_by, data_enc FROM own_idea WHERE id = ? AND grp_id = ?").get(id, groupId) as OwnRow | undefined;
    return r ? this.ownData(groupId, r).budget : 0;
  }

  /** M17c (F-99): the most expensive level that still fits, from the budget that applies. */
  private maxBudget(auth: Auth, planId: unknown) {
    const b = this.vacation.budgetInfo(auth, planId);
    if (!b || b.applies === null) return null;
    return maxLevel(restPerDay(b.applies, b.planned.map((id) => this.level(auth.groupId, id)), b.openDays));
  }

  /** M17c: "Wie war's?"; a "not again" of either hides the idea once both answered. */
  review(auth: Auth, planId: unknown, day: unknown, data: unknown): IdeasFail | VacationPlanView {
    return this.vacation.setReview(auth, planId, day, data, (idea) => {
      this.db.prepare("INSERT OR IGNORE INTO idea_veto (grp_id, idea_id, created_at) VALUES (?, ?, ?)").run(auth.groupId, idea, this.now());
      this.hub.publish(auth.groupId, "ideas");
    });
  }

  /** An idea as the plan of a heart day (F-97): proposal and consent like the kind (F-82). */
  assign(auth: Auth, planId: unknown, day: unknown, idea: unknown): IdeasFail | VacationPlanView {
    return this.vacation.setDayIdea(auth, planId, day, idea, (id, kind) =>
      id.startsWith(OWN_PREFIX) ? this.ownArea(auth.groupId, id) === kind : this.byId(id)?.area === kind,
    );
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
      maxBudget: this.maxBudget(auth, planId),
    });
    return { ideas: ids, round: r, maxRounds: MAX_ROUNDS, vetoed };
  }

  /** "Nicht für uns": hides an idea for both, without a sender. */
  veto(auth: Auth, idea: unknown): IdeasFail | { vetoed: string[] } {
    if (typeof idea !== "string" || !this.exists(auth.groupId, idea)) return { error: "invalid" };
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

  /** Export (F-44): vetoes and own ideas of the couple, the own hearts; never the other's hearts. */
  exportCouple(auth: Auth): { vetoed: string[]; liked: string[]; matched: string[]; own: OwnIdeaView[] } {
    const v = this.couple(auth);
    return { vetoed: v.vetoed, liked: v.liked, matched: v.matched, own: v.own };
  }
}
