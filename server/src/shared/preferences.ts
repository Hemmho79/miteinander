// Preferences (F-92, M16): what each person likes for vacations, day trips and date nights.
// Each person sets only their own (F-82). The other person sees only what both like; a "no"
// stays secret. No health, religion or sex life (Art. 9 GDPR): such items do not exist here.
// Used by server and app; the texts are in the translation files under prefs.item.<id>.

export const PREF_AREAS = ["trip", "outing", "date", "frame"] as const;
export type PrefArea = (typeof PREF_AREAS)[number];

export const PREF_ANSWERS = ["like", "neutral", "no"] as const;
export type PrefAnswer = (typeof PREF_ANSWERS)[number];

export interface PrefItem {
  id: string;
  area: PrefArea;
  /** Asked first: the few questions that make ideas useful at all. */
  core?: true;
}

export const PREF_ITEMS: readonly PrefItem[] = [
  // Vacation
  { id: "nature", area: "trip", core: true },
  { id: "city", area: "trip", core: true },
  { id: "culture", area: "trip", core: true },
  { id: "wellness", area: "trip", core: true },
  { id: "beach", area: "trip" },
  { id: "mountains", area: "trip" },
  { id: "adventure", area: "trip" },
  { id: "roadtrip", area: "trip" },
  { id: "camping", area: "trip" },
  { id: "warm", area: "trip" },
  { id: "byTrain", area: "trip" },
  { id: "byCar", area: "trip" },
  { id: "byPlane", area: "trip" },
  { id: "holidayHome", area: "trip" },
  { id: "slowPace", area: "trip" },
  // Day trips
  { id: "active", area: "outing", core: true },
  { id: "hiking", area: "outing" },
  { id: "cycling", area: "outing" },
  { id: "water", area: "outing" },
  { id: "museum", area: "outing" },
  { id: "markets", area: "outing" },
  { id: "themePark", area: "outing" },
  { id: "animals", area: "outing" },
  { id: "concert", area: "outing" },
  { id: "longRide", area: "outing" },
  // Date nights
  { id: "atHome", area: "date", core: true },
  { id: "eatingOut", area: "date", core: true },
  { id: "cookTogether", area: "date" },
  { id: "cozy", area: "date" },
  { id: "creative", area: "date" },
  { id: "games", area: "date" },
  { id: "dancing", area: "date" },
  { id: "cinema", area: "date" },
  { id: "lateNight", area: "date" },
  { id: "vegetarian", area: "date" },
  { id: "noAlcohol", area: "date" },
  // Frame
  { id: "free", area: "frame", core: true },
  { id: "treat", area: "frame" },
  { id: "outdoors", area: "frame" },
  { id: "spontaneous", area: "frame" },
  { id: "withPet", area: "frame" },
];

export const PREF_IDS: ReadonlySet<string> = new Set(PREF_ITEMS.map((i) => i.id));
export const CORE_IDS: readonly string[] = PREF_ITEMS.filter((i) => i.core).map((i) => i.id);

export type PrefAnswers = Record<string, PrefAnswer>;

export function validAnswers(v: unknown): v is Record<string, PrefAnswer | null> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > PREF_ITEMS.length) return false;
  return entries.every(([k, a]) => PREF_IDS.has(k) && (a === null || (PREF_ANSWERS as readonly unknown[]).includes(a)));
}

/** What both like: the only thing the other person learns (F-92). */
export function bothLike(a: PrefAnswers, b: PrefAnswers): string[] {
  return PREF_ITEMS.map((i) => i.id).filter((id) => a[id] === "like" && b[id] === "like");
}

/** How each person likes to travel (F-92, M17a): own choice, several allowed. */
export const TRAVEL_MODES = ["transit", "car", "bike", "walk"] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];
/** Longest trip for a day out, in minutes; null = no limit. */
export const MAX_TIMES = [30, 60, 120] as const;
export type MaxTime = (typeof MAX_TIMES)[number] | null;

export interface Travel {
  modes: TravelMode[];
  maxTime: MaxTime;
}

export function validTravel(v: unknown): v is Travel {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const t = v as Record<string, unknown>;
  if (Object.keys(t).some((k) => k !== "modes" && k !== "maxTime")) return false;
  const modes = t["modes"];
  if (!Array.isArray(modes) || modes.length > TRAVEL_MODES.length || new Set(modes).size !== modes.length) return false;
  if (!modes.every((m) => (TRAVEL_MODES as readonly unknown[]).includes(m))) return false;
  return t["maxTime"] === null || (MAX_TIMES as readonly unknown[]).includes(t["maxTime"]);
}

/**
 * What applies to both: the modes both chose and the shorter limit. Only when both set travel:
 * otherwise the other person would see the own choice through this.
 */
export function travelTogether(a: Travel | null, b: Travel | null): Travel | null {
  if (!a || !b) return null;
  const maxTime = a.maxTime === null ? b.maxTime : b.maxTime === null ? a.maxTime : (Math.min(a.maxTime, b.maxTime) as MaxTime);
  return { modes: TRAVEL_MODES.filter((m) => a.modes.includes(m) && b.modes.includes(m)), maxTime };
}

export interface PreferencesView {
  /** Own consent (N-01); without it nothing is stored. */
  consent: boolean;
  /** Own answers only. */
  mine: PrefAnswers;
  /** Has the other person agreed to preferences at all (no answers, no count). */
  partnerIn: boolean;
  /** Items both like, in catalogue order. Empty unless both agreed. */
  together: string[];
  /** Own travel modes and longest trip, null when not set. */
  travel: Travel | null;
  /** Modes both chose and the shorter limit; null unless both set travel. */
  travelTogether: Travel | null;
}
