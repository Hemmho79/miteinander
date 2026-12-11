// Ideas for a heart day (F-93, M17a). The catalogue lives in content/ideas.json (drafts until the
// client approves them, A-12). Pure functions used by server and app:
// - the server decides which ideas may be shown (a "no" of either person and a veto exclude,
//   a random share is left out every day so that missing ideas prove nothing);
// - the device weights them with what both like, filters by the place pack, the travel mode and
//   accessibility (device only), and picks three.
import type { DayKind } from "./vacation.js";
import type { PrefAnswers } from "./preferences.js";

export type IdeaArea = DayKind; // trip, outing, date
export const BUDGETS = [0, 1, 2, 3] as const; // free, up to ~20 €, up to ~50 €, more
export type Budget = (typeof BUDGETS)[number];
export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type Season = (typeof SEASONS)[number];
export const SETTINGS = ["indoor", "outdoor", "mixed"] as const;
export type Setting = (typeof SETTINGS)[number];
export const DURATIONS = ["evening", "halfDay", "day", "days"] as const;
export type Duration = (typeof DURATIONS)[number];

/** Place kinds of the packs (tools/update_places.py), texts under ideas.kind.<id>. */
export const PLACE_KINDS = [
  "museum", "openAirMuseum", "castle", "monastery", "oldTown", "archaeology", "zoo", "aquarium", "garden", "park",
  "lake", "beach", "waterfall", "gorge", "viewpoint", "mountain", "nationalPark", "showCave", "themePark",
  "thermalBath", "spaTown", "pool", "climbing", "winery", "theatre", "cinema", "planetarium", "island", "skiResort",
] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export interface IdeaText {
  title: string;
  text: string;
}

export interface Idea {
  id: string;
  area: IdeaArea;
  /** Preference ids (F-92) the idea is about: a "like" of both raises it, a "no" excludes it. */
  tags: string[];
  budget: Budget;
  seasons: Season[]; // empty = all year
  setting: Setting;
  duration: Duration;
  /** Places of these kinds make the idea concrete; without a pack the text stays general. */
  places?: PlaceKind[];
  /** For outdoor ideas: an indoor idea for bad weather. */
  planB?: string;
  /** Works for two people in different places (distance mode, F-21). */
  remote?: true;
  /** Step-free access is usual (device-only filter, no health data is stored). */
  stepFree?: true;
  /** "retired": discarded in the review (M18f), never shown. */
  status: "draft" | "approved" | "retired";
  de: IdeaText;
  en: IdeaText;
}

export interface IdeasView {
  ideas: string[];
  round: number;
  maxRounds: number;
  /** Ideas the couple hid; no sender is stored, so none is shown. */
  vetoed: string[];
}

/** M17b (F-97): an idea the couple wrote; both see it, only the author edits or deletes it. */
export interface OwnIdeaData {
  area: IdeaArea;
  budget: Budget;
  title: string;
  text: string;
}
export interface OwnIdeaView extends OwnIdeaData {
  id: string; // "own-…"
  byMe: boolean;
}
export const OWN_TITLE_MAX = 80;
export const OWN_TEXT_MAX = 400;
export const OWN_MAX = 100;
export const OWN_PREFIX = "own-";

export function validOwnIdea(v: unknown): v is OwnIdeaData {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  if (Object.keys(o).some((k) => !["area", "budget", "title", "text"].includes(k))) return false;
  return (
    (o["area"] === "trip" || o["area"] === "outing" || o["area"] === "date") &&
    (BUDGETS as readonly unknown[]).includes(o["budget"]) &&
    typeof o["title"] === "string" &&
    o["title"].trim().length > 0 &&
    o["title"].length <= OWN_TITLE_MAX &&
    typeof o["text"] === "string" &&
    o["text"].length <= OWN_TEXT_MAX
  );
}

/**
 * What the couple keeps (F-97): own hearts and the ideas both kept. A one-sided heart of the
 * other person is never part of it (A-02 rule).
 */
export interface CoupleIdeasView {
  liked: string[];
  matched: string[];
  own: OwnIdeaView[];
  vetoed: string[];
}

/** A small, fast hash (FNV-1a with a final mix, so all bits change) for stable per-day randomness. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Share of allowed ideas left out per day, so that a missing idea proves nothing (F-93). */
export const ROTATION_DROP = 0.25;
/** Candidates the server hands out per round; the device picks three of them. */
export const CANDIDATES = 9;
/** Rounds of "Andere Ideen" per day. Limits how much of the allowed set one day reveals. */
export const MAX_ROUNDS = 4;

export function seasonOf(day: string): Season {
  const m = Number(day.slice(5, 7));
  return m >= 3 && m <= 5 ? "spring" : m >= 6 && m <= 8 ? "summer" : m >= 9 && m <= 11 ? "autumn" : "winter";
}

/**
 * Server side: ideas that may be shown on a day, in a random order for this round. Never says
 * why an idea is missing. `nos` is the union of both people's "no" answers; nobody learns whose.
 */
export function candidates(
  ideas: readonly Idea[],
  opts: { area: IdeaArea; day: string; seed: string; round: number; nos: ReadonlySet<string>; vetoed: ReadonlySet<string>; blockDays: number; maxBudget?: Budget | null },
): string[] {
  const season = seasonOf(opts.day);
  const allowed = ideas.filter(
    (i) =>
      i.area === opts.area &&
      !opts.vetoed.has(i.id) &&
      !i.tags.some((t) => opts.nos.has(t)) &&
      (i.seasons.length === 0 || i.seasons.includes(season)) &&
      (i.duration !== "days" || opts.blockDays >= 2) &&
      // M17c: the budget that applies (no reason given; the daily drop hides it among others).
      (opts.maxBudget === undefined || opts.maxBudget === null || i.budget <= opts.maxBudget) &&
      // The daily random drop: same for the whole day, different every day.
      hash(`${opts.seed}:${opts.day}:${i.id}`) / 2 ** 32 >= ROTATION_DROP,
  );
  const order = (i: Idea) => hash(`${opts.seed}:${opts.day}:${opts.round}:${i.id}`);
  return allowed
    .sort((a, b) => order(a) - order(b))
    .slice(0, CANDIDATES)
    .map((i) => i.id);
}

/** The "no" answers of one or two people, merged; what comes out says nothing about whose. */
export function nosOf(...answers: (PrefAnswers | null)[]): Set<string> {
  const out = new Set<string>();
  for (const a of answers) for (const [k, v] of Object.entries(a ?? {})) if (v === "no") out.add(k);
  return out;
}

/**
 * Device side: rank candidates by what both like and the budget; ties keep the server order.
 * `loved`: tags of ideas both found "schön" (M17c), one point each.
 */
export function rank(ideas: readonly Idea[], ids: readonly string[], together: readonly string[], maxBudget: Budget | null, loved: readonly string[] = []): Idea[] {
  const byId = new Map(ideas.map((i) => [i.id, i]));
  const like = new Set(together);
  const love = new Set(loved);
  return ids
    .map((id, n) => ({ idea: byId.get(id), n }))
    .filter((x): x is { idea: Idea; n: number } => Boolean(x.idea) && (maxBudget === null || x.idea!.budget <= maxBudget))
    .map((x) => ({ ...x, score: x.idea.tags.filter((t) => like.has(t)).length * 2 + x.idea.tags.filter((t) => love.has(t)).length + (like.has("free") && x.idea.budget === 0 ? 1 : 0) }))
    .sort((a, b) => b.score - a.score || a.n - b.n)
    .map((x) => x.idea);
}

/** Why an idea is shown: the shared likes it matches (only what both like is known). */
export function reasons(idea: Idea, together: readonly string[]): string[] {
  const like = new Set(together);
  return idea.tags.filter((t) => like.has(t));
}
