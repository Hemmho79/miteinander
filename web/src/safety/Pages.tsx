// Safety and separation (M5): "Was wird geteilt?" (F-40), app lock (F-41), unpairing with the
// separation notice (F-42, F-90), account deletion (F-43), export (F-44), help page (F-45).
import type { PrefAnswers, Travel } from "../../../server/src/shared/preferences";
import type { OwnIdeaView } from "../../../server/src/shared/ideas";
import type { SoloPreferences } from "../prefs/usePreferences";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton } from "../components/ui";
import { navigate } from "../router";
import { useCouple } from "../couple/CoupleContext";
import { api, ApiFailure, type ServerExport } from "../couple/api";
import { useSolo } from "../solo/SoloContext";
import { questionById } from "../solo/questions";
import { AnswerText, useLang } from "../solo/ui";
import { questionText, type AnswerValue } from "../solo/logic";
import { useConfig, useNames } from "../config/useConfig";
import { useDescribeShared } from "../config/fields";
import { SHARED_FIELDS } from "../../../server/src/shared/config";
import { quickExit } from "./quickExit";
import { bioSupported, checkPin, disableBio, enableBio, hasBio, hasLock, LOCK_AFTER_MS, PIN_PATTERN, removeLock, setPin, unlockBio } from "./lock";
import { setNotice, useNotice } from "./notice";
import { wipeDevice } from "./wipe";
import { PrintSheet, profileLines } from "./PrintSheet";
import { useSupportEmail } from "../support/support";
import { getRecord } from "../solo/db";
import { soloViews, type SoloVacation } from "../vacation/solo";

// ---------- support contact (F-62) ----------

/** The operator's address when one is configured; the privacy policy is always linked. */
export function SupportCard() {
  const { t } = useTranslation();
  const email = useSupportEmail();
  return (
    <Card title={t("safety.help.supportTitle")} icon="✉️">
      {email ? (
        <>
          <p>
            {t("safety.help.supportMail")}{" "}
            <a href={`mailto:${email}`}>{email}</a>
          </p>
          <p>
            <a href={`mailto:${email}?subject=${encodeURIComponent(t("safety.help.feedbackSubject"))}`}>{t("safety.help.feedback")}</a>
          </p>
          <p className="muted">{t("safety.help.feedbackNote")}</p>
        </>
      ) : (
        <p>{t("safety.help.supportBody")}</p>
      )}
      <div className="actions">
        <LinkButton href="/privacy" label={t("pages.privacy")} secondary />
      </div>
    </Card>
  );
}

// ---------- Mehr: entry cards ----------

export function SafetyCard() {
  const { t } = useTranslation();
  const couple = useCouple().active;
  return (
    <Card title={t("safety.cardTitle")} icon="🛡️">
      <p>{t("safety.cardBody")}</p>
      <ul className="link-list">
        <li>
          <LinkButton href="/shared" label={t("pages.shared")} secondary />
        </li>
        <li>
          <LinkButton href="/export" label={t("pages.export")} secondary />
        </li>
        <li>
          <LinkButton href="/help" label={t("pages.help")} secondary />
        </li>
        {couple && (
          <li>
            <LinkButton href="/unpair" label={t("pages.unpair")} secondary />
          </li>
        )}
        <li>
          <LinkButton href="/delete" label={t("pages.delete")} secondary />
        </li>
      </ul>
    </Card>
  );
}

export function AppLockCard() {
  const { t } = useTranslation();
  const [on, setOn] = useState(hasLock);
  const [pin, setPinValue] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    setSaved(null);
    if (!on) {
      if (!PIN_PATTERN.test(pin)) return setError(t("safety.lock.pinInvalid"));
      if (pin !== repeat) return setError(t("safety.lock.pinMismatch"));
      setBusy(true);
      await setPin(pin);
      setOn(true);
      setSaved(t("safety.lock.enabled"));
    } else {
      setBusy(true);
      const r = await checkPin(pin);
      if (r !== "ok") {
        setBusy(false);
        return setError(r === "blocked" ? t("safety.lock.blocked") : t("safety.lock.wrong"));
      }
      removeLock();
      setOn(false);
      setSaved(t("safety.lock.disabled"));
    }
    setPinValue("");
    setRepeat("");
    setBusy(false);
  };

  return (
    <Card title={t("safety.lock.title")} icon="🔢" chip={on ? t("safety.lock.chipOn") : undefined}>
      <p>{on ? t("safety.lock.onBody") : t("safety.lock.offBody")}</p>
      <form
        className="answer-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <PinField id="lock-pin" label={on ? t("safety.lock.current") : t("safety.lock.newPin")} value={pin} onChange={setPinValue} />
        {!on && <PinField id="lock-repeat" label={t("safety.lock.repeat")} value={repeat} onChange={setRepeat} />}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        {saved && (
          <p className="muted" role="status">
            {saved}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-secondary" disabled={busy} aria-busy={busy || undefined}>
            {on ? t("safety.lock.turnOff") : t("safety.lock.turnOn")}
          </button>
        </div>
      </form>
      {on && <BioToggle />}
    </Card>
  );
}

/** Whether this device offers fingerprint or face; asked once. */
function useBioSupported(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let alive = true;
    void bioSupported().then((v) => alive && setOk(v));
    return () => {
      alive = false;
    };
  }, []);
  return ok;
}

/** M13: fingerprint or face as a second way to unlock; the PIN stays (F-41). */
function BioToggle() {
  const { t } = useTranslation();
  const supported = useBioSupported();
  const [on, setOn] = useState(hasBio);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  if (!supported) return <p className="muted">{t("safety.lock.bioUnavailable")}</p>;
  return (
    <div className="answer-form">
      <label className="check">
        <input
          type="checkbox"
          checked={on}
          disabled={busy}
          aria-describedby="lock-bio-hint"
          onChange={(e) => {
            setMsg(null);
            if (!e.target.checked) {
              disableBio();
              setOn(false);
              return setMsg({ text: t("safety.lock.bioOff"), error: false });
            }
            setBusy(true);
            enableBio().then(
              () => {
                setOn(true);
                setMsg({ text: t("safety.lock.bioOn"), error: false });
                setBusy(false);
              },
              () => {
                setMsg({ text: t("safety.lock.bioFailed"), error: true });
                setBusy(false);
              },
            );
          }}
        />
        <span>{t("safety.lock.bioLabel")}</span>
      </label>
      <p id="lock-bio-hint" className="muted">
        {t("safety.lock.bioHint")}
      </p>
      {msg && (
        <p className={msg.error ? "field-error" : "muted"} role={msg.error ? "alert" : "status"}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

function PinField(props: { id: string; label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="field">
      <label className="field-label" htmlFor={props.id}>
        {props.label}
      </label>
      <p className="muted field-hint" id={`${props.id}-hint`}>
        {t("safety.lock.pinHint")}
      </p>
      <input
        id={props.id}
        className="input input-pin"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={8}
        aria-describedby={`${props.id}-hint`}
        autoFocus={props.autoFocus}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value.replace(/\D/g, ""))}
      />
    </div>
  );
}

// ---------- app lock screen ----------

/** Shows only the lock screen while locked: no content of the app is in the page (F-41). */
export function LockGate(props: { children: ReactNode }) {
  const [locked, setLocked] = useState(hasLock);
  useEffect(() => {
    let hiddenAt = 0;
    const on = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && hasLock() && Date.now() - hiddenAt >= LOCK_AFTER_MS) setLocked(true);
    };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return locked ? <LockScreen onUnlock={() => setLocked(false)} /> : <>{props.children}</>;
}

function LockScreen(props: { onUnlock: () => void }) {
  const { t } = useTranslation();
  const [pin, setPinValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);
  const [busy, setBusy] = useState(false);
  const bio = hasBio();
  useEffect(() => {
    document.title = t("safety.lock.screenTitle");
  }, [t]);
  const tryBio = () => {
    setError(null);
    setBusy(true);
    unlockBio().then(
      (ok) => {
        setBusy(false);
        if (ok) props.onUnlock();
        else setError(t("safety.lock.bioWrong"));
      },
      () => {
        setBusy(false);
        setError(t("safety.lock.bioWrong"));
      },
    );
  };
  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <span className="wordmark" aria-hidden="true">
            <span className="wordmark-accent">mit</span>einander
          </span>
          <QuickExitButton />
        </div>
      </header>
      <main id="main" className="main">
        <div className="page page-dialog">
          <h1 className="page-title">{t("safety.lock.screenTitle")}</h1>
          <div className="grid grid-single">
            <Card title={bio ? t("safety.lock.enterTitleBio") : t("safety.lock.enterTitle")} icon="🔒">
              {bio && (
                <>
                  <div className="actions">
                    <button type="button" className="button-primary" disabled={busy} aria-busy={busy || undefined} onClick={tryBio}>
                      {t("safety.lock.bioUnlock")}
                    </button>
                  </div>
                  <p className="muted">{t("safety.lock.orPin")}</p>
                </>
              )}
              <form
                className="answer-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  setBusy(true);
                  void checkPin(pin).then((r) => {
                    setBusy(false);
                    setPinValue("");
                    if (r === "ok") props.onUnlock();
                    else setError(r === "blocked" ? t("safety.lock.blocked") : t("safety.lock.wrong"));
                  });
                }}
              >
                <PinField id="unlock-pin" label={t("safety.lock.pinLabel")} value={pin} onChange={setPinValue} autoFocus />
                {error && (
                  <p className="field-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="actions">
                  <button type="submit" className={bio ? "button-secondary" : "button-primary"} disabled={busy || pin.length < 4} aria-busy={busy || undefined}>
                    {t("safety.lock.unlock")}
                  </button>
                  <button type="button" className="button-text" aria-expanded={forgot} onClick={() => setForgot((f) => !f)}>
                    {t("safety.lock.forgot")}
                  </button>
                </div>
              </form>
              {forgot && (
                <div className="notice-box">
                  <p>{t("safety.lock.forgotBody")}</p>
                  <div className="actions">
                    <button
                      type="button"
                      className="button-danger"
                      onClick={() => {
                        void wipeDevice().then(() => location.replace("/"));
                      }}
                    >
                      {t("safety.lock.forgotWipe")}
                    </button>
                  </div>
                </div>
              )}
            </Card>
          </div>
        </div>
      </main>
    </>
  );
}

// ---------- quick exit ----------

export function QuickExitButton() {
  const { t } = useTranslation();
  return (
    <button type="button" className="quick-exit" aria-label={t("safety.exit.aria")} onClick={quickExit}>
      <span aria-hidden="true">🚪</span> {t("safety.exit.button")}
    </button>
  );
}

// ---------- notice after a separation ----------

export function SeparationNotice() {
  const { t } = useTranslation();
  const notice = useNotice();
  if (!notice) return null;
  return (
    <div className="separation-notice">
      <Card title={t(`safety.notice.${notice}Title`)} icon="🕊️">
        <p role="status">{t(`safety.notice.${notice}Body`)}</p>
        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => setNotice(null)}>
            {t("safety.notice.ok")}
          </button>
        </div>
      </Card>
    </div>
  );
}

// ---------- "Was wird geteilt?" (F-40, E-02) ----------

export function SharedPage() {
  const { t } = useTranslation();
  const couple = useCouple();
  const cfg = useConfig();
  const names = useNames();
  const describe = useDescribeShared();
  const mic = useMicPermission();
  const view = couple.active ? cfg.view : null;

  const profileLinesList = view ? profileLines(t, view.me.name, view.me.profile) : [];
  const sharedLines = view
    ? SHARED_FIELDS.filter((f) => view.shared[f] !== undefined).map((f) => describe(f, view.shared[f] as never))
    : [];

  return (
    <div className="grid grid-single">
      {!couple.active ? (
        <Card title={t("safety.shared.soloTitle")} icon="🧘">
          <p>{t("safety.shared.soloBody")}</p>
        </Card>
      ) : (
        <Card title={t("safety.shared.partnerSees", { name: names.partner || t("couple.partnerFallback") })} icon="👀">
          <ul className="check-list">
            {profileLinesList.map((l) => (
              <li key={l}>{l}</li>
            ))}
            <li>{t("safety.shared.answers")}</li>
            <li>{t("safety.shared.answeredToday")}</li>
            <li>{t("safety.shared.reactions")}</li>
            <li>{t("safety.shared.share")}</li>
            <li>{sharedLines.length ? t("safety.shared.sharedValues", { list: sharedLines.join(" · ") }) : t("safety.shared.sharedNone")}</li>
            <li>{t("safety.shared.done")}</li>
            <li>{t("safety.shared.vacation")}</li>
            <li>{t("safety.shared.preferences")}</li>
            <li>{t("safety.shared.ideas")}</li>
            <li>{t("safety.shared.budget")}</li>
            <li>{t("safety.shared.reviews")}</li>
          </ul>
        </Card>
      )}
      <Card title={t("safety.shared.onlyYouTitle")} icon="🔐">
        <ul className="check-list">
          {couple.active && <li>{t("safety.shared.topics")}</li>}
          {couple.active && <li>{t("safety.shared.hidePetName")}</li>}
          {couple.active && <li>{t("safety.shared.personal")}</li>}
          {couple.active && <li>{t("safety.shared.vacationQuota")}</li>}
          {couple.active && <li>{t("safety.shared.ideaLikes")}</li>}
          {couple.active && <li>{t("safety.shared.budgetPrivate")}</li>}
          <li>{t("safety.shared.prefRegion")}</li>
          <li>{t("safety.shared.traditions")}</li>
          {couple.active && <li>{t("safety.shared.google")}</li>}
          {couple.active && <li>{t("safety.shared.reminder")}</li>}
          {couple.active && <li>{t("safety.shared.metrics")}</li>}
          <li>{t("safety.shared.solo")}</li>
          <li>{t("safety.shared.lock")}</li>
          <li>{t("safety.shared.settings")}</li>
        </ul>
      </Card>
      <Card title={t("safety.shared.neverTitle")} icon="🚫">
        <ul className="check-list">
          <li>{t("safety.shared.neverLocation")}</li>
          <li>{t("safety.shared.neverContacts")}</li>
          <li>{t("safety.shared.neverMessages")}</li>
          <li>{t("safety.shared.neverTracking")}</li>
          <li>{t("safety.shared.neverDevices")}</li>
        </ul>
      </Card>
      <Card title={t("safety.shared.permissionsTitle")} icon="🎙️">
        <dl className="facts">
          <dt>{t("safety.shared.mic")}</dt>
          <dd>{t(`safety.shared.mic_${mic}`)}</dd>
        </dl>
        <p className="muted">{t("safety.shared.micNote")}</p>
        {couple.active && <p className="muted">{t("safety.shared.server")}</p>}
      </Card>
    </div>
  );
}

function useMicPermission(): "granted" | "denied" | "prompt" | "unknown" {
  const [state, setState] = useState<"granted" | "denied" | "prompt" | "unknown">("unknown");
  useEffect(() => {
    let status: PermissionStatus | null = null;
    const update = () => status && setState(status.state);
    navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((s) => {
        status = s;
        update();
        s.addEventListener("change", update);
      })
      .catch(() => setState("unknown"));
    return () => status?.removeEventListener("change", update);
  }, []);
  return state;
}

// ---------- export (F-44) ----------

interface ExportData {
  app: "miteinander";
  exportedAt: string;
  couple: ServerExport | null;
  solo: { date: string; questionId: string; question: string; answer: AnswerValue; voice?: { mime: string; durationMs: number; base64: string } }[];
  /** Solo vacation plans: own settings, quota, wishes and the plan (not the test partner's wishes). */
  soloVacation: { from: string; to: string; settings: unknown; quota: unknown; wishes: string[]; confirmed: string[] | null; kinds?: { day: string; kind: string; idea?: string }[]; budget?: unknown; reviews?: unknown }[];
  /** M16: own preferences in the solo mode (not the test partner's). */
  soloPreferences: PrefAnswers | null;
  /** M17a: own travel modes and hidden ideas in the solo mode. */
  soloTravel: Travel | null;
  soloIdeaVetoes: string[];
  /** M17b: own hearts and own ideas in the solo mode. */
  soloIdeaLikes: string[];
  soloOwnIdeas: OwnIdeaView[];
  /** M27: private gift ideas, only on this device and in the personal vault. */
  giftIdeas: string[];
}

const blobToBase64 = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

function useCollect() {
  const couple = useCouple();
  const solo = useSolo();
  const lang = useLang();
  return async (withVoice: boolean): Promise<ExportData> => {
    const server = couple.active ? await api.exportMine() : null;
    if (server && !withVoice) server.voiceNotes = [];
    const own = solo.days.filter((d) => d.mine);
    const vacation = couple.active ? null : await getRecord<SoloVacation>("vacation").catch(() => undefined);
    const prefs = couple.active ? null : await getRecord<SoloPreferences>("preferences").catch(() => undefined);
    return {
      soloPreferences: prefs?.consent ? prefs.mine : null,
      soloTravel: prefs?.consent ? (prefs.travel ?? null) : null,
      soloIdeaVetoes: couple.active ? [] : ((await getRecord<string[]>("ideaVetoes").catch(() => undefined)) ?? []),
      soloIdeaLikes: couple.active ? [] : ((await getRecord<string[]>("ideaLikes").catch(() => undefined)) ?? []),
      giftIdeas: ((await getRecord<{ text: string }[]>("giftIdeas").catch(() => undefined)) ?? []).map((g) => g.text),
      soloOwnIdeas: couple.active ? [] : ((await getRecord<OwnIdeaView[]>("ownIdeas").catch(() => undefined)) ?? []),
      soloVacation: (vacation ? soloViews(vacation) : []).map((p) => ({ from: p.from, to: p.to, settings: p.me.settings, quota: p.me.quota, wishes: p.me.wishes, confirmed: p.matches.length ? p.matches : null, kinds: p.kinds.map((k) => ({ day: k.day, kind: k.kind, ...(k.idea ? { idea: k.idea.id } : {}) })), budget: p.budget.mine, reviews: p.reviews.filter((r) => r.mine).map((r) => ({ day: r.day, mine: r.mine })) })),
      app: "miteinander",
      exportedAt: new Date().toISOString(),
      couple: server,
      // Only own answers: the test partner's answers are generated, not someone's content.
      solo: await Promise.all(
        own.map(async (d) => ({
          date: d.date,
          questionId: d.questionId,
          question: questionById(d.questionId)?.[lang].text ?? "",
          answer: d.mine!,
          ...(withVoice && d.myVoice ? { voice: { mime: d.myVoice.mime, durationMs: d.myVoice.durationMs, base64: await blobToBase64(d.myVoice.blob) } } : {}),
        })),
      ),
    };
  };
}

export function ExportPage() {
  const { t, i18n } = useTranslation();
  const collect = useCollect();
  const lang = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [print, setPrint] = useState<ExportData | null>(null);

  useEffect(() => {
    if (!print) return;
    const after = () => setPrint(null);
    window.addEventListener("afterprint", after, { once: true });
    window.print();
    return () => window.removeEventListener("afterprint", after);
  }, [print]);

  const run = async (kind: "json" | "pdf") => {
    setBusy(true);
    setError(null);
    try {
      const data = await collect(kind === "json");
      if (kind === "pdf") setPrint(data);
      else {
        // Question texts make the file readable without the app.
        if (data.couple) for (const a of data.couple.answers) {
          const q = questionById(a.questionId);
          (a as typeof a & { question?: string }).question = q ? questionText(q, lang, a.variant) : "";
        }
        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `miteinander-export-${data.exportedAt.slice(0, 10)}.json`;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    } catch (e) {
      setError(e instanceof ApiFailure && e.code === "network" ? t("safety.export.network") : t("safety.export.failed"));
    }
    setBusy(false);
  };

  const fmt = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long", year: "numeric" });
  const day = (d: string) => fmt.format(new Date(`${d}T12:00:00`));
  return (
    <>
      <div className="grid grid-single no-print">
        <Card title={t("safety.export.title")} icon="📦">
          <p>{t("safety.export.body")}</p>
          <ul className="check-list">
            <li>{t("safety.export.contains")}</li>
            <li>{t("safety.export.notContains")}</li>
          </ul>
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="button-primary" disabled={busy} aria-busy={busy || undefined} onClick={() => void run("json")}>
              {t("safety.export.json")}
            </button>
            <button type="button" className="button-secondary" disabled={busy} onClick={() => void run("pdf")}>
              {t("safety.export.pdf")}
            </button>
          </div>
          <p className="muted">{t("safety.export.pdfHint")}</p>
        </Card>
      </div>
      {print && <PrintSheet data={print} />}
    </>
  );
}

// ---------- unpairing (F-42, F-90) ----------

/** The separation with its notice. `short` is the quick separation of the help page (F-90). */
function UnpairBox(props: { short?: boolean }) {
  const { t } = useTranslation();
  const couple = useCouple();
  const names = useNames();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirm) confirmRef.current?.focus();
  }, [confirm]);
  const go = () => {
    setBusy(true);
    setError(null);
    couple.unpair().then(
      () => navigate("/"),
      () => {
        setBusy(false);
        setError(t("safety.unpair.failed"));
      },
    );
  };
  return (
    <div className="separation">
      {!props.short && (
        <>
          <p className="separation-lead">{t("safety.unpair.notice")}</p>
          <ul className="check-list">
            <li>{t("safety.unpair.deletesAnswers")}</li>
            <li>{t("safety.unpair.deletesProfile")}</li>
            <li>{t("safety.unpair.deletesLock")}</li>
            <li>{t("safety.unpair.keeps")}</li>
          </ul>
          <p>{t("safety.unpair.noConsent", { name: names.partner || t("couple.partnerFallback") })}</p>
          <div className="actions">
            <LinkButton href="/export" label={t("safety.unpair.exportFirst")} secondary />
          </div>
        </>
      )}
      {props.short && <p className="separation-lead">{t("safety.unpair.shortNotice")}</p>}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {!confirm ? (
        <div className="actions">
          <button type="button" className="button-danger" onClick={() => setConfirm(true)}>
            {props.short ? t("safety.unpair.quickButton") : t("safety.unpair.button")}
          </button>
        </div>
      ) : (
        <div className="confirm-box" role="group" aria-label={t("safety.unpair.confirmLabel")}>
          <p>{t("safety.unpair.confirmBody")}</p>
          <div className="actions">
            <button ref={confirmRef} type="button" className="button-danger" disabled={busy} aria-busy={busy || undefined} onClick={go}>
              {t("safety.unpair.confirm")}
            </button>
            <button type="button" className="button-secondary" onClick={() => setConfirm(false)}>
              {t("solo.cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function UnpairPage() {
  const { t } = useTranslation();
  const couple = useCouple();
  return (
    <div className="grid grid-single">
      {couple.active ? (
        <Card title={t("safety.unpair.title")} icon="💔">
          <UnpairBox />
        </Card>
      ) : (
        <Card title={t("safety.unpair.title")} icon="🧘">
          <p>{t("safety.unpair.notPaired")}</p>
        </Card>
      )}
    </div>
  );
}

// ---------- account deletion (F-43) ----------

export function DeletePage() {
  const { t } = useTranslation();
  const couple = useCouple();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      if (couple.active) {
        try {
          // account=1: the server also ends a subscription this person pays (F-43).
          await api.unpair(true);
        } catch (e) {
          if (!(e instanceof ApiFailure && e.code === "unauthorized")) throw e;
        }
      }
      await wipeDevice();
      location.replace("/");
    } catch {
      setBusy(false);
      setError(t("safety.delete.failed"));
    }
  };
  return (
    <div className="grid grid-single">
      <Card title={t("safety.delete.title")} icon="🗑️">
        <p className="separation-lead">{couple.active ? t("safety.delete.bodyCouple") : t("safety.delete.bodySolo")}</p>
        <ul className="check-list">
          <li>{t("safety.delete.device")}</li>
          {couple.active && <li>{t("safety.delete.server")}</li>}
          <li>{t("safety.delete.backups")}</li>
        </ul>
        <div className="actions">
          <LinkButton href="/export" label={t("safety.unpair.exportFirst")} secondary />
        </div>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        {!confirm ? (
          <div className="actions">
            <button type="button" className="button-danger" onClick={() => setConfirm(true)}>
              {t("safety.delete.button")}
            </button>
          </div>
        ) : (
          <div className="confirm-box" role="group" aria-label={t("safety.delete.confirmLabel")}>
            <p>{t("safety.delete.confirmBody")}</p>
            <div className="actions">
              <button type="button" className="button-danger" autoFocus disabled={busy} aria-busy={busy || undefined} onClick={() => void go()}>
                {t("safety.delete.confirm")}
              </button>
              <button type="button" className="button-secondary" onClick={() => setConfirm(false)}>
                {t("solo.cancel")}
              </button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------- help page (F-45, E-03) ----------

/** The urgent numbers; also shown directly when someone reports violence (F-62). */
export function HelpNumbers() {
  const { t } = useTranslation();
  return (
    <ul className="help-numbers">
      <li>
        <a href="tel:110">
          <strong>110</strong> {t("safety.help.police")}
        </a>
      </li>
      <li>
        <a href="tel:112">
          <strong>112</strong> {t("safety.help.emergency")}
        </a>
      </li>
      <li>
        <a href="tel:116016">
          <strong>116 016</strong> {t("safety.help.hotline")}
        </a>
      </li>
    </ul>
  );
}

export function HelpPage() {
  const { t } = useTranslation();
  const couple = useCouple();
  return (
    <div className="grid grid-single">
      <Card title={t("safety.help.urgentTitle")} icon="📞" chip={t("safety.help.draftChip")}>
        <HelpNumbers />
        <p className="muted">{t("safety.help.draftNote")}</p>
      </Card>
      <Card title={t("safety.help.exitTitle")} icon="🚪">
        <p>{t("safety.help.exitBody")}</p>
        <div className="actions">
          <QuickExitButton />
        </div>
      </Card>
      {couple.active && (
        <Card title={t("safety.help.quickTitle")} icon="✂️">
          <UnpairBox short />
        </Card>
      )}
      <Card title={t("safety.help.guideTitle")} icon="🧭">
        <ol className="guide-list">
          <li>{t("safety.help.guide1")}</li>
          <li>{t("safety.help.guide2")}</li>
          <li>{t("safety.help.guide3")}</li>
          <li>{t("safety.help.guide4")}</li>
        </ol>
      </Card>
      <Card title={t("safety.help.dataTitle")} icon="🛡️">
        <ul className="link-list">
          <li>
            <LinkButton href="/shared" label={t("pages.shared")} secondary />
          </li>
          <li>
            <LinkButton href="/export" label={t("pages.export")} secondary />
          </li>
          {couple.active && (
            <li>
              <LinkButton href="/unpair" label={t("pages.unpair")} secondary />
            </li>
          )}
          <li>
            <LinkButton href="/delete" label={t("pages.delete")} secondary />
          </li>
        </ul>
      </Card>
      <SupportCard />
    </div>
  );
}
