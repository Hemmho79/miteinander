// Couple configuration (F-81 to F-86): shared definitions and validation for server and app.
// Own data is set by each person alone (F-82); shared data counts only after both agreed.
import { PACKS, SEASONS, type Pack, type Season } from "./logic.js";
import { DISTANCE_RANGES, validDate, validTime, validTimeZone } from "./distance.js";

export const TOPICS = ["everyday", "memories", "appreciation", "future", "fun", "values", "communication"] as const;
export type Topic = (typeof TOPICS)[number];

/** Optional steps that need their own consent (N-01). Step 1 (name) needs none. */
export const CONSENT_STEPS = ["pronouns", "relationship", "dynamic", "rituals"] as const;
export type ConsentStep = (typeof CONSENT_STEPS)[number];

export const SALUTATIONS = ["none", "neutral", "feminine", "masculine"] as const;
export const PRONOUNS = ["none", "she", "he", "they", "nameOnly", "custom"] as const;
export const ORIENTATIONS = ["none", "hetero", "gay", "lesbian", "bi", "pan", "ace", "queer", "other"] as const;
export const RELATIONSHIP_FORMS = ["heteroCouple", "samesexCouple", "queerCouple", "open", "poly", "other"] as const;
export const DYNAMICS = ["equal", "alternating", "oneLeads", "other"] as const;
export const LOCK_PLACES = ["cologne", "riverside", "harbor", "forest", "mountain"] as const;
export const LOCK_HANDS = ["neutral", "female", "male", "mixed"] as const;

export interface OwnProfile {
  /** Step 1: "how my partner may call me". */
  nickname?: string;
  /** Step 1: the pet name I give my partner; visible to both. */
  petName?: string;
  /** Hides the pet name my partner gave me, on my side only. */
  hidePetName?: boolean;
  /** Step 2 */
  salutation?: (typeof SALUTATIONS)[number];
  pronouns?: (typeof PRONOUNS)[number];
  pronounsCustom?: string;
  /** Step 3, own part (F-82: own orientation needs no agreement). */
  orientation?: (typeof ORIENTATIONS)[number];
  orientationText?: string;
  /** Step 5: topics I don't want to be asked. Applies to both; nobody sees who set it. */
  excludedTopics?: Topic[];
  /** Distance mode (F-21, M13): my own time zone and when I am usually reachable. The other
   *  person sees them, to find shared time windows. Never a location. */
  timeZone?: string;
  reachableFrom?: string;
  reachableTo?: string;
  /** Own birthday (F-104, M27), "MM-DD" or with the year "YYYY-MM-DD"; the other person sees it. */
  birthday?: string;
}

/** What the other person sees of my profile. */
export type PublicProfile = Omit<OwnProfile, "hidePetName" | "excludedTopics">;

export interface SharedValues {
  relationship: { form?: (typeof RELATIONSHIP_FORMS)[number]; text?: string };
  dynamic: { kind?: (typeof DYNAMICS)[number]; text?: string };
  rituals: { time?: string; since?: string };
  lock: { place: (typeof LOCK_PLACES)[number]; hands: (typeof LOCK_HANDS)[number] };
  /** Topic packs (F-20, M12). A pack can say something about the relationship (e.g. queer), so it
   *  needs the "relationship" consent of both, like the relationship form. Plus only. */
  packs: { list: Pack[] };
  /** Seasonal packs (F-94, M18d): Advent, Valentine's week. Free; says nothing about the relationship. */
  seasons: { list: Season[] };
  /** Distance mode (F-21, M13): the next meeting, in the proposer's time zone. */
  meeting: { date: string; time?: string; tz: string };
  /** Distance mode: only a rough range, only if both want it. No location (F-21). */
  distance: { range: (typeof DISTANCE_RANGES)[number] };
  /** Weekly check-in (F-102, M25): the weekday it opens, 0 Sunday to 6 Saturday. Sunday without agreement. */
  checkin: { day: number };
}
export type SharedField = keyof SharedValues;
export const SHARED_FIELDS: SharedField[] = ["relationship", "dynamic", "rituals", "lock", "packs", "seasons", "meeting", "distance", "checkin"];

export interface Proposal {
  value: SharedValues[SharedField];
  byMe: boolean;
  ackedByMe: boolean;
  ackedByPartner: boolean;
}

export interface ConfigVersion {
  version: number;
  createdAt: number;
  names: string[];
  shared: Partial<SharedValues>;
}

export interface ConfigView {
  me: { name: string; profile: OwnProfile; consents: Record<ConsentStep, boolean>; done: boolean };
  partner: { name: string; profile: PublicProfile; done: boolean } | null;
  shared: Partial<SharedValues>;
  proposals: Partial<Record<SharedField, Proposal>>;
  versions: ConfigVersion[];
}

/** Which consent a field needs; null: none. */
export const OWN_FIELD_STEP: Record<keyof OwnProfile, ConsentStep | null> = {
  nickname: null,
  petName: null,
  hidePetName: null,
  salutation: "pronouns",
  pronouns: "pronouns",
  pronounsCustom: "pronouns",
  orientation: "relationship",
  orientationText: "relationship",
  excludedTopics: "rituals",
  timeZone: null,
  reachableFrom: null,
  reachableTo: null,
  birthday: null,
};
export const SHARED_FIELD_STEP: Record<SharedField, ConsentStep | null> = {
  relationship: "relationship",
  dynamic: "dynamic",
  rituals: "rituals",
  lock: null,
  packs: "relationship",
  seasons: null,
  meeting: null,
  distance: null,
  checkin: null,
};

export const SHORT_MAX = 40;
export const TEXT_MAX = 300;

function short(v: unknown, max = SHORT_MAX): string | undefined | null {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string") throw new Error("invalid");
  const s = v.normalize("NFC").replace(/\s+/g, " ").trim();
  if (s.length > max) throw new Error("invalid");
  return s || null;
}
function oneOf<T extends string>(list: readonly T[], v: unknown): T | undefined | null {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string" || !(list as readonly string[]).includes(v)) throw new Error("invalid");
  return v as T;
}

/**
 * Validates a profile patch. Returned keys: value to set, or null to delete.
 * Unknown keys or bad values make the whole patch invalid.
 */
export function validateProfilePatch(patch: unknown): Partial<Record<keyof OwnProfile, unknown>> | null {
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) return null;
  const p = patch as Record<string, unknown>;
  const out: Partial<Record<keyof OwnProfile, unknown>> = {};
  try {
    for (const key of Object.keys(p)) {
      if (!(key in OWN_FIELD_STEP)) return null;
      const v = p[key];
      switch (key as keyof OwnProfile) {
        case "nickname":
        case "petName":
        case "pronounsCustom":
          out[key as keyof OwnProfile] = short(v);
          break;
        case "orientationText":
          out.orientationText = short(v, TEXT_MAX);
          break;
        case "hidePetName":
          if (v !== true && v !== false && v !== null) return null;
          out.hidePetName = v === true ? true : null;
          break;
        case "salutation":
          out.salutation = oneOf(SALUTATIONS, v);
          break;
        case "pronouns":
          out.pronouns = oneOf(PRONOUNS, v);
          break;
        case "orientation":
          out.orientation = oneOf(ORIENTATIONS, v);
          break;
        case "timeZone":
          if (v === null || v === "") out.timeZone = null;
          else if (validTimeZone(v)) out.timeZone = v;
          else return null;
          break;
        case "reachableFrom":
        case "reachableTo":
          if (v === null || v === "") out[key as "reachableFrom"] = null;
          else if (validTime(v)) out[key as "reachableFrom"] = v;
          else return null;
          break;
        case "birthday":
          if (v === null || v === "") out.birthday = null;
          else if (validDayOfYear(v)) out.birthday = v as string;
          else return null;
          break;
        case "excludedTopics": {
          if (v === null) {
            out.excludedTopics = null;
            break;
          }
          if (!Array.isArray(v) || v.some((t) => !(TOPICS as readonly unknown[]).includes(t))) return null;
          const uniq = [...new Set(v as Topic[])];
          out.excludedTopics = uniq.length ? uniq : null;
          break;
        }
      }
    }
  } catch {
    return null;
  }
  return out;
}

/** "MM-DD" (any year, 29 February allowed) or a real "YYYY-MM-DD" not in the future-far. */
export function validDayOfYear(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = /^(?:(\d{4})-)?(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const year = m[1] ? Number(m[1]) : 2024; // a leap year, so 29 February counts without a year
  if (m[1] && (year < 1900 || year > 2100)) return false;
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function applyProfilePatch(profile: OwnProfile, patch: Partial<Record<keyof OwnProfile, unknown>>): OwnProfile {
  const next: Record<string, unknown> = { ...profile };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (v === null) delete next[k];
    else next[k] = v;
  }
  return next as OwnProfile;
}

export function publicProfile(p: OwnProfile): PublicProfile {
  const { hidePetName: _h, excludedTopics: _e, ...rest } = p;
  return rest;
}

/** Removes everything a revoked consent covered. */
export function stripStep(p: OwnProfile, step: ConsentStep): OwnProfile {
  const next: Record<string, unknown> = { ...p };
  for (const [k, s] of Object.entries(OWN_FIELD_STEP)) if (s === step) delete next[k];
  return next as OwnProfile;
}

/** Validates a shared value; null if invalid. Empty values are invalid (removal is its own action). */
export function validateShared(field: unknown, value: unknown): { field: SharedField; value: SharedValues[SharedField] } | null {
  if (typeof field !== "string" || !(SHARED_FIELDS as string[]).includes(field)) return null;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v);
  try {
    switch (field as SharedField) {
      case "relationship": {
        if (keys.some((k) => k !== "form" && k !== "text")) return null;
        const form = oneOf(RELATIONSHIP_FORMS, v["form"]) ?? undefined;
        const text = short(v["text"], TEXT_MAX) ?? undefined;
        if (!form && !text) return null;
        return { field: "relationship", value: { ...(form ? { form } : {}), ...(text ? { text } : {}) } };
      }
      case "dynamic": {
        if (keys.some((k) => k !== "kind" && k !== "text")) return null;
        const kind = oneOf(DYNAMICS, v["kind"]) ?? undefined;
        const text = short(v["text"], TEXT_MAX) ?? undefined;
        if (!kind && !text) return null;
        return { field: "dynamic", value: { ...(kind ? { kind } : {}), ...(text ? { text } : {}) } };
      }
      case "rituals": {
        if (keys.some((k) => k !== "time" && k !== "since")) return null;
        const time = v["time"] === undefined || v["time"] === "" ? undefined : v["time"];
        const since = v["since"] === undefined || v["since"] === "" ? undefined : v["since"];
        if (time !== undefined && (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) return null;
        if (since !== undefined && (typeof since !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(since) || Number.isNaN(Date.parse(since)))) return null;
        if (!time && !since) return null;
        return { field: "rituals", value: { ...(time ? { time } : {}), ...(since ? { since } : {}) } };
      }
      case "packs": {
        if (keys.some((k) => k !== "list") || !Array.isArray(v["list"])) return null;
        const list = v["list"] as unknown[];
        if (list.length === 0 || list.length > PACKS.length || new Set(list).size !== list.length) return null;
        if (!list.every((x) => typeof x === "string" && (PACKS as readonly string[]).includes(x))) return null;
        return { field: "packs", value: { list: [...(list as Pack[])].sort() } };
      }
      case "checkin": {
        if (keys.some((k) => k !== "day") || !Number.isInteger(v["day"]) || (v["day"] as number) < 0 || (v["day"] as number) > 6) return null;
        return { field: "checkin", value: { day: v["day"] as number } };
      }
      case "seasons": {
        if (keys.some((k) => k !== "list") || !Array.isArray(v["list"])) return null;
        const list = v["list"] as unknown[];
        if (list.length === 0 || list.length > SEASONS.length || new Set(list).size !== list.length) return null;
        if (!list.every((x) => typeof x === "string" && (SEASONS as readonly string[]).includes(x))) return null;
        return { field: "seasons", value: { list: [...(list as Season[])].sort() } };
      }
      case "meeting": {
        if (keys.some((k) => k !== "date" && k !== "time" && k !== "tz")) return null;
        const time = v["time"] === undefined || v["time"] === "" ? undefined : v["time"];
        if (!validDate(v["date"]) || !validTimeZone(v["tz"]) || (time !== undefined && !validTime(time))) return null;
        return { field: "meeting", value: { date: v["date"], ...(time ? { time: time as string } : {}), tz: v["tz"] } };
      }
      case "distance": {
        if (keys.some((k) => k !== "range")) return null;
        const range = oneOf(DISTANCE_RANGES, v["range"]);
        if (!range) return null;
        return { field: "distance", value: { range } };
      }
      case "lock": {
        if (keys.some((k) => k !== "place" && k !== "hands")) return null;
        const place = oneOf(LOCK_PLACES, v["place"]);
        const hands = oneOf(LOCK_HANDS, v["hands"]);
        if (!place || !hands) return null;
        return { field: "lock", value: { place, hands } };
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** How the app names the partner on my device: my pet name for them, else their nickname, else their name. */
export function partnerLabel(partnerName: string, partner: PublicProfile | null, mine: OwnProfile): string {
  return mine.petName || partner?.nickname || partnerName;
}

/** How the app addresses me: the pet name my partner gave me (unless I hid it), else my nickname, else my name. */
export function selfLabel(myName: string, mine: OwnProfile, partner: PublicProfile | null): string {
  if (partner?.petName && !mine.hidePetName) return partner.petName;
  return mine.nickname || myName;
}

/** Name on the lock: nickname if given, else the name (F-83). */
export function lockName(name: string, p: PublicProfile | null): string {
  return p?.nickname || name;
}

/** Question pool without excluded topics. If nothing is left, the full pool (documented edge case). */
export function withoutTopics<Q extends { tags: string[] }>(pool: Q[], excluded: readonly string[]): Q[] {
  if (excluded.length === 0) return pool;
  const left = pool.filter((q) => !q.tags.some((t) => excluded.includes(t)));
  return left.length ? left : pool;
}

/**
 * Topic packs the app suggests from what both already agreed (F-20): queer questions for a
 * same-sex or queer couple, long-term questions from ten years together, "fresh" questions in the
 * first year (M14). Only a suggestion: both still choose. Distance and patchwork cannot be read from
 * the profile and are never suggested.
 */
export function suggestPacks(shared: Partial<SharedValues>, today: string): Pack[] {
  const out: Pack[] = [];
  const form = shared.relationship?.form;
  if (form === "samesexCouple" || form === "queerCouple") out.push("queer");
  const since = shared.rituals?.since;
  const years = since ? Number(today.slice(0, 4)) - Number(since.slice(0, 4)) - (today.slice(5) < since.slice(5) ? 1 : 0) : null;
  if (years !== null && years >= 10) out.push("longterm");
  if (years !== null && years < 1 && since! <= today) out.push("fresh");
  return out;
}
