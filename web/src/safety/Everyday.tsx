// Protection in everyday life (M23): a neutral icon and name on this device (F-46), and the
// memorial mode (F-47) that one person starts and ends for themselves alone.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton } from "../components/ui";
import { useCouple } from "../couple/CoupleContext";
import { useErrorText } from "../couple/Pairing";
import { isDisguised, setDisguised } from "./disguise";

export function DisguiseCard() {
  const { t } = useTranslation();
  const [on, setOn] = useState(isDisguised);
  const [saved, setSaved] = useState(false);
  const toggle = () => {
    setDisguised(!on);
    setOn(!on);
    setSaved(true);
  };
  return (
    <Card title={t("disguise.title")} icon="🗒️">
      <p>{t("disguise.body", { name: t("disguise.name") })}</p>
      <p className="muted small">{t("disguise.installNote")}</p>
      {saved && (
        <p className="muted" role="status">
          {on ? t("disguise.onSaved", { name: t("disguise.name") }) : t("disguise.offSaved")}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button-secondary" onClick={toggle} aria-pressed={on}>
          {on ? t("disguise.turnOff") : t("disguise.turnOn")}
        </button>
      </div>
    </Card>
  );
}

export function MemorialCard() {
  const { t } = useTranslation();
  const { me, setMemorial } = useCouple();
  const errorText = useErrorText();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!me || me.status !== "paired") return null;
  const run = async (on: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await setMemorial(on);
      setAsking(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t("memorial.title")} icon="🕯️" chip={me.memorial ? t("memorial.chipOn") : undefined}>
      <p>{me.memorial ? t("memorial.onBody") : t("memorial.body")}</p>
      <p className="muted small">{t("memorial.onlyYou")}</p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {me.memorial ? (
        <div className="actions">
          <button type="button" className="button-secondary" disabled={busy} aria-busy={busy || undefined} onClick={() => void run(false)}>
            {t("memorial.end")}
          </button>
        </div>
      ) : asking ? (
        <>
          <p role="status">{t("memorial.confirm")}</p>
          <div className="actions">
            <button type="button" className="button-primary" disabled={busy} aria-busy={busy || undefined} onClick={() => void run(true)}>
              {t("memorial.confirmYes")}
            </button>
            <button type="button" className="button-secondary" onClick={() => setAsking(false)}>
              {t("memorial.cancel")}
            </button>
          </div>
        </>
      ) : (
        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => setAsking(true)}>
            {t("memorial.start")}
          </button>
        </div>
      )}
    </Card>
  );
}

/** "Heute" in memorial mode: quiet, no question, no prompts. */
export function MemorialToday() {
  const { t } = useTranslation();
  return (
    <div className="grid">
      <Card title={t("memorial.todayTitle")} icon="🕯️">
        <p>{t("memorial.todayBody")}</p>
        <ul className="link-list">
          <li>
            <LinkButton href="/review" label={t("memorial.toReview")} />
          </li>
          <li>
            <LinkButton href="/help" label={t("pages.help")} secondary />
          </li>
          <li>
            <LinkButton href="/more" label={t("memorial.toSettings")} secondary />
          </li>
        </ul>
      </Card>
    </div>
  );
}
