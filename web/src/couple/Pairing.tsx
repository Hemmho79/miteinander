// Pairing without an account (F-02, F-07): create, accept an invitation, or sign in on a new device (E-10).
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { GoogleSignInCard } from "./Google";
import { PasskeySignInCard } from "./Passkey";
import { useBetaFull } from "../support/support";
import { Card } from "../components/ui";
import { ApiFailure, api, type ApiError } from "./api";
import { useCouple } from "./CoupleContext";
import { newPersonalPassphrase, normalize, personalAuth, wordCount } from "./personal";
import { offerPersonal } from "./vault";
import { questionText, type AnswerValue } from "../solo/logic";
import { questionById } from "../solo/questions";
import { AnswerForm, AnswerText, useLang } from "../solo/ui";

export type PairStep = "choose" | "create" | "join" | "recover";

export function useErrorText() {
  const { t } = useTranslation();
  return (e: unknown) => t(`couple.error.${e instanceof ApiFailure ? e.code : ("network" satisfies ApiError)}`);
}

function timeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Link that carries the passphrase behind "#", so it never reaches a server log. */
export function inviteLink(words: string[]): string {
  return `${location.origin}/join#${words.join("-")}`;
}

let takenFromUrl = "";
/** Reads the passphrase from a /join#… link and removes it from the address bar and history. */
export function takeInviteFromUrl(): string {
  if (location.pathname.replace(/\/+$/, "") === "/join" && location.hash.length > 1) {
    takenFromUrl = normalize(decodeURIComponent(location.hash.slice(1)));
    history.replaceState(null, "", "/join");
  }
  return takenFromUrl;
}

export function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
  hint?: string;
  maxLength?: number;
  multiline?: boolean;
  autoComplete?: string;
}) {
  const id = useId();
  const describedBy = [props.hint ? `${id}-hint` : "", props.error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  const common = {
    id,
    value: props.value,
    maxLength: props.maxLength,
    autoComplete: props.autoComplete ?? "off",
    "aria-invalid": props.error ? true : undefined,
    "aria-describedby": describedBy,
    onChange: (e: { target: { value: string } }) => props.onChange(e.target.value),
  };
  return (
    <>
      <label className="field-label" htmlFor={id}>
        {props.label}
      </label>
      {props.hint && (
        <p id={`${id}-hint`} className="muted field-hint">
          {props.hint}
        </p>
      )}
      {props.multiline ? (
        <textarea className="textarea" rows={2} autoCapitalize="none" spellCheck={false} {...common} />
      ) : (
        <input className="input" {...common} />
      )}
      {props.error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {props.error}
        </p>
      )}
    </>
  );
}

function SubmitRow(props: { busy: boolean; label: string; onBack?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="actions">
      <button type="submit" className="button-primary" disabled={props.busy} aria-busy={props.busy || undefined}>
        {props.busy ? t("couple.busy") : props.label}
      </button>
      {props.onBack && (
        <button type="button" className="button-secondary" onClick={props.onBack}>
          {t("onboarding.back")}
        </button>
      )}
    </div>
  );
}

export function WordList(props: { words: string[]; label: string }) {
  return (
    <ol className="word-list" aria-label={props.label}>
      {props.words.map((w, i) => (
        <li key={i}>
          <span className="word-index" aria-hidden="true">
            {i + 1}
          </span>
          {w}
        </li>
      ))}
    </ol>
  );
}

/** Shows the personal passphrase once and asks for confirmation that it was written down. */
function PersonalPassphrase(props: { words: string[]; onDone: () => void }) {
  const { t } = useTranslation();
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState(false);
  return (
    <Card title={t("couple.personalTitle")} icon="🔐">
      <p>{t("couple.personalBody")}</p>
      <WordList words={props.words} label={t("couple.personalTitle")} />
      <p className="muted">{t("couple.personalHint")}</p>
      <form
        className="answer-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!checked) return setError(true);
          props.onDone();
        }}
      >
        <label className="check">
          <input
            type="checkbox"
            checked={checked}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "personal-error" : undefined}
            onChange={(e) => {
              setChecked(e.target.checked);
              setError(false);
            }}
          />
          <span>{t("couple.personalConfirm")}</span>
        </label>
        {error && (
          <p id="personal-error" className="field-error" role="alert">
            {t("couple.personalError")}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-primary">
            {t("onboarding.continue")}
          </button>
        </div>
      </form>
    </Card>
  );
}

function Frame(props: { title: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [props.title]);
  return (
    <>
      <h1 className="page-title" ref={heading} tabIndex={-1}>
        {props.title}
      </h1>
      <div className="grid grid-single">{props.children}</div>
    </>
  );
}

function CreateFlow(props: { onBack: () => void }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const { signIn } = useCouple();
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ token: string; personal: string[]; invite: { passphrase: string[]; expiresAt: number } } | null>(null);
  const full = useBetaFull();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setNameError(t("couple.nameError"));
    setBusy(true);
    setError(null);
    try {
      const personal = await newPersonalPassphrase();
      const r = await api.create(name.trim(), timeZone(), await personalAuth(personal.join(" ")));
      setDone({ token: r.token, personal, invite: { passphrase: r.passphrase, expiresAt: r.expiresAt } });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Frame title={t("couple.personalStepTitle")}>
        <PersonalPassphrase
          words={done.personal}
          onDone={() => {
            offerPersonal(done.personal.join(" "));
            void signIn(done.token, done.invite);
          }}
        />
      </Frame>
    );
  }
  return (
    <Frame title={t("couple.createTitle")}>
      {full && (
        <div className="notice-box" role="status">
          <p>{t("couple.betaFull")}</p>
        </div>
      )}
      <Card title={t("couple.nameTitle")} icon="🙂">
        <p>{t("couple.createBody")}</p>
        <form className="answer-form" noValidate onSubmit={submit}>
          <Field
            label={t("couple.nameLabel")}
            hint={t("couple.nameHint")}
            value={name}
            maxLength={40}
            autoComplete="given-name"
            error={nameError}
            onChange={(v) => {
              setName(v);
              setNameError(null);
            }}
          />
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <SubmitRow busy={busy} label={t("couple.createSubmit")} onBack={props.onBack} />
        </form>
      </Card>
    </Frame>
  );
}

function JoinFlow(props: { onBack: () => void; initial: string }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const { signIn } = useCouple();
  const [phrase, setPhrase] = useState(props.initial);
  const [preview, setPreview] = useState<JoinPreview | null>(null);
  const [name, setName] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ token: string; personal: string[]; stale: boolean } | null>(null);
  // F-94: an answer to the couple's question of today, kept in memory until the join (A-02).
  const [first, setFirst] = useState<AnswerValue | null>(null);

  async function check(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    if (wordCount(phrase) !== 6) return setFieldError(t("couple.phraseError"));
    setBusy(true);
    setError(null);
    try {
      setPreview(await api.preview(normalize(phrase)));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  // A link already carries the passphrase: go straight to the confirmation.
  const auto = useRef(Boolean(props.initial));
  useEffect(() => {
    if (auto.current) {
      auto.current = false;
      void check();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function join(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setFieldError(t("couple.nameError"));
    setBusy(true);
    setError(null);
    try {
      const personal = await newPersonalPassphrase();
      const today = preview?.today;
      const r = await api.join(
        normalize(phrase),
        name.trim(),
        await personalAuth(personal.join(" ")),
        first && today ? { date: today.date, questionId: today.questionId, value: first } : undefined,
      );
      setDone({ token: r.token, personal, stale: r.first === "stale" });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Frame title={t("couple.personalStepTitle")}>
        {done.stale && (
          <p role="status" className="first-stale">
            {t("couple.first.stale")}
          </p>
        )}
        <PersonalPassphrase
          words={done.personal}
          onDone={() => {
            offerPersonal(done.personal.join(" "));
            void signIn(done.token);
          }}
        />
      </Frame>
    );
  }

  if (preview) {
    return (
      <Frame title={t("couple.confirmTitle", { name: preview.creatorName })}>
        <FirstQuestion preview={preview} value={first} onChange={setFirst} />
        <Card title={t("couple.nameTitle")} icon="💞">
          <p>{t("couple.confirmBody", { name: preview.creatorName })}</p>
          <form className="answer-form" noValidate onSubmit={join}>
            <Field
              label={t("couple.nameLabel")}
              hint={t("couple.nameHint")}
              value={name}
              maxLength={40}
              autoComplete="given-name"
              error={fieldError}
              onChange={(v) => {
                setName(v);
                setFieldError(null);
              }}
            />
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <SubmitRow
              busy={busy}
              label={t("couple.joinSubmit")}
              onBack={() => {
                setPreview(null);
                setFirst(null);
                setError(null);
              }}
            />
          </form>
        </Card>
      </Frame>
    );
  }

  return (
    <Frame title={t("couple.joinTitle")}>
      <Card title={t("couple.phraseTitle")} icon="🔑">
        <p>{t("couple.joinBody")}</p>
        <form className="answer-form" noValidate onSubmit={check}>
          <Field
            label={t("couple.phraseLabel")}
            hint={t("couple.phraseHint")}
            value={phrase}
            multiline
            error={fieldError}
            onChange={(v) => {
              setPhrase(v);
              setFieldError(null);
            }}
          />
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <SubmitRow busy={busy} label={t("couple.checkSubmit")} onBack={props.onBack} />
        </form>
      </Card>
    </Frame>
  );
}

type JoinPreview = Awaited<ReturnType<typeof api.preview>>;

/**
 * F-94: the invited person may answer the couple's question of today before joining. The answer
 * stays in memory on this device and goes to the server only with the join; the other person sees
 * it once both answered (A-02). Optional: joining works without it.
 */
function FirstQuestion(props: { preview: JoinPreview; value: AnswerValue | null; onChange: (v: AnswerValue | null) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [editing, setEditing] = useState(false);
  const today = props.preview.today;
  const q = today ? questionById(today.questionId) : undefined;
  if (!today || !q) return null;
  const name = props.preview.creatorName;
  return (
    <Card title={t("couple.first.title")} icon="💭" chip={t("couple.first.chip")}>
      <p className="question-hero">{questionText(q, lang, today.variant)}</p>
      {q.status !== "approved" && <p className="draft-note">{t("solo.draftNote")}</p>}
      <p className="muted">{t("couple.first.body", { name })}</p>
      {props.value && !editing ? (
        <>
          <p role="status">{t("couple.first.ready", { name })}</p>
          <p className="first-answer">
            <AnswerText q={q} value={props.value} />
          </p>
          <div className="actions">
            <button type="button" className="button-text" onClick={() => setEditing(true)}>
              {t("couple.first.change")}
            </button>
            <button type="button" className="button-text" onClick={() => props.onChange(null)}>
              {t("couple.first.remove")}
            </button>
          </div>
        </>
      ) : (
        <AnswerForm
          key={String(editing)}
          q={q}
          initial={props.value ?? undefined}
          onSubmit={(v) => {
            props.onChange(v);
            setEditing(false);
          }}
          onCancel={editing ? () => setEditing(false) : undefined}
        />
      )}
    </Card>
  );
}

function RecoverFlow(props: { onBack: () => void }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const { signIn } = useCouple();
  const [personal, setPersonal] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const invalid = wordCount(personal) === 6 ? undefined : t("couple.phraseError");
    setFieldError(invalid);
    setError(null);
    if (invalid) return;
    setBusy(true);
    try {
      // M21: the personal passphrase alone is enough; the shared one is not needed any more.
      const r = await api.recover(await personalAuth(personal));
      offerPersonal(personal);
      await signIn(r.token);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Frame title={t("couple.recoverTitle")}>
      <PasskeySignInCard />
      <Card title={t("couple.recoverCardTitle")} icon="📱">
        <p>{t("couple.recoverBody")}</p>
        <form className="answer-form" noValidate onSubmit={submit}>
          <Field label={t("couple.personalLabel")} value={personal} multiline error={fieldError} onChange={setPersonal} />
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <SubmitRow busy={busy} label={t("couple.recoverSubmit")} onBack={props.onBack} />
        </form>
      </Card>
      <GoogleSignInCard />
    </Frame>
  );
}

/** Entry point from onboarding: choose how to pair, then the matching flow. */
export function Pairing(props: { initialPhrase: string; onBack: () => void }) {
  const { t } = useTranslation();
  const [step, setStep] = useState<PairStep>(props.initialPhrase ? "join" : "choose");
  const [linkPhrase, setLinkPhrase] = useState(props.initialPhrase);
  const back = () => {
    setLinkPhrase("");
    setStep("choose");
  };

  if (step === "create") return <CreateFlow onBack={back} />;
  if (step === "join") return <JoinFlow onBack={back} initial={linkPhrase} />;
  if (step === "recover") return <RecoverFlow onBack={back} />;
  return (
    <>
      <Frame title={t("couple.chooseTitle")}>
        <div className="grid">
          <ChoiceCard icon="✨" title={t("couple.createTitle")} body={t("couple.createChoiceBody")} onClick={() => setStep("create")} />
          <ChoiceCard icon="🔑" title={t("couple.joinTitle")} body={t("couple.joinChoiceBody")} onClick={() => setStep("join")} />
          <ChoiceCard icon="📱" title={t("couple.recoverTitle")} body={t("couple.recoverChoiceBody")} onClick={() => setStep("recover")} />
        </div>
        <div className="actions">
          <button type="button" className="button-secondary" onClick={props.onBack}>
            {t("onboarding.back")}
          </button>
        </div>
      </Frame>
    </>
  );
}

function ChoiceCard(props: { icon: string; title: string; body: string; onClick: () => void }) {
  return (
    <button type="button" className="choice-card" onClick={props.onClick}>
      <span className="card-icon" aria-hidden="true">
        {props.icon}
      </span>
      <span className="choice-card-title">{props.title}</span>
      <span className="choice-card-body">{props.body}</span>
    </button>
  );
}

/** QR code as inline SVG, rendered on the device (no external service). */
function QrCode(props: { text: string; label: string }) {
  const [path, setPath] = useState<{ d: string; size: number } | null>(null);
  useEffect(() => {
    let alive = true;
    void import("qrcode").then((QR) => {
      const qr = QR.create(props.text, { errorCorrectionLevel: "M" });
      const n = qr.modules.size;
      let d = "";
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.modules.get(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
      if (alive) setPath({ d, size: n + 8 });
    });
    return () => {
      alive = false;
    };
  }, [props.text]);
  if (!path) return <div className="qr qr-placeholder" />;
  return (
    <svg className="qr" viewBox={`0 0 ${path.size} ${path.size}`} role="img" aria-label={props.label} shapeRendering="crispEdges">
      <rect width={path.size} height={path.size} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  );
}

/** Waiting for the partner: shows the invitation (words, link, QR) or offers a new one. */
export function InviteCard() {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const { me, invite, renew } = useCouple();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const current = invite && invite.expiresAt > now ? invite : null;
  const expired = !current && (me?.inviteExpiresAt ?? 0) <= now;
  const fmt = new Intl.DateTimeFormat(i18n.language, { weekday: "short", hour: "2-digit", minute: "2-digit" });

  async function newInvite() {
    setBusy(true);
    setError(null);
    try {
      await renew();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-single">
      <Card title={t("couple.inviteTitle")} icon="💌" chip={t("couple.waitingChip")}>
        {current ? (
          <>
            <p>{t("couple.inviteBody")}</p>
            <WordList words={current.passphrase} label={t("couple.phraseTitle")} />
            <div className="invite-share">
              <QrCode text={inviteLink(current.passphrase)} label={t("couple.qrLabel")} />
              <div className="invite-link">
                <p className="field-label">{t("couple.linkLabel")}</p>
                <p className="link-text">{inviteLink(current.passphrase)}</p>
                <div className="actions">
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => {
                      void navigator.clipboard
                        ?.writeText(inviteLink(current.passphrase))
                        .then(() => setCopied(true))
                        .catch(() => setCopied(false));
                    }}
                  >
                    {t("couple.copyLink")}
                  </button>
                </div>
                <p className="muted" role="status">
                  {copied ? t("couple.copied") : ""}
                </p>
              </div>
            </div>
            <p className="muted">{t("couple.inviteExpires", { time: fmt.format(new Date(current.expiresAt)) })}</p>
          </>
        ) : (
          <>
            <p>{expired ? t("couple.inviteExpired") : t("couple.inviteHidden")}</p>
            <div className="actions">
              <button type="button" className="button-primary" disabled={busy} aria-busy={busy || undefined} onClick={() => void newInvite()}>
                {busy ? t("couple.busy") : t("couple.newInvite")}
              </button>
            </div>
          </>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </Card>
    </div>
  );
}
