import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { deleteAll, loadAll, saveDays, saveSettings, type DayEntry, type LocalVoice, type SoloSettings } from "./db";
import { localDate, type AnswerValue } from "./logic";
import * as R from "./reducer";

const PARTNER_DELAY_MS = 1500; // the test partner "thinks" briefly before answering

interface SoloState {
  loading: boolean;
  error: boolean;
  settings: SoloSettings;
  days: DayEntry[];
  today: DayEntry | undefined;
  updateSettings: (patch: Partial<SoloSettings>) => Promise<void>;
  /** The settings as last written, also before React re-renders (two updates in one handler). */
  latestSettings: () => SoloSettings;
  submitAnswer: (value: AnswerValue) => Promise<void>;
  revealToday: () => Promise<void>;
  reactToday: (emoji: string | undefined) => Promise<void>;
  setVoiceToday: (voice: LocalVoice | undefined) => Promise<void>;
  resetAll: () => Promise<void>;
}

const Ctx = createContext<SoloState | null>(null);

function newSeed(): string {
  return crypto.randomUUID();
}

/** Current local date; re-checked every minute and when the app becomes visible. */
function useToday(): string {
  const [today, setToday] = useState(localDate());
  useEffect(() => {
    const check = () => setToday(localDate());
    const id = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return today;
}

export function SoloProvider(props: { children: ReactNode }) {
  const todayDate = useToday();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [settings, setSettings] = useState<SoloSettings>(() => R.defaultSettings(newSeed()));
  // Updates build on the last written settings, not on the ones of the last render: a consent and
  // the details it allows are saved one after the other in the same handler (bug of 8 Dec 2026).
  const settingsRef = useRef(settings);
  const [days, setDays] = useState<DayEntry[]>([]);
  const daysRef = useRef<DayEntry[]>([]);
  daysRef.current = days;

  // Write first, then show: what the screen shows is always stored on the device.
  const persist = useCallback(async (next: DayEntry[], changed: DayEntry[]) => {
    daysRef.current = next;
    await saveDays(changed);
    setDays(daysRef.current);
  }, []);

  const putDay = useCallback(
    async (entry: DayEntry) => {
      const next = daysRef.current.map((d) => (d.date === entry.date ? entry : d));
      await persist(next, [entry]);
    },
    [persist],
  );

  // Load once.
  useEffect(() => {
    loadAll()
      .then(async ({ settings: s, days: d }) => {
        const effective = s ?? R.defaultSettings(newSeed());
        if (!s) await saveSettings(effective);
        settingsRef.current = effective;
        setSettings(effective);
        daysRef.current = d;
        setDays(d);
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  const onboarded = settings.ageConfirmed && settings.mode === "solo";

  const excludedKey = (settings.config?.profile.excludedTopics ?? []).join(",");
  const excluded = useMemo(() => (excludedKey ? excludedKey.split(",") : []), [excludedKey]);

  // Settle the day: create today's question, reveal answered past days, let the partner catch up.
  useEffect(() => {
    if (loading || !onboarded) return;
    const now = Date.now();
    const { days: settled, changed } = R.settle(daysRef.current, todayDate, settings.seed, now, excluded);
    const caughtUp = settled.map((d) => (d.date === todayDate ? R.partnerAnswers(d, settings.seed, now) : d));
    const extra = caughtUp.filter((d, i) => d !== settled[i]);
    if (changed.length || extra.length) void persist(caughtUp, [...changed, ...extra]);
  }, [loading, onboarded, todayDate, settings.seed, persist, excludedKey]);

  const today = days.find((d) => d.date === todayDate);

  const updateSettings = useCallback(
    async (patch: Partial<SoloSettings>) => {
      const next = { ...settingsRef.current, ...patch };
      settingsRef.current = next;
      await saveSettings(next);
      setSettings(next);
    },
    [],
  );
  const latestSettings = useCallback(() => settingsRef.current, []);

  const submitAnswer = useCallback(
    async (value: AnswerValue) => {
      const day = daysRef.current.find((d) => d.date === todayDate);
      if (!day) return;
      await putDay(R.answer(day, value, Date.now()));
      if (!day.partner) {
        window.setTimeout(() => {
          const current = daysRef.current.find((d) => d.date === todayDate);
          if (current) void putDay(R.partnerAnswers(current, settings.seed, Date.now()));
        }, PARTNER_DELAY_MS);
      }
    },
    [todayDate, putDay, settings.seed],
  );

  const revealToday = useCallback(async () => {
    const day = daysRef.current.find((d) => d.date === todayDate);
    if (day) await putDay(R.reveal(day, settings.seed, Date.now()));
  }, [todayDate, putDay, settings.seed]);

  const reactToday = useCallback(
    async (emoji: string | undefined) => {
      const day = daysRef.current.find((d) => d.date === todayDate);
      if (day) await putDay(R.react(day, emoji));
    },
    [todayDate, putDay],
  );

  const setVoiceToday = useCallback(
    async (voice: LocalVoice | undefined) => {
      const day = daysRef.current.find((d) => d.date === todayDate);
      if (!day || day.revealedAt) return; // locked after the reveal, as in couple mode
      const next: DayEntry = { ...day };
      if (voice) next.myVoice = voice;
      else delete next.myVoice;
      await putDay(next);
    },
    [todayDate, putDay],
  );

  const resetAll = useCallback(async () => {
    await deleteAll();
    const fresh = R.defaultSettings(newSeed());
    await saveSettings(fresh);
    settingsRef.current = fresh;
    daysRef.current = [];
    setDays([]);
    setSettings(fresh);
  }, []);

  const value = useMemo<SoloState>(
    () => ({ loading, error, settings, days, today, updateSettings, latestSettings, submitAnswer, revealToday, reactToday, setVoiceToday, resetAll }),
    [loading, error, settings, days, today, updateSettings, latestSettings, submitAnswer, revealToday, reactToday, setVoiceToday, resetAll],
  );
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}

export function useSolo(): SoloState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSolo outside SoloProvider");
  return v;
}
