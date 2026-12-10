// Passkeys (M13, F-01): set up under "Mehr" on a paired device, sign in with one on a new device.
// Everything stays between this device and our own server; no third party is asked. A passkey
// replaces the shared passphrase only: personal data still needs the personal passphrase or the
// Google key (decision A).
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { Card } from "../components/ui";
import { navigate } from "../router";
import { api, ApiFailure, type PasskeyView } from "./api";
import { useCouple } from "./CoupleContext";
import { useErrorText } from "./Pairing";
import { offerPrf, takePrf, withPrf, wrapForPasskey } from "./vault";

/** Registers a passkey and, where the device supports PRF, wraps the vault key with it (M21).
 *  Some authenticators give the PRF output only at a sign-in: then they are asked once more. */
async function registerPasskey(): Promise<void> {
  const optionsJSON = withPrf(await api.passkeyRegisterOptions(), true);
  const response = await startRegistration({ optionsJSON });
  let prf = takePrf(response);
  const { id } = await api.passkeyRegisterVerify(response);
  if (!prf.output && prf.enabled) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const challenge = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const assertion = await startAuthentication({
      optionsJSON: withPrf({ challenge, rpId: location.hostname, allowCredentials: [{ id: response.id, type: "public-key" as const }], userVerification: "preferred" as const }),
    }).catch(() => null);
    if (assertion) prf = takePrf(assertion);
  }
  await wrapForPasskey(id, prf.output).catch(() => undefined);
}

let available: Promise<boolean> | null = null;
/** Whether this browser and the server both support passkeys. Asked once per page load. */
export function usePasskeyAvailable(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    available ??= browserSupportsWebAuthn() ? api.passkeyConfig().then((c) => c.available, () => false) : Promise.resolve(false);
    void available.then((v) => alive && setOn(v));
    return () => {
      alive = false;
    };
  }, []);
  return on;
}

/** Cancelling the device's dialog is no error worth an alarm. */
function useFailText() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  return (e: unknown) => {
    if (e instanceof ApiFailure) return e.code === "invalid" ? t("passkey.failed") : errorText(e);
    const name = (e as { name?: string } | null)?.name;
    if (name === "NotAllowedError" || name === "AbortError") return t("passkey.cancelled");
    if (name === "InvalidStateError") return t("passkey.exists");
    return t("passkey.failed");
  };
}

/** Recovery screen: sign in on a new device with a passkey. */
export function PasskeySignInCard() {
  const { t } = useTranslation();
  const failText = useFailText();
  const { signIn } = useCouple();
  const on = usePasskeyAvailable();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!on) return null;

  async function go() {
    setBusy(true);
    setError(null);
    try {
      const optionsJSON = withPrf(await api.passkeyLoginOptions());
      const response = await startAuthentication({ optionsJSON });
      // M21: the PRF output opens the vault key; it stays on this device.
      const prf = takePrf(response);
      const { token, wrap } = await api.passkeyLoginVerify(response);
      offerPrf(prf.output, wrap);
      await signIn(token);
      navigate("/");
    } catch (e) {
      setError(failText(e));
      setBusy(false);
    }
  }

  return (
    <Card title={t("passkey.signInTitle")} icon="🔑">
      <p>{t("passkey.signInBody")}</p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button-secondary" disabled={busy} aria-busy={busy || undefined} onClick={() => void go()}>
          {t("passkey.signIn")}
        </button>
      </div>
    </Card>
  );
}

/** "Mehr": own passkeys, add or remove. The other person sees nothing of this. */
export function PasskeyCard() {
  const { t, i18n } = useTranslation();
  const failText = useFailText();
  const on = usePasskeyAvailable();
  const [list, setList] = useState<PasskeyView[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!on) return;
    let alive = true;
    void api.passkeys().then(
      (r) => alive && setList(r.passkeys),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [on]);

  if (!on || !list) return null;
  const date = (ms: number) => new Date(ms).toLocaleDateString(i18n.language, { day: "numeric", month: "long", year: "numeric" });

  async function add() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await registerPasskey();
      setList((await api.passkeys()).passkeys);
      setDone(t("passkey.added"));
    } catch (e) {
      setError(failText(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await api.passkeyRemove(id);
      setList((await api.passkeys()).passkeys);
      setDone(t("passkey.removed"));
    } catch (e) {
      setError(failText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("passkey.title")} icon="🔑" chip={list.length ? t("passkey.chip") : undefined}>
      <p>{t("passkey.body")}</p>
      <p className="muted">{t("passkey.note")}</p>
      {list.length > 0 && (
        <ul className="passkey-list">
          {list.map((p, i) => (
            <li key={p.id} className="passkey-row">
              <span>
                {t("passkey.item", { n: i + 1, date: date(p.createdAt) })}
                {p.lastUsedAt && <span className="muted"> · {t("passkey.lastUsed", { date: date(p.lastUsedAt) })}</span>}
              </span>
              <button
                type="button"
                className="button-secondary"
                disabled={busy}
                aria-label={t("passkey.removeLabel", { n: i + 1 })}
                onClick={() => void remove(p.id)}
              >
                {t("passkey.remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {done && <p role="status">{done}</p>}
      <div className="actions">
        <button type="button" className="button-primary" disabled={busy} aria-busy={busy || undefined} onClick={() => void add()}>
          {t("passkey.add")}
        </button>
      </div>
    </Card>
  );
}

const OFFER_KEY = "mt.passkeyOffer";

function offerHidden(): boolean {
  try {
    return localStorage.getItem(OFFER_KEY) === "off";
  } catch {
    return false;
  }
}

/** M21: right after pairing, both people are offered a passkey on the start page, so a new phone or
 *  cleared browser data never needs a passphrase. Shown until set up or put off on this device. */
export function PasskeyOffer() {
  const { t } = useTranslation();
  const failText = useFailText();
  const on = usePasskeyAvailable();
  const [hidden, setHidden] = useState(offerHidden);
  const [needed, setNeeded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!on || hidden) return;
    let alive = true;
    void api.passkeys().then(
      (r) => alive && setNeeded(r.passkeys.length === 0),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [on, hidden]);

  if (!on || hidden || (!needed && !done)) return null;

  const later = () => {
    try {
      localStorage.setItem(OFFER_KEY, "off");
    } catch {
      /* storage unavailable: hide for this view only */
    }
    setHidden(true);
  };

  async function add() {
    setBusy(true);
    setError(null);
    try {
      await registerPasskey();
      setDone(true);
    } catch (e) {
      setError(failText(e));
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <Card title={t("passkey.offerTitle")} icon="🔑">
        <p role="status">{t("passkey.offerDone")}</p>
      </Card>
    );

  return (
    <Card title={t("passkey.offerTitle")} icon="🔑">
      <p>{t("passkey.offerBody")}</p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" disabled={busy} aria-busy={busy || undefined} onClick={() => void add()}>
          {t("passkey.add")}
        </button>
        <button type="button" className="button-text" onClick={later}>
          {t("passkey.offerLater")}
        </button>
      </div>
    </Card>
  );
}
