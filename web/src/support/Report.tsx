// Reporting a question (M10, F-62, Entscheidung M10-C): fixed reasons, no free text. "Violence in
// the relationship" is not sent anywhere: it opens the help numbers at once (F-45). In the solo
// mode nothing is sent at all (the questions are on the device); the support address is shown.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Choice } from "../config/fields";
import { LinkButton } from "../components/ui";
import { HelpNumbers } from "../safety/Pages";
import type { ReportReason } from "../couple/api";
import { useErrorText } from "../couple/Pairing";
import { useSupportEmail } from "./support";

const REASONS = ["unsuitable", "hurtful", "mistake", "violence"] as const;
type Reason = (typeof REASONS)[number];

export function ReportQuestion(props: { questionId: string; send?: (questionId: string, reason: ReportReason) => Promise<unknown> }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const email = useSupportEmail();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason | "">("");
  const [state, setState] = useState<"idle" | "busy" | "sent" | "solo">("idle");
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <div className="report-link">
        <button type="button" className="button-text" aria-expanded={false} onClick={() => setOpen(true)}>
          {t("report.open")}
        </button>
      </div>
    );
  }

  async function submit() {
    if (!reason || reason === "violence") return;
    if (!props.send) return setState("solo");
    setState("busy");
    setError(null);
    try {
      await props.send(props.questionId, reason);
      setState("sent");
    } catch (e) {
      setError(errorText(e));
      setState("idle");
    }
  }

  return (
    <section className="report-box" aria-labelledby="report-title">
      <h3 className="sub-title" id="report-title">
        {t("report.title")}
      </h3>
      {state === "sent" ? (
        <p role="status">{t("report.sent")}</p>
      ) : state === "solo" ? (
        <p role="status">{email ? t("report.soloMail", { email }) : t("report.soloNoMail")}</p>
      ) : (
        <>
          <p className="muted">{t("report.body")}</p>
          <Choice legend={t("report.reason")} options={REASONS} labelKey="report.reasons" value={reason} onChange={(v) => setReason(v)} disabled={state === "busy"} />
          {reason === "violence" ? (
            <div className="report-help" role="status">
              <p>{t("report.violence")}</p>
              <HelpNumbers />
              <div className="actions">
                <LinkButton href="/help" label={t("pages.help")} secondary />
              </div>
            </div>
          ) : (
            <div className="actions">
              <button type="button" className="button-primary" disabled={!reason || state === "busy"} aria-busy={state === "busy" || undefined} onClick={() => void submit()}>
                {t("report.send")}
              </button>
              <button type="button" className="button-secondary" onClick={() => setOpen(false)}>
                {t("report.cancel")}
              </button>
            </div>
          )}
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
