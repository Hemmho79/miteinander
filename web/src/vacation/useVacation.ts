// One interface for the vacation UI, backed by the server (couple) or the device (solo).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { VacationPlanView } from "../../../server/src/shared/vacation";
import { api, ApiFailure, type VacationPatch } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { getRecord, putRecord } from "../solo/db";
import { useSolo } from "../solo/SoloContext";
import { EMPTY, soloLocked, soloTrialEnds, soloVacationReduce, soloViews, type SoloVacation, type SoloVacationAction } from "./solo";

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
  setMine: (id: string, patch: VacationPatch) => Promise<void>;
  setDone: (id: string, done: boolean) => Promise<void>;
  propose: (id: string, days: string[]) => Promise<void>;
  accept: (id: string, version: number) => Promise<void>;
  /** F-91: plan more days after a confirmed round. */
  nextRound: (id: string, round: number) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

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
    void getRecord<SoloVacation>(KEY).then((v) => alive && setLocal(v ?? EMPTY));
    return () => {
      alive = false;
    };
  }, [mode]);
  const soloDo = useCallback(async (a: SoloVacationAction) => {
    const next = soloVacationReduce(localRef.current ?? EMPTY, a, Date.now());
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
        setMine: (id, patch) => run(api.vacationMine(id, patch)),
        setDone: (id, done) => run(api.vacationDone(id, done)),
        propose: (id, days) => run(api.vacationPropose(id, days)),
        accept: (id, version) => run(api.vacationAccept(id, version)),
        nextRound: (id, round) => run(api.vacationRound(id, round)),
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
      setMine: (id, patch) => soloDo({ kind: "mine", id, patch }),
      setDone: (id, done) => soloDo({ kind: "done", id, done, seed }),
      propose: (id, days) => soloDo({ kind: "propose", id, days }),
      accept: (id) => soloDo({ kind: "accept", id }),
      nextRound: (id) => soloDo({ kind: "round", id }),
      remove: (id) => soloDo({ kind: "remove", id }),
    };
  }, [mode, plans, couple.plus, error, load, run, local, soloDo, seed]);
}
