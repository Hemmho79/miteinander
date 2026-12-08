// Evaluation consent (M10, F-64, Entscheidung M10-A). Off until the person agrees. The couple is
// counted only when both agreed; whether the other person agreed is not shown (no pressure).
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { api } from "../couple/api";
import { useErrorText } from "../couple/Pairing";

export function MetricsCard() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let alive = true;
    void api.metrics().then(
      (v) => alive && setEnabled(v.enabled),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);

  if (enabled === null) return null;

  async function change(on: boolean) {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      setEnabled((await api.setMetrics(on)).enabled);
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("metrics.title")} icon="📊" chip={t(enabled ? "metrics.chipOn" : "metrics.chipOff")}>
      <p>{t("metrics.body")}</p>
      <ul className="check-list">
        <li>{t("metrics.what")}</li>
        <li>{t("metrics.never")}</li>
        <li>{t("metrics.both")}</li>
      </ul>
      <label className="check">
        <input type="checkbox" checked={enabled} disabled={busy} onChange={(e) => void change(e.target.checked)} />
        <span>{t("metrics.agree")}</span>
      </label>
      {saved && <p role="status">{t(enabled ? "metrics.savedOn" : "metrics.savedOff")}</p>}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </Card>
  );
}
