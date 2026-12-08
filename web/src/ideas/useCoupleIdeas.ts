// What the couple keeps of ideas (F-97, M17b): own hearts, the ideas both kept, own ideas and
// hidden ideas. Couple: from the server, which never sends the other person's one-sided hearts.
// Solo: on the device, with a test partner who keeps some ideas and every own idea.
import { useCallback, useEffect, useMemo, useState } from "react";
import { OWN_PREFIX, hash, nosOf, type CoupleIdeasView, type Idea, type OwnIdeaData, type OwnIdeaView } from "../../../server/src/shared/ideas";
import { api, ApiFailure } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { getRecord, putRecord } from "../solo/db";
import { useSolo } from "../solo/SoloContext";
import { testPartnerPreferences, type SoloPreferences } from "../prefs/usePreferences";
import { loadCatalogue } from "./useIdeas";

/** Tells every view on this device that hearts or own ideas changed (the plan list, the day card). */
const CHANGED = "mt:ideas-changed";
const LIKES_KEY = "ideaLikes";
const OWN_KEY = "ownIdeas";
const VETO_KEY = "ideaVetoes";

export interface CoupleIdeas {
  /** null while loading. */
  view: CoupleIdeasView | null;
  catalogue: Idea[];
  error: string | null;
  like: (id: string, on: boolean) => Promise<void>;
  create: (data: OwnIdeaData) => Promise<void>;
  update: (id: string, data: OwnIdeaData) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/** The test partner keeps about a third of the catalogue, always the same, and every own idea. */
export const testPartnerLikes = (seed: string, id: string) => id.startsWith(OWN_PREFIX) || hash(`${seed}:like:${id}`) % 3 === 0;

const newId = () => OWN_PREFIX + Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, "0")).join("");

async function soloView(seed: string, catalogue: Idea[]): Promise<CoupleIdeasView> {
  const liked = (await getRecord<string[]>(LIKES_KEY)) ?? [];
  const own = (await getRecord<OwnIdeaView[]>(OWN_KEY)) ?? [];
  const vetoed = (await getRecord<string[]>(VETO_KEY)) ?? [];
  const prefs = await getRecord<SoloPreferences>("preferences");
  const mine = prefs?.consent ? prefs.mine : null;
  const nos = nosOf(mine, mine ? testPartnerPreferences(seed) : null);
  const byId = new Map(catalogue.map((i) => [i.id, i]));
  const ownIds = new Set(own.map((o) => o.id));
  const matched = liked
    .filter((id) => testPartnerLikes(seed, id) && !vetoed.includes(id))
    .filter((id) => (id.startsWith(OWN_PREFIX) ? ownIds.has(id) : byId.has(id) && !byId.get(id)!.tags.some((t) => nos.has(t))))
    .sort();
  return { liked: [...liked].sort(), matched, own, vetoed };
}

export function useCoupleIdeas(): CoupleIdeas {
  const couple = useCouple();
  const solo = useSolo();
  const mode = couple.active ? "couple" : "solo";
  const seed = solo.settings.seed;
  const [catalogue, setCatalogue] = useState<Idea[]>([]);
  const [view, setView] = useState<CoupleIdeasView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadCatalogue().then(setCatalogue);
  }, []);

  const load = useCallback(async () => {
    try {
      setView(mode === "couple" ? await api.coupleIdeas() : await soloView(seed, await loadCatalogue()));
      setError(null);
    } catch (e) {
      setError(e instanceof ApiFailure ? e.code : "server");
    }
  }, [mode, seed]);

  useEffect(() => {
    void load();
  }, [load, couple.ideasTick, couple.prefTick]);
  useEffect(() => {
    const on = () => void load();
    window.addEventListener(CHANGED, on);
    return () => window.removeEventListener(CHANGED, on);
  }, [load]);

  const run = useCallback(
    async (remote: () => Promise<CoupleIdeasView>, local: () => Promise<void>) => {
      try {
        if (mode === "couple") setView(await remote());
        else await local();
        setError(null);
        window.dispatchEvent(new Event(CHANGED));
      } catch (e) {
        setError(e instanceof ApiFailure ? e.code : "server");
      }
    },
    [mode, load],
  );

  return useMemo<CoupleIdeas>(() => {
    const likes = async (change: (l: string[]) => string[]) => putRecord(LIKES_KEY, change((await getRecord<string[]>(LIKES_KEY)) ?? []));
    const owns = async (change: (o: OwnIdeaView[]) => OwnIdeaView[]) => putRecord(OWN_KEY, change((await getRecord<OwnIdeaView[]>(OWN_KEY)) ?? []));
    const clean = (d: OwnIdeaData): OwnIdeaData => ({ area: d.area, budget: d.budget, title: d.title.trim(), text: d.text.trim() });
    return {
      view,
      catalogue,
      error,
      like: (id, on) =>
        run(
          () => api.ideaLike(id, on),
          () => likes((l) => (on ? [...new Set([...l, id])] : l.filter((x) => x !== id))),
        ),
      create: (data) =>
        run(
          () => api.ownIdeaCreate(data),
          async () => {
            const id = newId();
            await owns((o) => [...o, { id, byMe: true, ...clean(data) }]);
            await likes((l) => [...l, id]);
          },
        ),
      update: (id, data) =>
        run(
          () => api.ownIdeaUpdate(id, data),
          () => owns((o) => o.map((x) => (x.id === id ? { ...x, ...clean(data) } : x))),
        ),
      remove: (id) =>
        run(
          () => api.ownIdeaDelete(id),
          async () => {
            await owns((o) => o.filter((x) => x.id !== id));
            await likes((l) => l.filter((x) => x !== id));
            await putRecord(VETO_KEY, ((await getRecord<string[]>(VETO_KEY)) ?? []).filter((x) => x !== id));
          },
        ),
    };
  }, [view, catalogue, error, run]);
}

/** Title of a catalogue or own idea, or null if it is gone. */
export function ideaTitle(id: string, catalogue: readonly Idea[], own: readonly OwnIdeaView[], en: boolean): string | null {
  if (id.startsWith(OWN_PREFIX)) return own.find((o) => o.id === id)?.title ?? null;
  const i = catalogue.find((x) => x.id === id);
  return i ? i[en ? "en" : "de"].title : null;
}
