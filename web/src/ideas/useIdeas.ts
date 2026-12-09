// Ideas for a heart day (F-93, M17a), from the server (couple) or worked out on the device
// (solo, with the test partner's simulated preferences). The catalogue is loaded only when
// needed. In both modes the device then ranks, adds places and picks three.
import { applyOverlay, CONTENT_EVENT } from "../content/overlay";
import { useCallback, useEffect, useMemo, useState } from "react";
import { maxLevel, restPerDay } from "../../../server/src/shared/budget";
import { MAX_ROUNDS, OWN_PREFIX, candidates, nosOf, type Budget, type Idea, type OwnIdeaView } from "../../../server/src/shared/ideas";
import type { VacationPlanView } from "../../../server/src/shared/vacation";
import { api, ApiFailure } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { getRecord, putRecord } from "../solo/db";
import { useSolo } from "../solo/SoloContext";
import { contentMode } from "../solo/questions";
import { testPartnerPreferences, type SoloPreferences } from "../prefs/usePreferences";

const VETO_KEY = "ideaVetoes";
let catalogue: Promise<Idea[]> | null = null;
// New decisions of the review tool: load the ideas again with them.
if (typeof window !== "undefined") window.addEventListener(CONTENT_EVENT, () => void (catalogue = null));

/** The catalogue (A-12): approved ideas in production, drafts while none is approved yet. */
export function loadCatalogue(): Promise<Idea[]> {
  catalogue ??= import("../../../content/ideas.json").then((m) => {
    // M18f: decisions of the review tool apply on top of the shipped catalogue.
    const all = applyOverlay("ideas", (m.default as unknown as { ideas: Idea[] }).ideas).filter((i) => i.status !== "retired");
    const approved = all.filter((i) => i.status === "approved");
    return contentMode() === "approved" && approved.length ? approved : all;
  });
  return catalogue;
}

/** Number of heart days in a row around a day. */
export function blockDays(plan: VacationPlanView, day: string): number {
  const shared = new Set(plan.matches);
  const step = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  let n = 1;
  for (let d = step(day, -1); shared.has(d); d = step(d, -1)) n++;
  for (let d = step(day, 1); shared.has(d); d = step(d, 1)) n++;
  return n;
}

export interface IdeasBackend {
  /** Candidates in the server's order; null while loading. */
  ideas: Idea[] | null;
  catalogue: Idea[];
  round: number;
  maxRounds: number;
  vetoed: string[];
  error: string | null;
  more: () => void;
  veto: (id: string) => Promise<void>;
  unveto: (id: string) => Promise<void>;
}

export function useIdeas(plan: VacationPlanView, day: string): IdeasBackend {
  const couple = useCouple();
  const solo = useSolo();
  const mode = couple.active ? "couple" : "solo";
  const seed = solo.settings.seed;
  const kind = plan.kinds.find((k) => k.day === day && k.agreed)?.kind ?? null;
  const [all, setAll] = useState<Idea[]>([]);
  const [ids, setIds] = useState<string[] | null>(null);
  const [vetoed, setVetoed] = useState<string[]>([]);
  const [round, setRound] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadCatalogue().then(setAll);
  }, []);
  useEffect(() => setRound(0), [day, plan.id]);

  const fetchIdeas = useCallback(async () => {
    if (!kind) return;
    try {
      if (mode === "couple") {
        const v = await api.ideas(plan.id, day, round);
        setIds(v.ideas);
        setVetoed(v.vetoed);
      } else {
        const ideas = await loadCatalogue();
        const prefs = await getRecord<SoloPreferences>("preferences");
        const vetoes = (await getRecord<string[]>(VETO_KEY)) ?? [];
        const mine = prefs?.consent ? prefs.mine : null;
        // M17c: the budget that applies, as the server does it for couples.
        const own = (await getRecord<OwnIdeaView[]>("ownIdeas")) ?? [];
        const levelOf = (id: string): Budget => (id.startsWith(OWN_PREFIX) ? own.find((o) => o.id === id)?.budget : ideas.find((i) => i.id === id)?.budget) ?? 0;
        const agreed = plan.kinds.filter((k) => k.agreed);
        const applies = plan.budget.applies;
        const maxBudget =
          applies === null
            ? null
            : maxLevel(restPerDay(applies, agreed.filter((k) => k.idea?.agreed).map((k) => levelOf(k.idea!.id)), agreed.filter((k) => !k.idea?.agreed).length));
        setIds(
          candidates(ideas, {
            area: kind,
            day,
            seed,
            round,
            nos: nosOf(mine, mine ? testPartnerPreferences(seed) : null),
            vetoed: new Set(vetoes),
            blockDays: blockDays(plan, day),
            maxBudget,
          }),
        );
        setVetoed(vetoes);
      }
      setError(null);
    } catch (e) {
      setError(e instanceof ApiFailure ? e.code : "server");
    }
  }, [mode, plan, day, round, kind, seed]);

  useEffect(() => {
    void fetchIdeas();
  }, [fetchIdeas, couple.ideasTick, couple.prefTick]);
  useEffect(() => {
    const on = () => void fetchIdeas();
    window.addEventListener("mt:ideas-changed", on);
    return () => window.removeEventListener("mt:ideas-changed", on);
  }, [fetchIdeas]);

  const setVetoes = useCallback(
    async (change: (v: string[]) => string[], remote: () => Promise<{ vetoed: string[] }>) => {
      try {
        if (mode === "couple") setVetoed((await remote()).vetoed);
        else {
          const next = change((await getRecord<string[]>(VETO_KEY)) ?? []);
          await putRecord(VETO_KEY, next);
          setVetoed(next);
        }
        setError(null);
        await fetchIdeas();
      } catch (e) {
        setError(e instanceof ApiFailure ? e.code : "server");
      }
    },
    [mode, fetchIdeas],
  );

  return useMemo<IdeasBackend>(() => {
    const byId = new Map(all.map((i) => [i.id, i]));
    return {
      ideas: ids && all.length ? ids.map((id) => byId.get(id)).filter((i): i is Idea => Boolean(i)) : null,
      catalogue: all,
      round,
      maxRounds: MAX_ROUNDS,
      vetoed,
      error,
      more: () => setRound((r) => Math.min(r + 1, MAX_ROUNDS - 1)),
      veto: (id) => setVetoes((v) => (v.includes(id) ? v : [...v, id]), () => api.ideaVeto(id)),
      unveto: (id) => setVetoes((v) => v.filter((x) => x !== id), () => api.ideaUnveto(id)),
    };
  }, [all, ids, round, vetoed, error, setVetoes]);
}
