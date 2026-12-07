import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { useSolo } from "./SoloContext";

/** First start: age self-confirmation (N-07), then solo or couple (F-03). */
export function Onboarding() {
  const { t } = useTranslation();
  const { settings, updateSettings } = useSolo();
  const [step, setStep] = useState<"age" | "mode" | "pairSoon">(settings.ageConfirmed ? "mode" : "age");
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => heading.current?.focus(), [step]);

  return (
    <div className="page onboarding" key={step}>
      {step === "age" && (
        <>
          <h1 className="page-title" ref={heading} tabIndex={-1}>
            {t("onboarding.welcomeTitle")}
          </h1>
          <div className="grid grid-single">
            <Card title={t("onboarding.ageTitle")} icon="💬">
              <p>{t("onboarding.welcomeBody")}</p>
              <form
                className="answer-form"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!checked) return setError(true);
                  void updateSettings({ ageConfirmed: true });
                  setStep("mode");
                }}
              >
                <label className="check">
                  <input
                    type="checkbox"
                    checked={checked}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "age-error" : undefined}
                    onChange={(e) => {
                      setChecked(e.target.checked);
                      setError(false);
                    }}
                  />
                  <span>{t("onboarding.ageLabel")}</span>
                </label>
                {error && (
                  <p id="age-error" className="field-error" role="alert">
                    {t("onboarding.ageError")}
                  </p>
                )}
                <div className="actions">
                  <button type="submit" className="button-primary">
                    {t("onboarding.continue")}
                  </button>
                </div>
              </form>
            </Card>
          </div>
        </>
      )}

      {step === "mode" && (
        <>
          <h1 className="page-title" ref={heading} tabIndex={-1}>
            {t("onboarding.modeTitle")}
          </h1>
          <div className="grid">
            <button type="button" className="choice-card" onClick={() => void updateSettings({ mode: "solo" })}>
              <span className="card-icon" aria-hidden="true">
                🧘
              </span>
              <span className="choice-card-title">{t("onboarding.soloTitle")}</span>
              <span className="choice-card-body">{t("onboarding.soloBody")}</span>
            </button>
            <button type="button" className="choice-card" onClick={() => setStep("pairSoon")}>
              <span className="card-icon" aria-hidden="true">
                💞
              </span>
              <span className="choice-card-title">{t("onboarding.pairTitle")}</span>
              <span className="choice-card-body">{t("onboarding.pairBody")}</span>
            </button>
          </div>
        </>
      )}

      {step === "pairSoon" && (
        <>
          <h1 className="page-title" ref={heading} tabIndex={-1}>
            {t("onboarding.pairSoonTitle")}
          </h1>
          <div className="grid grid-single">
            <Card title={t("onboarding.pairTitle")} icon="💞" chip={t("common.soon")}>
              <p>{t("onboarding.pairSoonBody")}</p>
              <div className="actions">
                <button type="button" className="button-primary" onClick={() => void updateSettings({ mode: "solo" })}>
                  {t("onboarding.startSolo")}
                </button>
                <button type="button" className="button-secondary" onClick={() => setStep("mode")}>
                  {t("onboarding.back")}
                </button>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
