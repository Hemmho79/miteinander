// One interface for the vacation UI, backed by the server (couple) or the device (solo).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { BudgetData } from "../../../server/src/shared/budget";
import type { DayKind, ReviewData, VacationPlanView } from "../../../server/src/shared/vacation";
import { api, ApiFailure, type VacationEvent, type VacationPatch } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { getRecord, putRecord } from "../solo/db";
import { useSolo } from "../solo/SoloContext";
import { EMPTY, extendMain, withMain, soloLocked, soloTrialEnds, soloVacationReduce, soloViews, type SoloVacation, type SoloVacationAction } from "./solo";

const KEY = "vacation";

export interface VacationBackend {
  mode: "couple" | "solo";
  /** null while loading. */
  plans: VacationPlanView[] | null;
  /** Changing plans needs Plus after the trial (couple) or the solo test (F-88.8). */
  locked: boolean;
  /** Solo test end, if the test has started. */
  soloTrialEnds: number | null;
  error: string | null;
  create: (from: string, to: string) => Promise<string | null>;
  /** M20 (F-101): set up the couple's calendar (or get the one the other person set up). */
  createMain: () => Promise<string | null>;
  /** M20: propose, agree to or remove an event over days, with the own days off. */
  event: (id: string, e: VacationEvent) => Promise<void>;
  setMine: (id: string, patch: VacationPatch) => Promise<void>;
  /** F-91: show the own days to the other person (then live), or withdraw that. */
  setSubmitted: (id: string, submitted: boolean) => Promise<void>;
  /** F-91: propose, agree to (same kind as proposed) or remove (null) the kind of a shared day. */
  setKind: (id: string, day: string, kind: DayKind | null) => Promise<void>;
  /** F-97: propose, agree to (same idea as proposed) or remove (null) the idea of a day. */
  setDayIdea: (id: string, day: string, idea: string | null) => Promise<void>;
  /** F-99: own budget for the plan; null removes it. */
  setBudget: (id: string, budget: BudgetData | null) => Promise<void>;
  /** F-99: "Wie war's?" for a past day; null removes the own answer. */
  setReview: (id: string, day: string, review: ReviewData | null) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/** The current month on this device, "YYYY-MM". */
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, "0")).join("");

export function useVacation(): VacationBackend {
  const couple = useCouple();
  const solo = useSolo();
  const [plans, setPlans] = useState<VacationPlanView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [local, setLocal] = useState<SoloVacation | null>(null);
  const localRef = useRef<SoloVacation | null>(null);
  localRef.current = local;
  const mode = couple.active ? "couple" : "solo";

  // ---------- couple ----------
  const load = useCallback(async () => {
    try {
      setPlans((await api.vacation()).plans);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiFailure ? e.code : "server");
    }
  }, []);
  useEffect(() => {
    if (mode === "couple") void load();
  }, [mode, load, couple.vacationTick]);

  const run = useCallback(
    async (p: Promise<unknown>) => {
      try {
        await p;
        setError(null);
      } catch (e) {
        const code = e instanceof ApiFailure ? e.code : "server";
        setError(code);
        if (code === "plus_required") void couple.refresh();
      }
      await load();
    },
    [load, couple],
  );

  // ---------- solo ----------
  useEffect(() => {
    if (mode !== "solo") return;
    let alive = true;
    void getRecord<SoloVacation>(KEY).then((v) => alive && setLocal(extendMain(withMain(v ?? EMPTY), thisMonth())));
    return () => {
      alive = false;
    };
  }, [mode]);
  const soloDo = useCallback(async (a: SoloVacationAction) => {
    const next = soloVacationReduce(localRef.current ?? EMPTY, a, Date.now());
    localRef.current = next;
    setLocal(next);
    await putRecord(KEY, next);
  }, []);
  const seed = solo.settings.seed;

  return useMemo<VacationBackend>(() => {
    if (mode === "couple")
      return {
        mode,
        plans,
        locked: Boolean(couple.plus && !couple.plus.plus),
        soloTrialEnds: null,
        error,
        create: async (from, to) => {
          try {
            const v = await api.vacationCreate(from, to);
            await load();
            return v.id;
          } catch (e) {
            await run(Promise.reject(e));
            return null;
          }
        },
        createMain: async () => {
          try {
            const v = await api.vacationMain();
            await load();
            return v.id;
          } catch (e) {
            await run(Promise.reject(e));
            return null;
          }
        },
        event: (id, e) => run(api.vacationEvent(id, e)),
        setMine: (id, patch) => run(api.vacationMine(id, patch)),
        setSubmitted: (id, submitted) => run(api.vacationSubmit(id, submitted)),
        setKind: (id, day, kind) => run(api.vacationKind(id, day, kind)),
        setDayIdea: (id, day, idea) => run(api.vacationDayIdea(id, day, idea)),
        setBudget: (id, budget) => run(api.vacationBudget(id, budget)),
        setReview: (id, day, review) => run(api.vacationReview(id, day, review)),
        remove: (id) => run(api.vacationRemove(id)),
      };
    const v = local;
    return {
      mode,
      plans: v ? soloViews(v) : null,
      locked: v ? soloLocked(v, Date.now()) : false,
      soloTrialEnds: v ? soloTrialEnds(v) : null,
      error: null,
      create: async (from, to) => {
        const id = newId();
        await soloDo({ kind: "create", from, to, id, seed });
        return id;
      },
      createMain: async () => {
        const id = newId();
        await soloDo({ kind: "main", id, seed, month: thisMonth() });
        return localRef.current?.plans.find((p) => p.main)?.id ?? id;
      },
      event: (id, e) => soloDo({ kind: "event", id, from: e.from, to: e.to, dayKind: e.kind, leave: e.leave, comp: e.comp ?? false, ...("time" in e ? { time: e.time ?? null } : {}) }),
      setMine: (id, patch) => soloDo({ kind: "mine", id, patch }),
      setSubmitted: (id, submitted) => soloDo({ kind: "submit", id, submitted, seed }),
      setKind: (id, day, dayKind) => soloDo({ kind: "dayKind", id, day, dayKind }),
      setDayIdea: (id, day, idea) => soloDo({ kind: "dayIdea", id, day, idea }),
      setBudget: (id, budget) => soloDo({ kind: "budget", id, budget }),
      setReview: async (id, day, review) => {
        await soloDo({ kind: "review", id, day, review });
        // As on the server: "not again" hides the idea of the day (the test partner answered already).
        const idea = v?.plans.find((p) => p.id === id)?.ideas?.[day];
        if (review?.rating === "notAgain" && idea) {
          const vetoes = (await getRecord<string[]>("ideaVetoes")) ?? [];
          if (!vetoes.includes(idea)) await putRecord("ideaVetoes", [...vetoes, idea]);
          window.dispatchEvent(new Event("mt:ideas-changed"));
        }
      },
      remove: (id) => soloDo({ kind: "remove", id }),
    };
  }, [mode, plans, couple.plus, error, load, run, local, soloDo, seed]);
}
