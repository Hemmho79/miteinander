// M18f (A-12, F-61): the review tool for the operator. Questions, quiz questions and ideas are
// approved, changed or discarded one after the other on the own server. Decisions are kept in
// DATA_DIR and apply at once: the server lays them over the shipped catalogues (the same objects
// all services use), and devices fetch them from /api/content/overlay. They survive updates. The
// export is optional, to bring them into the repository with `npm run content:import`.
// Nothing here is for couples.
// Sign-in: `npm run review -- link` on the server prints a link with a one-time code (15 minutes);
// it opens a session on that device (cookie, 30 days). Only hashes of code and session are stored.
// Privacy: texts, edits and notes are never logged (CLAUDE.md rule 3).
import type { Database as DB } from "better-sqlite3";
import { keyedHash, newToken } from "./crypto.js";

export const CATALOGUES = ["questions", "quiz", "ideas"] as const;
export type Catalogue = (typeof CATALOGUES)[number];
export const DECISIONS = ["approved", "edited", "retired"] as const;
export type Decision = (typeof DECISIONS)[number];

export const LINK_MINUTES = 15;
export const SESSION_DAYS = 30;
export const REVIEW_COOKIE = "mt_review";
const MAX_TEXT = 1000;
const MAX_NOTE = 1000;

/** An entry of a catalogue as it is in the JSON file: id, status, texts in de and en. */
export type Entry = { id: string; status: string } & Record<string, unknown>;

export interface DecisionRow {
  decision: Decision;
  /** Only for "edited": the changed texts, same shape as the entry's de, en (and ab). */
  edit: Record<string, unknown> | null;
  note: string | null;
  decidedAt: number;
}

export interface ReviewItem {
  catalogue: Catalogue;
  id: string;
  group: string;
  entry: Entry;
  decision: DecisionRow | null;
  /** The catalogue already says what was decided (after content:import and a release). */
  done: boolean;
}

/** The text parts of an entry that may be changed. */
const TEXT_KEYS = ["de", "en", "ab"] as const;

/** Which group an entry belongs to, for the filter: base, pack, season, quiz kind, idea area. */
export function groupOf(catalogue: Catalogue, e: Entry): string {
  if (catalogue === "questions") return e["season"] ? `season:${String(e["season"])}` : e["pack"] ? `pack:${String(e["pack"])}` : "base";
  if (catalogue === "quiz") return `kind:${String(e["kind"] ?? "pick")}`;
  return `area:${String(e["area"] ?? "")}`;
}

/**
 * An edit must have the shape of the entry's texts: the same keys (some may be left out), strings
 * for strings, lists of strings of the same length. Nothing else can be changed (id, type, answer,
 * tags stay), so an edit can never break the catalogue's structure.
 */
export function validEdit(entry: Entry, edit: unknown): edit is Record<string, unknown> {
  if (typeof edit !== "object" || edit === null || Array.isArray(edit)) return false;
  const keys = Object.keys(edit);
  if (keys.length === 0) return false;
  return keys.every((k) => (TEXT_KEYS as readonly string[]).includes(k) && k in entry && sameShape(entry[k], (edit as Record<string, unknown>)[k]));
}

function sameShape(orig: unknown, v: unknown): boolean {
  if (typeof orig === "string") return typeof v === "string" && v.trim().length > 0 && v.length <= MAX_TEXT;
  if (Array.isArray(orig)) return Array.isArray(v) && v.length === orig.length && v.every((x, i) => sameShape(orig[i], x));
  if (typeof orig === "object" && orig !== null) {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
    const o = orig as Record<string, unknown>;
    const keys = Object.keys(v);
    return keys.length > 0 && keys.every((k) => k in o && sameShape(o[k], (v as Record<string, unknown>)[k]));
  }
  return false;
}

/** The entry with an edit applied (deep merge of the text parts). */
export function applyEdit(entry: Entry, edit: Record<string, unknown>): Entry {
  const merge = (a: unknown, b: unknown): unknown => {
    if (typeof b === "object" && b !== null && !Array.isArray(b) && typeof a === "object" && a !== null) {
      const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
      for (const [k, v] of Object.entries(b)) out[k] = merge(out[k], v);
      return out;
    }
    return b;
  };
  return merge(entry, edit) as Entry;
}

/** The status a decision gives an entry in the catalogue. */
export const statusOf = (d: Decision): string => (d === "retired" ? "retired" : "approved");

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What a device needs to show an entry as decided: its status and, if changed, its texts. */
export type OverlayEntry = { status: string } & Partial<Record<(typeof TEXT_KEYS)[number], unknown>>;
export type Overlay = Record<Catalogue, Record<string, OverlayEntry>>;

export class ReviewService {
  /** The catalogues as shipped, for the review page, the edits and the export. */
  private entries: Map<Catalogue, Map<string, Entry>>;
  /** The live entries the services use; decisions are written into them. */
  private live: Map<Catalogue, Map<string, Entry>>;

  constructor(
    private db: DB,
    private hashKey: Buffer,
    catalogues: Record<Catalogue, readonly Entry[]>,
    private now: () => number = Date.now,
  ) {
    this.entries = new Map(CATALOGUES.map((c) => [c, new Map(catalogues[c].map((e) => [e.id, structuredClone(e)]))]));
    this.live = new Map(CATALOGUES.map((c) => [c, new Map(catalogues[c].map((e) => [e.id, e as Entry]))]));
    for (const c of CATALOGUES) for (const id of this.live.get(c)!.keys()) this.applyLive(c, id);
  }

  /** The entry as it applies now: shipped, plus the decision if there is one. */
  private effective(catalogue: Catalogue, id: string): Entry | null {
    const entry = this.entries.get(catalogue)!.get(id);
    if (!entry) return null;
    const d = this.row(catalogue, id);
    if (!d) return entry;
    return { ...(d.edit ? applyEdit(entry, d.edit) : entry), status: statusOf(d.decision) };
  }

  /** Writes the effective entry into the live object, so every service sees it at once. */
  private applyLive(catalogue: Catalogue, id: string): void {
    const target = this.live.get(catalogue)!.get(id);
    const eff = this.effective(catalogue, id);
    if (!target || !eff) return;
    target.status = eff.status;
    for (const k of TEXT_KEYS) if (k in eff) target[k] = structuredClone(eff[k]);
  }

  /** The decisions for devices: status and texts of every decided entry. Catalogue texts only. */
  overlay(): Overlay {
    const out = { questions: {}, quiz: {}, ideas: {} } as Overlay;
    const rows = this.db.prepare("SELECT catalogue, item_id FROM review_decision").all() as { catalogue: Catalogue; item_id: string }[];
    for (const r of rows) {
      const eff = this.effective(r.catalogue, r.item_id);
      if (!eff) continue;
      const o: OverlayEntry = { status: eff.status };
      for (const k of TEXT_KEYS) if (k in eff) o[k] = eff[k];
      out[r.catalogue][r.item_id] = o;
    }
    return out;
  }

  // ---- Sign-in ----

  /** A one-time code for a sign-in link; only its hash is stored. */
  createLink(): string {
    const code = newToken();
    const t = this.now();
    this.db.prepare("DELETE FROM review_login WHERE expires_at < ?").run(t);
    this.db.prepare("INSERT INTO review_login (code_hash, expires_at) VALUES (?, ?)").run(keyedHash(this.hashKey, "review-link", code), t + LINK_MINUTES * 60_000);
    return code;
  }

  /** Redeems a code once and opens a session; null if it is unknown, used or expired. */
  signIn(code: unknown): string | null {
    if (typeof code !== "string" || code.length < 16 || code.length > 128) return null;
    const t = this.now();
    const h = keyedHash(this.hashKey, "review-link", code);
    const used = this.db.prepare("DELETE FROM review_login WHERE code_hash = ? AND expires_at >= ?").run(h, t);
    if (used.changes !== 1) return null;
    const token = newToken();
    this.db.prepare("DELETE FROM review_session WHERE expires_at < ?").run(t);
    this.db.prepare("INSERT INTO review_session (token_hash, created_at, expires_at) VALUES (?, ?, ?)").run(keyedHash(this.hashKey, "review-session", token), t, t + SESSION_DAYS * 86_400_000);
    return token;
  }

  valid(token: string | undefined): boolean {
    if (!token || token.length > 128) return false;
    const row = this.db.prepare("SELECT expires_at FROM review_session WHERE token_hash = ?").get(keyedHash(this.hashKey, "review-session", token)) as { expires_at: number } | undefined;
    return Boolean(row && row.expires_at >= this.now());
  }

  signOut(token: string | undefined): void {
    if (token) this.db.prepare("DELETE FROM review_session WHERE token_hash = ?").run(keyedHash(this.hashKey, "review-session", token));
  }

  /** Ends every session and unused link (`npm run review -- logout`). */
  signOutAll(): number {
    this.db.prepare("DELETE FROM review_login").run();
    return this.db.prepare("DELETE FROM review_session").run().changes;
  }

  // ---- Decisions ----

  private row(catalogue: Catalogue, id: string): DecisionRow | null {
    const r = this.db.prepare("SELECT decision, edit, note, decided_at FROM review_decision WHERE catalogue = ? AND item_id = ?").get(catalogue, id) as
      | { decision: Decision; edit: string | null; note: string | null; decided_at: number }
      | undefined;
    return r ? { decision: r.decision, edit: r.edit ? (JSON.parse(r.edit) as Record<string, unknown>) : null, note: r.note, decidedAt: r.decided_at } : null;
  }

  /** True when the catalogue already holds the decision (status and, for an edit, the texts). */
  private done(entry: Entry, d: DecisionRow | null): boolean {
    if (!d || entry.status !== statusOf(d.decision)) return false;
    return d.edit ? same(applyEdit(entry, d.edit), entry) : true;
  }

  items(catalogue: Catalogue): ReviewItem[] {
    return [...this.entries.get(catalogue)!.values()].map((entry) => {
      const decision = this.row(catalogue, entry.id);
      return { catalogue, id: entry.id, group: groupOf(catalogue, entry), entry, decision, done: this.done(entry, decision) };
    });
  }

  /** pending: decided, but not yet in the catalogue (what the export holds). */
  counts(): Record<Catalogue, { total: number; decided: number; open: number; pending: number }> {
    const out = {} as Record<Catalogue, { total: number; decided: number; open: number; pending: number }>;
    for (const c of CATALOGUES) {
      const all = this.items(c);
      const decided = all.filter((i) => i.decision).length;
      const open = all.filter((i) => !i.decision && i.entry.status !== "approved" && i.entry.status !== "retired").length;
      const pending = all.filter((i) => i.decision && !i.done).length;
      out[c] = { total: all.length, decided, open, pending };
    }
    return out;
  }

  decide(catalogue: unknown, id: unknown, decision: unknown, edit: unknown, note: unknown): { ok: true; item: ReviewItem } | { error: "invalid" | "not_found" } {
    if (!(CATALOGUES as readonly unknown[]).includes(catalogue) || typeof id !== "string") return { error: "invalid" };
    const entry = this.entries.get(catalogue as Catalogue)!.get(id);
    if (!entry) return { error: "not_found" };
    if (!(DECISIONS as readonly unknown[]).includes(decision)) return { error: "invalid" };
    if (decision === "edited" ? !validEdit(entry, edit) : edit !== undefined && edit !== null) return { error: "invalid" };
    if (note !== undefined && note !== null && (typeof note !== "string" || note.length > MAX_NOTE)) return { error: "invalid" };
    const n = typeof note === "string" && note.trim() ? note.trim() : null;
    this.db
      .prepare(
        `INSERT INTO review_decision (catalogue, item_id, decision, edit, note, decided_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (catalogue, item_id) DO UPDATE SET decision = excluded.decision, edit = excluded.edit, note = excluded.note, decided_at = excluded.decided_at`,
      )
      .run(catalogue, id, decision, decision === "edited" ? JSON.stringify(edit) : null, n, this.now());
    this.applyLive(catalogue as Catalogue, id);
    const d = this.row(catalogue as Catalogue, id);
    return { ok: true, item: { catalogue: catalogue as Catalogue, id, group: groupOf(catalogue as Catalogue, entry), entry, decision: d, done: this.done(entry, d) } };
  }

  undo(catalogue: unknown, id: unknown): { ok: true } | { error: "invalid" } {
    if (!(CATALOGUES as readonly unknown[]).includes(catalogue) || typeof id !== "string") return { error: "invalid" };
    this.db.prepare("DELETE FROM review_decision WHERE catalogue = ? AND item_id = ?").run(catalogue, id);
    this.applyLive(catalogue as Catalogue, id);
    return { ok: true };
  }

  /** What content:import needs: per catalogue the decisions not yet in the catalogue. */
  export(): ReviewExport {
    const out: ReviewExport = { kind: "miteinander-review", version: 1, exportedAt: new Date(this.now()).toISOString(), questions: [], quiz: [], ideas: [] };
    for (const c of CATALOGUES)
      for (const i of this.items(c))
        if (i.decision && !i.done) out[c].push({ id: i.id, decision: i.decision.decision, ...(i.decision.edit ? { edit: i.decision.edit } : {}), ...(i.decision.note ? { note: i.decision.note } : {}) });
    return out;
  }
}

export interface ExportedDecision {
  id: string;
  decision: Decision;
  edit?: Record<string, unknown>;
  note?: string;
}

export type ReviewExport = { kind: "miteinander-review"; version: 1; exportedAt: string } & Record<Catalogue, ExportedDecision[]>;

/** The session token from the Cookie header (no cookie library needed for one cookie). */
export function reviewToken(cookie: string | undefined): string | undefined {
  for (const part of (cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === REVIEW_COOKIE) return v.join("=") || undefined;
  }
  return undefined;
}
