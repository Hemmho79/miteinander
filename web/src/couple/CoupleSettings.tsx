import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { navigate } from "../router";
import { useCouple } from "./CoupleContext";

/** The couple as seen from this device. Names are read-only here: nobody sets the other person's data (E-02). */
export function CoupleSettings() {
  const { t } = useTranslation();
  const { me, signOut } = useCouple();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Card title={t("couple.settingsTitle")} icon="💞">
      <dl className="facts">
        <dt>{t("couple.youAre")}</dt>
        <dd>{me?.name ?? "…"}</dd>
        <dt>{t("couple.pairedWith")}</dt>
        <dd>{me?.partnerName ?? t("couple.notYetPaired")}</dd>
      </dl>
      <p className="muted">{t("couple.logoutHint")}</p>
      {confirm ? (
        <div className="actions">
          <button
            type="button"
            className="button-primary"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => {
              setBusy(true);
              void signOut().then(() => navigate("/"));
            }}
          >
            {t("couple.logoutConfirm")}
          </button>
          <button type="button" className="button-secondary" onClick={() => setConfirm(false)}>
            {t("solo.cancel")}
          </button>
        </div>
      ) : (
        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => setConfirm(true)}>
            {t("couple.logout")}
          </button>
        </div>
      )}
    </Card>
  );
}
