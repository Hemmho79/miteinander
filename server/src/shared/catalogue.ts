// Editorial check of the question catalogue (M12, F-13, F-61, F-85). Pure, so the unit tests, the
// command line (`npm run check:content`) and CI use the same rules. Errors block a commit in CI;
// warnings are for the editorial review. The professional review of the content is a separate,
// human step (Lastenheft 11, item 6): this only checks form, not whether a question is good.
import { TOPICS } from "./config.js";
import { PACKS, QUESTION_STATUS, SEASONS, SEASON_DAYS, type Pack, type Question, type Season } from "./logic.js";

/** Planned size per pool (Entscheidung M12-B): 400 base questions, 150 per pack. */
export const TARGETS: Record<"base" | Pack | Season, number> = {
  base: 1132,
  distance: 300,
  queer: 300,
  patchwork: 300,
  longterm: 300,
  fresh: 300,
  ...SEASON_DAYS,
};

/** Id prefix per pool, so an id tells where a question belongs: q0001, dist0001, … */
export const ID_PREFIX: Record<"base" | Pack | Season, string> = {
  base: "q",
  distance: "dist",
  queer: "queer",
  patchwork: "patch",
  longterm: "long",
  fresh: "fresh",
  advent: "adv",
  valentine: "val",
};

export const LIMITS = { text: [12, 160], impulse: [8, 200], option: [1, 60], label: [1, 40], options: [2, 5] } as const;

/**
 * Forms that are not gender-neutral (F-85): the app speaks of "die andere Person", "ihr" and
 * "euch", never of a partner of a given gender. Word-bounded, case-sensitive for German nouns.
 */
export const FORBIDDEN_DE =
  /\b(Partner|Partnerin|Partnerinnen|Partners|Ehepartner|Ehepartnerin|Freund|Freundin|Freunde|Freunden|Freundinnen|Ehemann|Ehefrau|Mann|Frau|Gatte|Gattin|Lebensgefährte|Lebensgefährtin|Boyfriend|Girlfriend|Mama|Papa|Mutter|Vater|Stiefmutter|Stiefvater)\b/;
export const FORBIDDEN_EN = /\b(boyfriend|girlfriend|husband|wife|he|she|his|hers|him|mum|mom|dad|mother|father|stepmother|stepfather|man|woman)\b/i;

export interface CatalogueReport {
  errors: string[];
  warnings: string[];
  counts: Record<string, Record<string, number>>;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function checkCatalogue(questions: Question[]): CatalogueReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const counts: CatalogueReport["counts"] = { pool: {}, status: {}, type: {}, tag: {} };
  const bump = (k: keyof CatalogueReport["counts"], v: string) => (counts[k]![v] = (counts[k]![v] ?? 0) + 1);
  const ids = new Set<string>();
  const seasonDays = new Set<string>();
  const texts = new Map<string, string>();

  for (const q of questions as (Question & Record<string, unknown>)[]) {
    const id = typeof q.id === "string" ? q.id : "?";
    const err = (m: string) => errors.push(`${id}: ${m}`);
    const warn = (m: string) => warnings.push(`${id}: ${m}`);

    if (ids.has(id)) err("duplicate id");
    ids.add(id);
    const pool = q.season ?? q.pack ?? "base";
    if (q.season !== undefined) {
      if (!(SEASONS as readonly string[]).includes(q.season)) err(`unknown season "${String(q.season)}"`);
      else if (q.pack !== undefined) err("a seasonal question has no pack");
      else if (!Number.isInteger(q.day) || q.day! < 1 || q.day! > SEASON_DAYS[q.season]) err(`day must be 1 to ${SEASON_DAYS[q.season]}`);
      else if (seasonDays.has(`${q.season}|${q.day}`)) err(`second question for ${q.season} day ${q.day}`);
      else seasonDays.add(`${q.season}|${q.day}`);
    } else if (q.day !== undefined) err("day only for seasonal questions");
    const knownPool = q.season !== undefined ? (SEASONS as readonly string[]).includes(q.season) : q.pack === undefined || (PACKS as readonly string[]).includes(q.pack);
    // An unknown season is reported above; the id is checked only for a known pool.
    if (!knownPool) {
      if (q.season === undefined) err(`unknown pack "${String(q.pack)}"`);
    } else if (!new RegExp(`^${ID_PREFIX[pool]}\\d{4}$`).test(id)) err(`id must be ${ID_PREFIX[pool]} and four digits`);
    if (!["text", "choice", "scale"].includes(q.type)) err(`unknown type "${String(q.type)}"`);
    if (!(QUESTION_STATUS as readonly string[]).includes(q.status)) err(`unknown status "${String(q.status)}"`);
    if (!Array.isArray(q.tags) || q.tags.length === 0) err("needs at least one tag");
    else {
      for (const t of q.tags) if (!(TOPICS as readonly string[]).includes(t)) err(`unknown tag "${t}"`);
      if (new Set(q.tags).size !== q.tags.length) err("repeated tag");
    }
    const allowed = new Set(["id", "type", "tags", "status", "pack", "season", "day", "scale", "de", "en", "ab"]);
    for (const k of Object.keys(q)) if (!allowed.has(k)) err(`unknown field "${k}"`);

    for (const lang of ["de", "en"] as const) {
      const l = q[lang];
      if (!l || typeof l.text !== "string" || typeof l.impulse !== "string") {
        err(`${lang}: text and impulse are required`);
        continue;
      }
      const len = (what: string, s: string | undefined, [min, max]: readonly [number, number]) => {
        const n = (s ?? "").trim().length;
        if (n < min || n > max) err(`${lang}: ${what} has ${n} characters, allowed ${min} to ${max}`);
      };
      len("text", l.text, LIMITS.text);
      len("impulse", l.impulse, LIMITS.impulse);
      if (q.type === "choice") {
        const o = l.options ?? [];
        if (o.length < LIMITS.options[0] || o.length > LIMITS.options[1]) err(`${lang}: ${o.length} options, allowed 2 to 5`);
        for (const x of o) len("option", x, LIMITS.option);
        if (new Set(o.map(norm)).size !== o.length) err(`${lang}: repeated option`);
        if (lang === "en" && o.length !== (q.de?.options?.length ?? 0)) err("de and en need the same number of options");
      } else if (l.options) err(`${lang}: options only for choice questions`);
      if (q.type === "scale") {
        len("minLabel", l.minLabel, LIMITS.label);
        len("maxLabel", l.maxLabel, LIMITS.label);
      }
      const all = [l.text, l.impulse, ...(l.options ?? []), l.minLabel ?? "", l.maxLabel ?? "", q.ab?.[lang]?.text ?? ""].join(" ");
      const bad = (lang === "de" ? FORBIDDEN_DE : FORBIDDEN_EN).exec(all);
      if (bad) err(`${lang}: not gender-neutral ("${bad[1]}"), use "die andere Person", "ihr", "euch"`);
      if (/\s{2,}|^\s|\s$/.test(l.text)) err(`${lang}: stray spaces in the text`);
      if (!/[?.!]$/.test(l.text.trim())) warn(`${lang}: text ends without ? . or !`);
      const key = `${lang}|${norm(l.text)}`;
      const dup = texts.get(key);
      if (dup) err(`${lang}: same text as ${dup}`);
      else texts.set(key, id);
    }
    if (q.type === "scale") {
      if (!q.scale || q.scale.min !== 1 || q.scale.max !== 5) err("scale must be 1 to 5");
    } else if (q.scale) err("scale only for scale questions");
    if (q.ab) {
      for (const lang of ["de", "en"] as const) {
        const t = q.ab[lang]?.text;
        if (typeof t !== "string" || t.trim().length < LIMITS.text[0] || t.trim().length > LIMITS.text[1]) err(`ab.${lang}: text required, 12 to 160 characters`);
        else if (norm(t) === norm(q[lang]?.text ?? "")) err(`ab.${lang}: same as the first wording`);
      }
    }
    bump("pool", pool);
    bump("status", String(q.status));
    bump("type", String(q.type));
    for (const t of Array.isArray(q.tags) ? q.tags : []) bump("tag", t);
  }
  return { errors, warnings, counts };
}

/** Tor 2a (M14): at least 90 days of reviewed base questions before production serves anything. */
export const MIN_APPROVED_BASE = 90;

/** How many reviewed base questions are still missing for production; 0 when there are enough. */
export function approvedShortfall(questions: Question[], min = MIN_APPROVED_BASE): number {
  return Math.max(0, min - questions.filter((q) => !q.pack && q.status === "approved").length);
}
