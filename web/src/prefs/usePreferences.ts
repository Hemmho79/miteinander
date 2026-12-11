// One interface for the preferences (F-92, M16), backed by the server (couple) or the device
// (solo, with simulated preferences of the test partner). The region for ideas stays on this
// device in both modes and is never sent.
import { useCallback, useEffect, useMemo, useState } from "react";
import { bothLike, PREF_ITEMS, TRAVEL_MODES, travelTogether, type PrefAnswer, type PrefAnswers, type PreferencesView, type Travel } from "../../../server/src/shared/preferences";
import type { Region } from "../../../server/src/shared/holidays";
import { api, ApiFailure } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { getRecord, putRecord } from "../solo/db";
import { useVaultRestored } from "../couple/vault";
import { useSolo } from "../solo/SoloContext";

const KEY = "preferences";
const REGION_KEY = "prefRegion";
const HOME_KEY = "prefHome";

export interface SoloPreferences {
  consent: boolean;
  mine: PrefAnswers;
  travel?: Travel | null;
}

/** Home town for travel times (F-92, M17a): only on this device, never sent. */
export interface Home {
  name: string;
  lat: number;
  lon: number;
}

export interface PreferencesBackend {
  mode: "couple" | "solo";
  /** null while loading. */
  view: PreferencesView | null;
  error: string | null;
  consent: () => Promise<void>;
  answer: (id: string, a: PrefAnswer | null) => Promise<void>;
  withdraw: () => Promise<void>;
  /** Device-only region for ideas (F-92); null: none. */
  region: Region | null | undefined;
  setRegion: (r: Region | null) => Promise<void>;
  setTravel: (t: Travel | null) => Promise<void>;
  home: Home | null | undefined;
  setHome: (h: Home | null) => Promise<void>;
}

/** The test partner takes every mode and has no limit, so the own choice applies (F-03). */
export const TEST_PARTNER_TRAVEL: Travel = { modes: [...TRAVEL_MODES], maxTime: null };

/** Small deterministic random numbers from a text seed. */
function rng(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** The test partner's preferences (F-03): about half "like", fixed per device. */
export function testPartnerPreferences(seed: string): PrefAnswers {
  const r = rng(`prefs:${seed}`);
  return Object.fromEntries(PREF_ITEMS.map((i) => [i.id, r() < 0.55 ? "like" : r() < 0.6 ? "neutral" : "no"])) as PrefAnswers;
}

export function soloView(s: SoloPreferences, seed: string): PreferencesView {
  const travel = s.consent ? (s.travel ?? null) : null;
  return {
    consent: s.consent,
    mine: s.consent ? s.mine : {},
    partnerIn: true,
    together: s.consent ? bothLike(s.mine, testPartnerPreferences(seed)) : [],
    travel,
    travelTogether: travelTogether(travel, TEST_PARTNER_TRAVEL),
  };
}

export function usePreferences(): PreferencesBackend {
  const couple = useCouple();
  const solo = useSolo();
  const mode = couple.active ? "couple" : "solo";
  const seed = solo.settings.seed;
  const [server, setServer] = useState<PreferencesView | null>(null);
  const [local, setLocal] = useState<SoloPreferences | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [region, setRegionState] = useState<Region | null | undefined>(undefined);
  const [home, setHomeState] = useState<Home | null | undefined>(undefined);

  const load = useCallback(async () => {
    try {
      setServer(await api.preferences());
      setError(null);
    } catch (e) {
      setError(e instanceof ApiFailure ? e.code : "server");
    }
  }, []);
  useEffect(() => {
    if (mode === "couple") void load();
  }, [mode, load, couple.prefTick]);
  useEffect(() => {
    if (mode !== "solo") return;
    let alive = true;
    void getRecord<SoloPreferences>(KEY).then((v) => alive && setLocal(v ?? { consent: false, mine: {} }));
    return () => {
      alive = false;
    };
  }, [mode]);
  const restored = useVaultRestored();
  useEffect(() => {
    void getRecord<Region | null>(REGION_KEY).then((r) => setRegionState(r ?? null));
    void getRecord<Home | null>(HOME_KEY).then((h) => setHomeState(h ?? null));
  }, [restored]);

  const run = useCallback(
    async (p: Promise<PreferencesView>) => {
      try {
        setServer(await p);
        setError(null);
      } catch (e) {
        setError(e instanceof ApiFailure ? e.code : "server");
      }
    },
    [],
  );
  const saveLocal = useCallback(async (next: SoloPreferences) => {
    setLocal(next);
    await putRecord(KEY, next);
  }, []);

  return useMemo<PreferencesBackend>(() => {
    const setRegion = async (r: Region | null) => {
      setRegionState(r);
      await putRecord(REGION_KEY, r);
    };
    const setHome = async (h: Home | null) => {
      setHomeState(h);
      await putRecord(HOME_KEY, h);
    };
    if (mode === "couple")
      return {
        mode,
        view: server,
        error,
        consent: () => run(api.preferencesUpdate({ consent: true })),
        answer: (id, a) => {
          // Shown at once; the server's answer (with the shared list) follows.
          setServer((prev) => {
            if (!prev) return prev;
            const mine = { ...prev.mine };
            if (a === null) delete mine[id];
            else mine[id] = a;
            return { ...prev, mine };
          });
          return run(api.preferencesUpdate({ answers: { [id]: a } }));
        },
        withdraw: () => run(api.preferencesWithdraw()),
        region,
        setRegion,
        setTravel: (travel) => {
          setServer((prev) => (prev ? { ...prev, travel } : prev));
          return run(api.preferencesUpdate({ travel }));
        },
        home,
        setHome,
      };
    const s = local;
    return {
      mode,
      view: s ? soloView(s, seed) : null,
      error: null,
      consent: () => saveLocal({ consent: true, mine: s?.mine ?? {} }),
      answer: async (id, a) => {
        if (!s?.consent) return;
        const mine = { ...s.mine };
        if (a === null) delete mine[id];
        else mine[id] = a;
        await saveLocal({ ...s, mine });
      },
      withdraw: () => saveLocal({ consent: false, mine: {} }),
      region,
      setRegion,
      setTravel: async (travel) => {
        if (s?.consent) await saveLocal({ ...s, travel });
      },
      home,
      setHome,
    };
  }, [mode, server, error, run, local, seed, saveLocal, region, home]);
}
