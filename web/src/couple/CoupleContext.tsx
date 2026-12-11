// Couple state (M3): session on this device, today's shared question and the look back.
// Everything comes from the server; the partner's answer only arrives after the reveal (A-02).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AnswerValue } from "../solo/logic";
import { api, ApiFailure, getToken, listen, setToken, type DayView, type Me, type PlusState, type RemoteQuizRound } from "./api";
import { forgetVault, settleVault, startVault } from "./vault";
import { deviceClaim } from "./claim";
import type { ConfigView } from "../../../server/src/shared/config";
import { setNotice } from "../safety/notice";
import { useSolo } from "../solo/SoloContext";

export interface CoupleState {
  /** True while a token exists on this device but /api/me has not answered yet. */
  loading: boolean;
  active: boolean;
  me: Me | null;
  today: DayView | null;
  history: DayView[] | null;
  /** Couple configuration (F-81); null until loaded. */
  config: ConfigView | null;
  /** Runs a configuration call and shows its result. */
  applyConfig: (call: Promise<ConfigView>) => Promise<void>;
  /** The open invitation, kept in memory only: the server stores just its hash. */
  invite: Invite | null;
  /** Set after create/join/recover. */
  signIn: (token: string, invite?: Invite) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  loadHistory: () => Promise<void>;
  answer: (value: AnswerValue) => Promise<void>;
  /** Answers the open seasonal day (M18d). */
  answerCatchUp: (date: string, value: AnswerValue) => Promise<void>;
  react: (emoji: string | null) => Promise<void>;
  setVoice: (voice: { blob: Blob; mime: string; durationMs: number } | null) => Promise<void>;
  renew: () => Promise<void>;
  /** Plus per couple (M6); null until loaded. */
  plus: PlusState | null;
  setPlus: (p: PlusState) => void;
  /** Starts or ends the own memorial mode (F-47). */
  setMemorial: (on: boolean) => Promise<void>;
  /** Unpairs at once, for both (F-42). Throws on network errors, so nothing is half done. */
  unpair: () => Promise<void>;
  /** Counts content-free "vacation" signals, so the plan page fetches again (M7). */
  vacationTick: number;
  /** Counts content-free "preferences" signals (M16). */
  prefTick: number;
  /** Counts content-free "ideas" signals (M17a). */
  ideasTick: number;
  /** Counts content-free "share" signals, so share boxes fetch again (M11). */
  shareTick: number;
  /** M24: own questions changed. */
  ownTick: number;
  /** M25: weekly check-in changed. */
  checkinTick: number;
  /** M26: household estimate changed. */
  houseTick: number;
  /** M27: important days changed. */
  daysTick: number;
  /** M27: a wish list changed (never on a reservation). */
  wishesTick: number;
  /** M29: a couple time pattern changed. */
  coupleTimeTick: number;
  /** M18e: the remote quiz round of the couple; undefined until loaded, null when there is none. */
  quiz: RemoteQuizRound | null | undefined;
  setQuiz: (r: RemoteQuizRound | null) => void;
}

export interface Invite {
  passphrase: string[];
  expiresAt: number;
}

const Ctx = createContext<CoupleState | null>(null);

export function CoupleProvider(props: { children: ReactNode }) {
  const [token, setTok] = useState<string | null>(() => getToken());
  const [me, setMe] = useState<Me | null>(null);
  const [today, setToday] = useState<DayView | null>(null);
  const [history, setHistory] = useState<DayView[] | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [config, setConfig] = useState<ConfigView | null>(null);
  const [plus, setPlus] = useState<PlusState | null>(null);
  const [vacationTick, setVacationTick] = useState(0);
  const [prefTick, setPrefTick] = useState(0);
  const [ideasTick, setIdeasTick] = useState(0);
  const [quiz, setQuiz] = useState<RemoteQuizRound | null | undefined>(undefined);
  const [shareTick, setShareTick] = useState(0);
  const [ownTick, setOwnTick] = useState(0);
  const [checkinTick, setCheckinTick] = useState(0);
  const [houseTick, setHouseTick] = useState(0);
  const [daysTick, setDaysTick] = useState(0);
  const [wishesTick, setWishesTick] = useState(0);
  const [coupleTimeTick, setCoupleTimeTick] = useState(0);
  const historyWanted = useRef(false);
  const leaving = useRef(false);
  const solo = useSolo();
  const soloRef = useRef(solo);
  soloRef.current = solo;

  const drop = useCallback(() => {
    void forgetVault();
    setToken(null);
    setTok(null);
    setMe(null);
    setToday(null);
    setHistory(null);
    setInvite(null);
    setConfig(null);
    setPlus(null);
    try {
      localStorage.removeItem("mt.ritualSeen");
    } catch {
      /* storage unavailable */
    }
  }, []);

  /** After a separation the device continues in the solo mode (F-03), with a one-time notice. */
  const end = useCallback(
    (notice: "unpaired" | "ended") => {
      setNotice(notice);
      drop();
      void soloRef.current.updateSettings({ ageConfirmed: true, mode: "solo" });
    },
    [drop],
  );

  const refresh = useCallback(async () => {
    if (!getToken()) return;
    try {
      const [m, d, c] = await Promise.all([api.me(), api.today(), api.config()]);
      let p = await api.plus();
      // Register this device's random id once, so a paid period can follow the person (F-53).
      const claim = deviceClaim();
      if (!p.claimRegistered && claim) {
        await api.plusClaim(claim).catch(() => undefined);
        p = await api.plus();
      }
      setPlus(p);
      setConfig(c);
      setMe(m);
      setToday(d);
      if (m.status === "paired") setInvite(null);
      // The remote quiz only for a paired couple; a failure here never ends the session.
      if (m.status === "paired") setQuiz(await api.remoteQuiz().then((r) => r.round, () => null));
      if (historyWanted.current) setHistory(await api.history());
    } catch (e) {
      // A revoked or unknown token ends the session on this device; network errors keep it.
      if (e instanceof ApiFailure && e.code === "unauthorized") {
        // The couple no longer exists (the other person unpaired) or this device was signed out.
        if (!leaving.current) end("ended");
      }
    }
  }, [end]);

  useEffect(() => {
    if (!token) return;
    void refresh();
    // M21: get the vault key, restore on a new device, back up own details.
    void startVault();
    // Content-free live signals: any of them means "fetch again".
    const stop = listen((event) => {
      if (event === "unpaired") {
        if (!leaving.current) end("ended");
      } else if (event === "vacation") setVacationTick((n) => n + 1);
      else if (event === "preferences") setPrefTick((n) => n + 1);
      else if (event === "ideas") setIdeasTick((n) => n + 1);
      else if (event === "share") setShareTick((n) => n + 1);
      else if (event === "own") setOwnTick((n) => n + 1);
      else if (event === "checkin") setCheckinTick((n) => n + 1);
      else if (event === "house") setHouseTick((n) => n + 1);
      else if (event === "days") setDaysTick((n) => n + 1);
      else if (event === "wishes") setWishesTick((n) => n + 1);
      else if (event === "coupletime") setCoupleTimeTick((n) => n + 1);
      else if (event !== "ping") void refresh();
    });
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    // The day can change while the app stays open.
    const timer = window.setInterval(() => void refresh(), 5 * 60_000);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [token, refresh, end]);

  const signIn = useCallback(async (t: string, inv?: Invite) => {
    setInvite(inv ?? null);
    setToken(t);
    await settleVault();
    setTok(t);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* the device forgets the token either way */
    }
    drop();
  }, [drop]);

  const loadHistory = useCallback(async () => {
    historyWanted.current = true;
    try {
      setHistory(await api.history());
    } catch {
      setHistory((h) => h ?? []);
    }
  }, []);

  const answer = useCallback(async (value: AnswerValue) => {
    setToday(await api.answer(value));
  }, []);

  const answerCatchUp = useCallback(async (date: string, value: AnswerValue) => {
    setToday(await api.answerCatchUp(date, value));
    // The day may be revealed now: the look back shows it.
    if (historyWanted.current) setHistory(await api.history());
  }, []);

  const react = useCallback(async (emoji: string | null) => {
    setToday(await api.react(emoji));
  }, []);

  const setVoice = useCallback(async (voice: { blob: Blob; mime: string; durationMs: number } | null) => {
    setToday(voice ? await api.voicePut(voice.blob, voice.mime, voice.durationMs) : await api.voiceDelete());
  }, []);

  const applyConfig = useCallback(async (call: Promise<ConfigView>) => {
    setConfig(await call);
    // An excluded topic can change today's question.
    setToday(await api.today());
  }, []);

  const renew = useCallback(async () => {
    const r = await api.renew();
    setInvite(r);
    setMe((m) => (m ? { ...m, inviteExpiresAt: r.expiresAt } : m));
  }, []);

  const setMemorial = useCallback(async (on: boolean) => {
    const r = await api.setMemorial(on);
    setMe((m) => (m ? { ...m, memorial: r.memorial } : m));
  }, []);

  const unpair = useCallback(async () => {
    leaving.current = true;
    try {
      await api.unpair();
    } catch (e) {
      // Already gone on the server: the result is the same.
      if (!(e instanceof ApiFailure && e.code === "unauthorized")) {
        leaving.current = false;
        throw e;
      }
    }
    end("unpaired");
    leaving.current = false;
  }, [end]);

  const value = useMemo<CoupleState>(
    () => ({
      loading: Boolean(token) && !me,
      active: Boolean(token),
      me,
      today,
      history,
      config,
      applyConfig,
      invite,
      signIn,
      signOut,
      refresh,
      loadHistory,
      answer,
      answerCatchUp,
      react,
      setVoice,
      renew,
      unpair,
      setMemorial,
      vacationTick,
      prefTick,
      ideasTick,
      quiz,
      setQuiz,
      shareTick,
      ownTick,
      checkinTick,
      houseTick,
      daysTick,
      wishesTick,
      coupleTimeTick,
      plus,
      setPlus,
    }),
    [token, me, today, history, config, applyConfig, invite, signIn, signOut, refresh, loadHistory, answer, answerCatchUp, react, setVoice, renew, unpair, setMemorial, plus, vacationTick, prefTick, ideasTick, shareTick, ownTick, checkinTick, houseTick, daysTick, wishesTick, coupleTimeTick, quiz],
  );
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}

export function useCouple(): CoupleState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCouple outside CoupleProvider");
  return v;
}
