// Client for the couple API. The device token lives in localStorage on this device only.
import type { MonthStats, YearStats } from "../../../server/src/shared/year";
import type { HouseAssessment } from "../../../server/src/shared/house";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser";
import type { AnswerValue, Variant } from "../solo/logic";
import type { DayKind, LeaveChoice, Quota, ReviewData, VacationPlanView, WorkSettingsData } from "../../../server/src/shared/vacation";
import type { BudgetData } from "../../../server/src/shared/budget";
import type { CoupleIdeasView, IdeasView, OwnIdeaData, OwnIdeaView } from "../../../server/src/shared/ideas";
import type { PrefAnswer, PrefAnswers, PreferencesView, Travel } from "../../../server/src/shared/preferences";
import type { ConfigView, ConsentStep, OwnProfile, SharedField, SharedValues } from "../../../server/src/shared/config";

export type ShareView = { date: string; status: "pending" | "approved" | "declined" | "revoked"; mine: boolean };

export type ReportReason = "unsuitable" | "hurtful" | "mistake";

export type VacationPatch = { settings?: WorkSettingsData | null; quota?: Quota | null; wishes?: string[]; halves?: string[] };
/** M20 (F-101): an event over days from … to; kind null removes it, leave null keeps the days off. */
export type VacationEvent = { from: string; to: string; kind: DayKind | null; leave: LeaveChoice | null; comp?: boolean; time?: string | null };

const SESSION_KEY = "mt.session";

export function getToken(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}
export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(SESSION_KEY, token);
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable */
  }
}

export type ApiError = "beta_full" | "plus_required" | "already" | "claim_required" | "not_owner" | "unavailable" | "invalid" | "invalid_name" | "invalid_key" | "expired" | "full" | "locked" | "invalid_answer" | "rate_limited" | "too_large" | "consent_required" | "not_found" | "too_many" | "unauthorized" | "network" | "server";

export class ApiFailure extends Error {
  constructor(public code: ApiError) {
    super(code);
  }
}

async function call<T>(method: string, url: string, body?: unknown, auth = true): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const token = getToken();
  if (auth && token) headers["Authorization"] = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiFailure("network");
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { error?: ApiError };
  if (!res.ok) {
    if (res.status === 401) throw new ApiFailure("unauthorized");
    if (res.status === 402) throw new ApiFailure("plus_required");
    throw new ApiFailure(data.error ?? (res.status >= 500 ? "server" : "invalid"));
  }
  return data as T;
}

export interface ReminderView {
  enabled: boolean;
  time: string;
  timeZone: string;
  quiet: boolean;
  thisDevice: boolean;
  push: { available: boolean; publicKey: string | null };
}

export interface PasskeyView {
  id: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface GoogleStatus {
  available: boolean;
  linked: boolean;
  escrow: boolean;
}

export interface Me {
  name: string;
  slot: number;
  partnerName: string | null;
  status: "open" | "paired";
  inviteExpiresAt: number | null;
  timeZone: string;
  /** Own memorial mode only (F-47). */
  memorial: boolean;
}

export type Plan = "month" | "year" | "lifetime";

/** Plus per couple (M6), as the server computes it. */
export interface PlusState {
  paired: boolean;
  plus: boolean;
  via: "trial" | "license" | "grace" | null;
  endsAt: number | null;
  renews: boolean;
  reminder: "ending" | "renewing" | null;
  license: { plan: Plan; mine: boolean; cancelAtPeriodEnd: boolean; periodEnd: number | null; ref: string | null } | null;
  claimRegistered: boolean;
  offer: { mode: "stripe" | "fake"; publishableKey: string | null; prices: { plan: Plan; amount: number; currency: string }[] } | null;
  /** M9: Google Play Billing is set up on the server (used only inside the Android app). */
  play: boolean;
  source: "stripe" | "fake" | "play" | "gift" | null;
}

/** Own content from the server (F-44); never the other person's. */
/** M29 (F-22): own free times; of the other person only the overlap. */
export interface CouplePattern {
  a: boolean[];
  b?: boolean[];
  anchor?: string;
}
export interface CoupleTimeView {
  mine: CouplePattern | null;
  partnerSet: boolean;
  together: { date: string; parts: ("morning" | "afternoon" | "evening")[] }[];
}

/** M27 (F-24): timeline; only dates and counts of what both share. */
export interface StoryView {
  pairedOn: string | null;
  revealed: number;
  milestones: { n: number; date: string }[];
}

/** M27 (F-104): wish lists; the own list never says whether a wish is reserved. */
export interface WishesView {
  mine: { id: string; text: string }[];
  partner: { id: string; text: string; reserved: boolean }[];
}

/** M27 (F-104): an important shared day; applies once both agreed (F-82). */
export interface SpecialDay {
  id: string;
  title: string;
  date: string;
  agreed: boolean;
  proposedByMe: boolean;
}

/** M26 (F-103): household estimate; partner only once both are done (A-02), in my words. */
export interface HouseRound {
  id: string;
  startedAt: number;
  tasks: { id: string; key: string | null; text: string | null; byMe: boolean }[];
  mine: HouseAssessment[] | null;
  partnerDone: boolean;
  partner: HouseAssessment[] | null;
  keepMine: boolean;
  keepPartner: boolean;
}
export interface HouseView {
  round: HouseRound | null;
  kept: HouseRound[];
}

/** M25 (F-102): the weekly check-in; partner only once both answered (A-02). */
export interface CheckinWeek {
  period: string;
  mine: string[] | null;
  partnerDone: boolean;
  partner: string[] | null;
}
export interface CheckinView {
  day: number;
  period: string;
  next: string;
  current: CheckinWeek;
  history: CheckinWeek[];
}

/** M24 (F-16): an own question; partner only once both answered (A-02). */
export interface OwnQuestion {
  id: string;
  text: string;
  byMe: boolean;
  createdAt: number;
  mine: string | null;
  partnerDone: boolean;
  partner: string | null;
}

export interface ServerExport {
  format: string;
  version: number;
  exportedAt: string;
  me: { name: string; profile: OwnProfile; consents: Record<ConsentStep, boolean> };
  sharedAgreed: Partial<SharedValues>;
  answers: { date: string; questionId: string; variant?: Variant; answer: AnswerValue; myReaction: string | null; answeredAt: string }[];
  voiceNotes: { date: string; mime: string; durationMs: number; base64: string }[];
  google?: { linked: boolean; keyStored: boolean };
  reminder?: { enabled: boolean; time: string; timeZone: string; quiet: boolean };
  /** M16: own preferences, null without consent. */
  preferences?: PrefAnswers | null;
  /** M17a: own travel modes, and the ideas the couple hid (no sender). */
  travel?: Travel | null;
  ideas?: { vetoed: string[]; liked?: string[]; matched?: string[]; own?: OwnIdeaView[] };
  /** M24: own questions, with the own answers only. */
  coupleTime?: CouplePattern | null;
  wishes?: { mine: string[]; reservedForPartner: string[] };
  specialDays?: { title: string; date: string; agreed: boolean }[];
  household?: { startedAt: string; tasks: string[]; mine: HouseAssessment[] | null }[];
  checkins?: { period: string; answers: string[] }[];
  ownQuestions?: { question: string; askedByMe: boolean; myAnswer: string | null; askedAt: string }[];
  vacation: { from: string; to: string; settings: WorkSettingsData | null; quota: Quota | null; wishes: string[]; confirmed: string[] | null; kinds?: { day: string; kind: DayKind }[] }[];
}

export interface DayView {
  date: string;
  questionId: string;
  /** Wording variant fixed for this couple (F-60). */
  variant: Variant;
  mine: AnswerValue | null;
  myReaction: string | null;
  partnerAnswered: boolean;
  revealed: boolean;
  revealedBy: "both" | "timeout" | null;
  partner: AnswerValue | null;
  partnerReaction: string | null;
  myVoiceMs: number | null;
  partnerVoiceMs: number | null;
  /** A day of a seasonal pack (M18d). */
  season?: SeasonDay | null;
  /** Today only, only for the person who has not answered it: an open seasonal day (M18d). */
  catchUp?: CatchUp | null;
  /** Today only: a chosen season runs, but today's usual question was answered before; the season starts then. */
  seasonStarts?: { name: SeasonDay["name"]; date: string } | null;
}

/** M18e (F-100): the remote quiz round; the other person's choices only once both are done. */
export interface RemoteQuizRound {
  questionIds: string[];
  startedByMe: boolean;
  startedAt: number;
  mine: number[] | null;
  partnerDone: boolean;
  partner: number[] | null;
}

export interface SeasonDay {
  name: "advent" | "valentine";
  day: number;
}

export interface CatchUp {
  date: string;
  questionId: string;
  variant: Variant;
  season: SeasonDay;
}

export interface CardShareView {
  subject: string;
  status: "pending" | "approved" | "declined" | "revoked";
  mine: boolean;
}
export type { MonthStats, YearStats };

export type GiftPlan = "year" | "lifetime";
export interface GiftOffer {
  mode: "stripe" | "fake";
  publishableKey: string | null;
  prices: { plan: GiftPlan; amount: number; currency: string }[];
}
export interface GiftStatus {
  status: "pending" | "paid" | "redeemed";
  plan: GiftPlan;
  code: string | null;
  expiresAt: number | null;
}

export const api = {
  create: (name: string, tz: string, personalAuth: string) =>
    call<{ token: string; passphrase: string[]; expiresAt: number }>("POST", "/api/pair/create", { name, tz, personalAuth }, false),
  preview: (passphrase: string) =>
    call<{ creatorName: string; expiresAt: number; today?: { date: string; questionId: string; variant: Variant } }>("POST", "/api/pair/preview", { passphrase }, false),
  join: (passphrase: string, name: string, personalAuth: string, first?: { date: string; questionId: string; value: AnswerValue }) =>
    call<{ token: string; first?: "saved" | "stale" }>("POST", "/api/pair/join", { passphrase, name, personalAuth, ...(first ? { first } : {}) }, false),
  recover: (personalAuth: string) => call<{ token: string }>("POST", "/api/pair/recover", { personalAuth }, false),
  renew: () => call<{ passphrase: string[]; expiresAt: number }>("POST", "/api/pair/renew", {}),
  me: () => call<Me>("GET", "/api/me"),
  setMemorial: (memorial: boolean) => call<{ memorial: boolean }>("PUT", "/api/memorial", { memorial }),
  logout: () => call<void>("DELETE", "/api/device"),
  today: () => call<DayView>("GET", "/api/today"),
  answer: (value: AnswerValue) => call<DayView>("PUT", "/api/today/answer", { value }),
  answerCatchUp: (date: string, value: AnswerValue) => call<DayView>("PUT", "/api/catchup/answer", { date, value }),
  coupleTime: () => call<CoupleTimeView>("GET", "/api/coupletime"),
  coupleTimeSet: (pattern: CouplePattern | null) => call<CoupleTimeView>("PUT", "/api/coupletime", { pattern }),
  story: () => call<StoryView>("GET", "/api/story"),
  wishes: () => call<WishesView>("GET", "/api/wishes"),
  wishAdd: (text: string) => call<WishesView>("POST", "/api/wishes", { text }),
  wishRemove: (id: string) => call<WishesView>("DELETE", `/api/wishes/${encodeURIComponent(id)}`),
  wishReserve: (id: string, reserved: boolean) => call<WishesView>("PUT", `/api/wishes/${encodeURIComponent(id)}/reserve`, { reserved }),
  days: () => call<{ days: SpecialDay[] }>("GET", "/api/days"),
  dayPropose: (title: string, date: string) => call<{ days: SpecialDay[] }>("POST", "/api/days", { title, date }),
  dayAgree: (id: string) => call<{ days: SpecialDay[] }>("POST", `/api/days/${encodeURIComponent(id)}/agree`),
  dayRemove: (id: string) => call<{ days: SpecialDay[] }>("DELETE", `/api/days/${encodeURIComponent(id)}`),
  house: () => call<HouseView>("GET", "/api/house"),
  houseStart: () => call<HouseView>("POST", "/api/house"),
  houseAddTask: (text: string) => call<HouseView>("POST", "/api/house/tasks", { text }),
  houseRemoveTask: (id: string) => call<HouseView>("DELETE", `/api/house/tasks/${encodeURIComponent(id)}`),
  houseEstimate: (answers: HouseAssessment[]) => call<HouseView>("PUT", "/api/house/estimate", { answers }),
  houseKeep: (keep: boolean) => call<HouseView>("PUT", "/api/house/keep", { keep }),
  houseDelete: (id: string) => call<HouseView>("DELETE", `/api/house/${encodeURIComponent(id)}`),
  checkin: () => call<CheckinView>("GET", "/api/checkin"),
  checkinAnswer: (answers: string[]) => call<CheckinView>("PUT", "/api/checkin", { answers }),
  ownQuestions: () => call<{ questions: OwnQuestion[] }>("GET", "/api/own"),
  ownAsk: (text: string) => call<{ questions: OwnQuestion[] }>("POST", "/api/own", { text }),
  ownAnswer: (id: string, value: string) => call<{ questions: OwnQuestion[] }>("PUT", `/api/own/${encodeURIComponent(id)}/answer`, { value }),
  ownDelete: (id: string) => call<{ questions: OwnQuestion[] }>("DELETE", `/api/own/${encodeURIComponent(id)}`),
  remoteQuiz: () => call<{ round: RemoteQuizRound | null }>("GET", "/api/quiz/remote"),
  remoteQuizStart: (kind: "mixed" | "who" = "mixed") => call<{ round: RemoteQuizRound | null }>("POST", "/api/quiz/remote", { kind }),
  remoteQuizAnswer: (answers: number[]) => call<{ round: RemoteQuizRound | null }>("PUT", "/api/quiz/remote/answers", { answers }),
  remoteQuizSeen: () => call<{ ok: true }>("POST", "/api/quiz/remote/seen"),
  remoteQuizCancel: () => call<{ ok: true }>("DELETE", "/api/quiz/remote"),
  react: (emoji: string | null) => call<DayView>("PUT", "/api/today/reaction", { emoji }),
  history: () => call<DayView[]>("GET", "/api/history"),
  voicePut: async (blob: Blob, mime: string, durationMs: number): Promise<DayView> => {
    let res: Response;
    try {
      res = await fetch("/api/today/voice", {
        method: "PUT",
        headers: { Authorization: `Bearer ${getToken() ?? ""}`, "Content-Type": mime, "X-Duration-Ms": String(Math.round(durationMs)) },
        body: blob,
      });
    } catch {
      throw new ApiFailure("network");
    }
    const data = (await res.json().catch(() => ({}))) as DayView & { error?: ApiError };
    if (!res.ok) throw new ApiFailure(res.status === 401 ? "unauthorized" : res.status === 413 ? "too_large" : (data.error ?? "server"));
    return data;
  },
  voiceDelete: () => call<DayView>("DELETE", "/api/today/voice"),
  voiceGet: async (date: string, who: "mine" | "partner"): Promise<Blob> => {
    const res = await fetch(`/api/voice/${date}/${who}`, { headers: { Authorization: `Bearer ${getToken() ?? ""}` } }).catch(() => {
      throw new ApiFailure("network");
    });
    if (!res.ok) throw new ApiFailure(res.status === 401 ? "unauthorized" : "server");
    return res.blob();
  },
  config: () => call<ConfigView>("GET", "/api/config"),
  setName: (name: string) => call<ConfigView>("PUT", "/api/config/name", { name }),
  setProfile: (patch: Partial<Record<keyof OwnProfile, unknown>>) => call<ConfigView>("PUT", "/api/config/profile", { patch }),
  setConsent: (step: ConsentStep, granted: boolean) => call<ConfigView>("PUT", "/api/config/consent", { step, granted }),
  propose: <F extends SharedField>(field: F, value: SharedValues[F]) => call<ConfigView>("POST", "/api/config/propose", { field, value }),
  accept: (field: SharedField) => call<ConfigView>("POST", "/api/config/accept", { field }),
  reject: (field: SharedField) => call<ConfigView>("POST", "/api/config/reject", { field }),
  removeShared: (field: SharedField) => call<ConfigView>("POST", "/api/config/remove", { field }),
  finish: () => call<ConfigView>("POST", "/api/config/finish", {}),
  // ---------- Google sign-in (M8, F-08) ----------
  googleConfig: () => call<{ available: boolean }>("GET", "/api/google/config", undefined, false),
  googleStart: (intent: "link" | "signin") => call<{ url: string }>("POST", "/api/google/start", { intent }, intent === "link"),
  passkeyConfig: () => call<{ available: boolean }>("GET", "/api/passkeys/config", undefined, false),
  passkeys: () => call<{ available: boolean; passkeys: PasskeyView[] }>("GET", "/api/passkeys"),
  passkeyRegisterOptions: () => call<PublicKeyCredentialCreationOptionsJSON>("POST", "/api/passkeys/register/options", {}),
  passkeyRegisterVerify: (response: RegistrationResponseJSON) => call<{ id: string }>("POST", "/api/passkeys/register/verify", { response }),
  passkeyRemove: (id: string) => call<{ ok: true }>("DELETE", `/api/passkeys/${encodeURIComponent(id)}`),
  passkeyLoginOptions: () => call<PublicKeyCredentialRequestOptionsJSON>("POST", "/api/passkeys/login/options", {}, false),
  passkeyLoginVerify: (response: AuthenticationResponseJSON) => call<{ token: string; wrap: string | null }>("POST", "/api/passkeys/login/verify", { response }, false),
  passkeyWrapPut: (id: string, wrap: string) => call<{ ok: true }>("PUT", `/api/passkeys/${encodeURIComponent(id)}/wrap`, { wrap }),
  googleRedeem: (code: string) => call<{ token: string; escrow: boolean }>("POST", "/api/google/redeem", { code }, false),
  googleStatus: () => call<GoogleStatus>("GET", "/api/google/status"),
  googleUnlink: () => call<GoogleStatus>("DELETE", "/api/google"),
  googleEscrowSet: (personalAuth: string, key: string) => call<GoogleStatus>("PUT", "/api/google/escrow", { personalAuth, key }),
  googleEscrowRemove: () => call<GoogleStatus>("DELETE", "/api/google/escrow"),
  googleEscrowGet: () => call<{ key: string }>("GET", "/api/google/escrow"),
  // ---------- share card (M11, F-30, F-31) ----------
  shares: () => call<ShareView[]>("GET", "/api/share"),
  shareRequest: (date: string) => call<ShareView>("POST", `/api/share/${date}/request`),
  shareDecide: (date: string, approve: boolean) => call<ShareView>("POST", `/api/share/${date}/decide`, { approve }),
  shareRevoke: (date: string) => call<ShareView>("POST", `/api/share/${date}/revoke`),
  shareExport: (date: string) => call<ShareView>("POST", `/api/share/${date}/export`),
  cardShares: () => call<CardShareView[]>("GET", "/api/cards"),
  cardRequest: (subject: string) => call<CardShareView>("POST", "/api/cards/request", { subject }),
  cardDecide: (subject: string, approve: boolean) => call<CardShareView>("POST", "/api/cards/decide", { subject, approve }),
  cardRevoke: (subject: string) => call<CardShareView>("POST", "/api/cards/revoke", { subject }),
  cardExport: (subject: string) => call<CardShareView>("POST", "/api/cards/export", { subject }),
  years: () => call<{ years: YearStats[] }>("GET", "/api/year"),
  months: () => call<{ months: MonthStats[] }>("GET", "/api/months"),
  // ---------- evaluation and reports (M10, F-64, F-62) ----------
  metrics: () => call<{ enabled: boolean }>("GET", "/api/metrics"),
  setMetrics: (enabled: boolean) => call<{ enabled: boolean }>("PUT", "/api/metrics", { enabled }),
  report: (questionId: string, reason: ReportReason) => call<{ ok: true }>("POST", "/api/report", { questionId, reason }),
  // ---------- reminder (M9, F-12) ----------
  reminder: () => call<ReminderView>("GET", "/api/reminder"),
  setReminder: (r: { enabled: boolean; time: string; timeZone: string; quiet: boolean }) => call<ReminderView>("PUT", "/api/reminder", r),
  pushSubscribe: (endpoint: string) => call<ReminderView>("PUT", "/api/push/subscription", { endpoint }),
  pushUnsubscribe: () => call<ReminderView>("DELETE", "/api/push/subscription"),
  unpair: (account = false) => call<void>("DELETE", account ? "/api/couple?account=1" : "/api/couple"),
  plus: () => call<PlusState>("GET", "/api/plus"),
  plusClaim: (claim: string) => call<{ ok: true }>("POST", "/api/plus/claim", { claim }),
  checkout: (plan: Plan, email: string) => call<{ licenseId: string; clientSecret: string; ref: string }>("POST", "/api/plus/checkout", { plan, email }),
  cancelPlus: (cancel: boolean) => call<PlusState>("POST", "/api/plus/cancel", { cancel }),
  playPurchase: (productId: string, purchaseToken: string) => call<PlusState>("POST", "/api/plus/play", { productId, purchaseToken }),
  fakePay: (ref: string) => call<PlusState>("POST", "/api/plus/fake-pay", { ref }),
  redeemGift: (code: string) => call<PlusState>("POST", "/api/plus/redeem", { code }),
  giftOffer: () => call<{ offer: GiftOffer | null }>("GET", "/api/gift/offer", undefined, false),
  giftCheckout: (plan: GiftPlan, email: string) =>
    call<{ id: string; secret: string; clientSecret: string; ref: string }>("POST", "/api/gift/checkout", { plan, email }, false),
  giftStatus: (id: string, secret: string) => call<GiftStatus>("POST", "/api/gift/status", { id, secret }, false),
  giftFakePay: (id: string, secret: string) => call<GiftStatus>("POST", "/api/gift/fake-pay", { id, secret }, false),
  exportMine: () => call<ServerExport>("GET", "/api/export"),
  vacation: () => call<{ plans: VacationPlanView[] }>("GET", "/api/vacation"),
  vacationCreate: (from: string, to: string) => call<VacationPlanView>("POST", "/api/vacation", { from, to }),
  vacationMine: (id: string, patch: VacationPatch) => call<VacationPlanView>("PUT", `/api/vacation/${encodeURIComponent(id)}/mine`, patch),
  vacationSubmit: (id: string, submitted: boolean) => call<VacationPlanView>("PUT", `/api/vacation/${encodeURIComponent(id)}/submit`, { submitted }),
  vacationMain: () => call<VacationPlanView>("POST", "/api/vacation/main", {}),
  vacationEvent: (id: string, e: VacationEvent) => call<VacationPlanView>("PUT", `/api/vacation/${encodeURIComponent(id)}/event`, e),
  vacationKind: (id: string, day: string, kind: DayKind | null) => call<VacationPlanView>("PUT", `/api/vacation/${encodeURIComponent(id)}/kind`, { day, kind }),
  preferences: () => call<PreferencesView>("GET", "/api/preferences"),
  preferencesUpdate: (body: { consent?: true; answers?: Record<string, PrefAnswer | null>; travel?: Travel | null }) => call<PreferencesView>("PUT", "/api/preferences", body),
  preferencesWithdraw: () => call<PreferencesView>("DELETE", "/api/preferences"),
  ideas: (id: string, day: string, round: number) =>
    call<IdeasView>("GET", `/api/vacation/${encodeURIComponent(id)}/ideas?day=${encodeURIComponent(day)}&round=${round}`),
  ideaVeto: (idea: string) => call<{ vetoed: string[] }>("PUT", "/api/ideas/veto", { idea }),
  ideaUnveto: (idea: string) => call<{ vetoed: string[] }>("DELETE", "/api/ideas/veto", { idea }),
  // M17b (F-97)
  coupleIdeas: () => call<CoupleIdeasView>("GET", "/api/ideas"),
  ideaLike: (idea: string, on: boolean) => call<CoupleIdeasView>(on ? "PUT" : "DELETE", "/api/ideas/like", { idea }),
  ownIdeaCreate: (data: OwnIdeaData) => call<CoupleIdeasView>("POST", "/api/ideas/own", data),
  ownIdeaUpdate: (id: string, data: OwnIdeaData) => call<CoupleIdeasView>("PUT", `/api/ideas/own/${encodeURIComponent(id)}`, data),
  ownIdeaDelete: (id: string) => call<CoupleIdeasView>("DELETE", `/api/ideas/own/${encodeURIComponent(id)}`),
  vacationBudget: (id: string, budget: BudgetData | null) => call<VacationPlanView>("PUT", `/api/vacation/${encodeURIComponent(id)}/budget`, { budget }),
  vacationReview: (id: string, day: string, review: ReviewData | null) => call<VacationPlanView>("PUT", `/api/vacation/${encodeURIComponent(id)}/review`, { day, review }),
  vacationDayIdea: (id: string, day: string, idea: string | null) => call<VacationPlanView>("PUT", `/api/vacation/${encodeURIComponent(id)}/day-idea`, { day, idea }),
  vacationRemove: (id: string) => call<{ ok: true }>("DELETE", `/api/vacation/${encodeURIComponent(id)}`),
  vaultGet: () => call<{ data: string | null; updatedAt: number | null; wrap: string | null }>("GET", "/api/vault"),
  vaultWrapPut: (wrap: string, personalAuth: string) => call<{ ok: true }>("PUT", "/api/vault/wrap", { wrap, personalAuth }),
  vaultPut: (data: string) => call<{ updatedAt: number }>("PUT", "/api/vault", { data }),
};

/**
 * Live signals over server-sent events, read with fetch so the token goes in a header,
 * never in the URL. Reconnects with backoff. Returns a function that stops listening.
 */
export function listen(onEvent: (event: string) => void): () => void {
  let stopped = false;
  let controller: AbortController | null = null;
  let delay = 1000;

  const run = async () => {
    while (!stopped) {
      const token = getToken();
      if (!token) return;
      controller = new AbortController();
      try {
        const res = await fetch("/api/events", { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal });
        if (res.status === 401) return;
        if (!res.ok || !res.body) throw new Error("events");
        delay = 1000;
        onEvent("connected");
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          let idx;
          while ((idx = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const m = /^event: (\w+)$/m.exec(block);
            if (m?.[1]) onEvent(m[1]);
          }
        }
      } catch {
        if (stopped) return;
      }
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 30_000);
    }
  };
  void run();
  return () => {
    stopped = true;
    controller?.abort();
  };
}
