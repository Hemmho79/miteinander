import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { useSolo } from "./SoloContext";
import { Pairing, takeInviteFromUrl } from "../couple/Pairing";
import { navigate, PUBLIC_PATHS } from "../router";

/** First start: age self-confirmation (N-07), then solo or couple (F-03). */
export function Onboarding() {
  const { t } = useTranslation();
  const { settings, updateSettings } = useSolo();
  const [invitePhrase] = useState(() => takeInviteFromUrl());
  const fromLink = invitePhrase !== "" || location.pathname.replace(/\/+$/, "") === "/join";
  const afterAge = fromLink ? "pair" : "mode";
  const [step, setStep] = useState<"age" | "mode" | "pair">(settings.ageConfirmed ? afterAge : "age");
  const startSolo = () => {
    void updateSettings({ mode: "solo" });
    navigate("/");
  };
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
                  setStep(afterAge);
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
                <p className="muted onboarding-links">
                  {(["privacy", "bridges", "quiz"] as const).map((k) => (
                    <a
                      key={k}
                      href={PUBLIC_PATHS[k]}
                      onClick={(e) => {
                        e.preventDefault();
                        navigate(PUBLIC_PATHS[k]);
                      }}
                    >
                      {t(`pages.${k}`)}
                    </a>
                  ))}
                </p>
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
            <button type="button" className="choice-card" onClick={startSolo}>
              <span className="card-icon" aria-hidden="true">
                🧘
              </span>
              <span className="choice-card-title">{t("onboarding.soloTitle")}</span>
              <span className="choice-card-body">{t("onboarding.soloBody")}</span>
            </button>
            <button type="button" className="choice-card" onClick={() => setStep("pair")}>
              <span className="card-icon" aria-hidden="true">
                💞
              </span>
              <span className="choice-card-title">{t("onboarding.pairTitle")}</span>
              <span className="choice-card-body">{t("onboarding.pairBody")}</span>
            </button>
          </div>
        </>
      )}

      {step === "pair" && (
        <Pairing
          initialPhrase={invitePhrase}
          onBack={() => {
            if (settings.mode === "solo") navigate("/");
            else setStep("mode");
          }}
        />
      )}
    </div>
  );
}
