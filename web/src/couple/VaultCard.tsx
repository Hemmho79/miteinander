// "Mehr" (M21): whether own details are backed up in the encrypted vault, and unlocking it with
// the personal passphrase on a device that has no key yet. The other person sees nothing of this.
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { Field } from "./Pairing";
import { wordCount } from "./personal";
import { onVaultChange, unlockWithPersonal, vaultState } from "./vault";

export function VaultCard() {
  const { t } = useTranslation();
  const [v, setV] = useState(vaultState);
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => onVaultChange(() => setV(vaultState())), []);

  if (v.state === "off") return null;
  if (v.state === "checking")
    return (
      <Card title={t("vault.title")} icon="🗝️">
        <p aria-live="polite">{t("vault.checking")}</p>
      </Card>
    );
  const needsPhrase = v.state === "locked" || !v.personalWrap;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (wordCount(phrase) !== 6) return setError(t("couple.phraseError"));
    setBusy(true);
    const ok = await unlockWithPersonal(phrase).catch(() => false);
    setBusy(false);
    if (!ok) return setError(t("vault.wrong"));
    setPhrase("");
    setDone(true);
    setV(vaultState());
  }

  return (
    <Card title={t("vault.title")} icon="🗝️" chip={v.state === "open" ? t("vault.chip") : undefined}>
      <p>{t(v.state === "open" ? "vault.open" : "vault.locked")}</p>
      {done && <p role="status">{t("vault.done")}</p>}
      {needsPhrase && (
        <form className="answer-form" noValidate onSubmit={(e) => void submit(e)}>
          {v.state === "open" && <p className="muted">{t("vault.addPhrase")}</p>}
          <Field label={t("couple.personalLabel")} value={phrase} multiline error={error} onChange={setPhrase} />
          <div className="actions">
            <button type="submit" disabled={busy} aria-busy={busy || undefined}>
              {t(v.state === "open" ? "vault.addSubmit" : "vault.unlock")}
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}
