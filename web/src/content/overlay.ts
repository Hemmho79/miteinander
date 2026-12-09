// M18f: the decisions of the review tool, laid over the catalogues bundled with the app. The server
// sends them at /api/content/overlay (catalogue texts only, nothing personal, no sign-in); the last
// one is kept on the device, so approved, changed and discarded entries apply offline too.
import { QUESTIONS } from "../solo/questions";
import { QUIZ } from "../quiz/quiz";

type Catalogue = "questions" | "quiz" | "ideas";
type Entry = Record<string, unknown>;
export type Overlay = Record<Catalogue, Record<string, Record<string, unknown>>>;

const KEY = "mt.overlay";
const FIELDS = ["status", "de", "en", "ab"] as const;
export const CONTENT_EVENT = "mt-content";

let current: Overlay | null = null;
/** The shipped state of every entry that was changed, so a withdrawn decision is undone too. */
const originals = new WeakMap<object, Record<string, unknown>>();

function valid(v: unknown): v is Overlay {
  if (typeof v !== "object" || v === null) return false;
  return (["questions", "quiz", "ideas"] as const).every((c) => typeof (v as Record<string, unknown>)[c] === "object" && (v as Record<string, unknown>)[c] !== null);
}

/** Applies the current overlay to a list of entries, in place; returns the list. */
export function applyOverlay<T extends { id: string; status: string }>(catalogue: Catalogue, list: T[]): T[] {
  const o = current?.[catalogue];
  for (const item of list) {
    const e = item as unknown as Entry;
    const orig = originals.get(e);
    if (orig) for (const k of FIELDS) if (k in orig) e[k] = structuredClone(orig[k]);
    const d = o?.[item.id];
    if (!d) continue;
    if (!orig) originals.set(e, structuredClone(Object.fromEntries(FIELDS.filter((k) => k in e).map((k) => [k, e[k]]))));
    for (const k of FIELDS) if (k in d) e[k] = structuredClone(d[k]);
  }
  return list;
}

/** Ideas are loaded on demand; their loader applies the overlay itself. */
function applyAll(): void {
  applyOverlay("questions", QUESTIONS);
  applyOverlay("quiz", QUIZ);
}

/** At start: the last overlay from the device at once, then the current one from the server. */
export function loadOverlay(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    if (valid(saved)) {
      current = saved;
      applyAll();
    }
  } catch {
    // storage unavailable or broken: the bundled catalogue applies
  }
  void fetch("/api/content/overlay")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((o: unknown) => {
      if (!valid(o)) return;
      current = o;
      applyAll();
      try {
        localStorage.setItem(KEY, JSON.stringify(o));
      } catch {
        // storage full or blocked: applies for this visit only
      }
      window.dispatchEvent(new Event(CONTENT_EVENT));
    })
    .catch(() => undefined);
}
