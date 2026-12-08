// Google sign-in in the app (M8, F-08, Prüfpunkt 11). Optional second way in: link under "Mehr",
// sign in on a new device from the recovery screen. No Google script is loaded; the browser
// visits Google's page and comes back to /google with the result behind "#".
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { navigate } from "../router";
import { api, ApiFailure, type GoogleStatus } from "./api";
import { useCouple } from "./CoupleContext";
import { Field, useErrorText } from "./Pairing";
import { dataKeyRaw, personalAuth, wordCount } from "./personal";

let available: Promise<boolean> | null = null;
/** Whether the server offers Google sign-in (MT_GOOGLE). Asked once per page load. */
export function useGoogleAvailable(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    available ??= api.googleConfig().then((c) => c.available, () => false);
    void available.then((v) => alive && setOn(v));
    return () => {
      alive = false;
    };
  }, []);
  return on;
}

async function go(intent: "link" | "signin") {
  const { url } = await api.googleStart(intent);
  location.assign(url);
}

/** What goes to Google, in plain words, before every button that leads there. */
function Notice() {
  const { t } = useTranslation();
  return <p className="muted">{t("google.notice")}</p>;
}

/** Recovery screen: sign in on a new device with a linked Google account. */
export function GoogleSignInCard() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const on = useGoogleAvailable();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!on) return null;
  return (
    <Card title={t("google.signInTitle")} icon="🔗">
      <p>{t("google.signInBody")}</p>
      <Notice />
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button
          type="button"
          className="button-secondary"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={() => {
            setBusy(true);
            setError(null);
            go("signin").catch((e: unknown) => {
              setError(errorText(e));
              setBusy(false);
            });
          }}
        >
          {t("google.signIn")}
        </button>
      </div>
    </Card>
  );
}

/** "Mehr": link or unlink, and the opt-in server-side key. */
export function GoogleCard() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const on = useGoogleAvailable();
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [escrowForm, setEscrowForm] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    if (!on) return;
    let alive = true;
    void api.googleStatus().then(
      (s) => alive && setStatus(s),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [on]);

  if (!on || !status) return null;

  const run = async (p: Promise<GoogleStatus>) => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await p);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  async function saveEscrow(e: FormEvent) {
    e.preventDefault();
    if (wordCount(passphrase) !== 6) return setFieldError(t("couple.phraseError"));
    setFieldError(null);
    setBusy(true);
    const [auth, key] = await Promise.all([personalAuth(passphrase), dataKeyRaw(passphrase)]);
    try {
      setStatus(await api.googleEscrowSet(auth, key));
      setEscrowForm(false);
      setPassphrase("");
    } catch (err) {
      setFieldError(err instanceof ApiFailure && err.code === "invalid" ? t("google.wrongPersonal") : errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("google.title")} icon="🔗" chip={status.linked ? t("google.linkedChip") : undefined}>
      {status.linked ? (
        <>
          <p>{t("google.linkedBody")}</p>
          <label className="check">
            <input
              type="checkbox"
              checked={status.escrow || escrowForm}
              disabled={busy}
              aria-describedby="google-escrow-hint"
              onChange={(e) => {
                if (e.target.checked) return setEscrowForm(true);
                if (escrowForm) {
                  setEscrowForm(false);
                  setPassphrase("");
                  return setFieldError(null);
                }
                void run(api.googleEscrowRemove());
              }}
            />
            <span>{t("google.escrowLabel")}</span>
          </label>
          <p id="google-escrow-hint" className="muted">
            {t("google.escrowHint")}
          </p>
          {escrowForm && !status.escrow && (
            <form className="answer-form" noValidate onSubmit={saveEscrow}>
              <Field label={t("couple.personalLabel")} value={passphrase} multiline error={fieldError} onChange={setPassphrase} />
              <div className="actions">
                <button type="submit" className="button-primary" disabled={busy} aria-busy={busy || undefined}>
                  {t("google.escrowSave")}
                </button>
              </div>
            </form>
          )}
          {status.escrow && <p role="status">{t("google.escrowOn")}</p>}
        </>
      ) : (
        <>
          <p>{t("google.body")}</p>
          <Notice />
        </>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        {status.linked ? (
          <button type="button" className="button-secondary" disabled={busy} onClick={() => void run(api.googleUnlink())}>
            {t("google.unlink")}
          </button>
        ) : (
          <button
            type="button"
            className="button-secondary"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => {
              setBusy(true);
              go("link").catch((e: unknown) => {
                setError(errorText(e));
                setBusy(false);
              });
            }}
          >
            {t("google.link")}
          </button>
        )}
      </div>
    </Card>
  );
}

type Outcome = { kind: "code"; code: string } | { kind: "linked" } | { kind: "error"; code: string };
let taken: Outcome | null = null;
let redeeming: Promise<string> | null = null;

/** Reads the result from /google#… once and removes it from the address bar and history. */
function takeOutcome(): Outcome {
  if (!taken) {
    const h = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", "/google");
    const code = h.get("code");
    const err = h.get("error");
    taken = code ? { kind: "code", code } : h.get("result") === "linked" ? { kind: "linked" } : { kind: "error", code: err ?? "failed" };
  }
  return taken;
}

const ERRORS = ["taken", "unknown", "failed", "rate_limited", "invalid"] as const;

/** /google: where Google's page sends the browser back to. */
export function GoogleReturnPage() {
  const { t } = useTranslation();
  const { signIn, active } = useCouple();
  const [outcome, setOutcome] = useState<Outcome>(() => takeOutcome());

  useEffect(() => {
    if (outcome.kind !== "code") return;
    let alive = true;
    // One redeem per page load, also under React's double effects in development.
    redeeming ??= api.googleRedeem(outcome.code).then((r) => r.token);
    redeeming.then(
      async (token) => {
        await signIn(token);
        taken = null;
        redeeming = null;
        navigate("/");
      },
      (e: unknown) => {
        if (alive) setOutcome({ kind: "error", code: e instanceof ApiFailure && e.code === "rate_limited" ? "rate_limited" : "invalid" });
      },
    );
    return () => {
      alive = false;
    };
  }, [outcome, signIn]);

  const done = () => {
    taken = null;
    redeeming = null;
    navigate(active ? "/more" : "/");
  };

  const code = outcome.kind === "error" ? ((ERRORS as readonly string[]).includes(outcome.code) ? outcome.code : "failed") : null;
  return (
    <div className="page">
      <h1 className="page-title" tabIndex={-1}>
        {t("google.returnTitle")}
      </h1>
      <div className="grid grid-single">
        <Card title={outcome.kind === "linked" ? t("google.linkedTitle") : outcome.kind === "code" ? t("google.signingIn") : t("google.errorTitle")} icon="🔗">
          {outcome.kind === "code" ? (
            <p role="status">{t("couple.busy")}</p>
          ) : (
            <>
              <p role={code ? "alert" : "status"}>{code ? t(`google.error.${code}`) : t("google.linkedDone")}</p>
              <div className="actions">
                <button type="button" className="button-primary" onClick={done}>
                  {active ? t("google.backToMore") : t("google.backToStart")}
                </button>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
