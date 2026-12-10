// Device-only storage for the solo mode (F-03, M2 decision): IndexedDB, never sent to the server.
import type { AnswerValue } from "./logic";
import type { ConfigVersion, ConsentStep, OwnProfile, SharedValues } from "../../../server/src/shared/config";

export interface SoloSettings {
  ageConfirmed: boolean; // N-07 self-confirmation
  mode: "solo" | null;
  seed: string; // random per device, makes question order and test partner differ between devices
  partnerName: string; // name of the simulated test partner, set by the person themselves
  partnerPronouns: string;
  /** Own name for the configuration dialog (F-81 step 1); solo only, stays on the device. */
  myName?: string;
  /** Couple configuration tried out with the test partner (F-03: it agrees to everything). */
  config?: SoloConfig;
}

export interface SoloConfig {
  profile: OwnProfile;
  consents: Partial<Record<ConsentStep, boolean>>;
  shared: Partial<SharedValues>;
  done: boolean;
  versions: ConfigVersion[];
}

export interface DayEntry {
  date: string; // YYYY-MM-DD, local
  questionId: string;
  mine?: AnswerValue;
  answeredAt?: number;
  partner?: AnswerValue;
  partnerAnsweredAt?: number;
  revealedAt?: number;
  revealedBy?: "both" | "timeout"; // F-10: also revealed when the day is over
  myReaction?: string;
  partnerReaction?: string;
  /** Optional voice note (F-11). Stays in IndexedDB on this device. */
  myVoice?: LocalVoice;
}

export interface LocalVoice {
  blob: Blob;
  mime: string;
  durationMs: number;
}

const DB_NAME = "miteinander-solo";
const VERSION = 1;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("settings")) db.createObjectStore("settings");
      if (!db.objectStoreNames.contains("days")) db.createObjectStore("days", { keyPath: "date" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadAll(): Promise<{ settings: SoloSettings | undefined; days: DayEntry[] }> {
  const db = await open();
  const tx = db.transaction(["settings", "days"], "readonly");
  const settings = (await done(tx.objectStore("settings").get("main"))) as SoloSettings | undefined;
  const days = (await done(tx.objectStore("days").getAll())) as DayEntry[];
  db.close();
  return { settings, days };
}

export async function saveSettings(s: SoloSettings): Promise<void> {
  const db = await open();
  await done(db.transaction("settings", "readwrite").objectStore("settings").put(s, "main"));
  db.close();
}

export async function saveDays(entries: DayEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const db = await open();
  const store = db.transaction("days", "readwrite").objectStore("days");
  await Promise.all(entries.map((e) => done(store.put(e))));
  db.close();
}

/** Other device-only records in the settings store, e.g. the solo vacation plans (M7). */
export async function getRecord<T>(key: string): Promise<T | undefined> {
  const db = await open();
  const v = (await done(db.transaction("settings", "readonly").objectStore("settings").get(key))) as T | undefined;
  db.close();
  return v;
}

type RecordListener = (key: string) => void;
const recordListeners = new Set<RecordListener>();

/** M21: the vault backs up some records; it listens for their changes. */
export function onRecordChange(fn: RecordListener): () => void {
  recordListeners.add(fn);
  return () => recordListeners.delete(fn);
}

export async function putRecord(key: string, value: unknown, opts: { quiet?: boolean } = {}): Promise<void> {
  const db = await open();
  await done(db.transaction("settings", "readwrite").objectStore("settings").put(value, key));
  db.close();
  if (!opts.quiet) for (const fn of recordListeners) fn(key);
}

export async function deleteRecord(key: string): Promise<void> {
  const db = await open();
  await done(db.transaction("settings", "readwrite").objectStore("settings").delete(key));
  db.close();
}

/** Deletes every solo record on this device. */
export function deleteAll(): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}
