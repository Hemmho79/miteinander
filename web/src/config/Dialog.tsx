// First-start dialog after pairing (F-81): up to five steps, only the name is required.
// Skipping stores nothing, locks nothing and is never brought up again (A-23).
import { PreferencesCard } from "../prefs/Preferences";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { navigate } from "../router";
import { useBusy } from "./fields";
import { LockHistory } from "./Ritual";
import { PacksCard } from "./Packs";
import { SeasonsCard } from "../couple/Seasons";
import { DistanceCard } from "./Distance";
import { STEP_COMPONENTS, STEP_KEYS, type StepMode } from "./Steps";
import { useConfig, useNames } from "./useConfig";

export function ConfigDialog() {
  const { t } = useTranslation();
  const cfg = useConfig();
  const names = useNames();
  const [index, setIndex] = useState(0);
  const [finished, setFinished] = useState(false);
  const { busy, error, run } = useBusy();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
    window.scrollTo({ top: 0 });
  }, [index, finished]);

  if (!cfg.view) return null;
  const partner = names.partner;

  const finish = () =>
    void run(async () => {
      await cfg.finish();
      setFinished(true);
    });

  if (finished) {
    const both = cfg.view.partner?.done;
    return (
      <div className="page page-dialog">
        <h1 className="page-title" ref={heading} tabIndex={-1}>
          {t("config.doneTitle")}
        </h1>
        <div className="grid grid-single">
          <Card
            title={
              both
                ? t("config.bothDone")
                : t("config.waitPartnerTitle", { name: partner })
            }
            icon={both ? "🔒" : "⏳"}
          >
            <p>
              {both
                ? t("config.bothDoneBody")
                : t("config.waitPartnerBody", { name: partner })}
            </p>
            <div className="actions">
              {both && (
                <button
                  type="button"
                  className="button-primary"
                  onClick={() => navigate("/ritual")}
                >
                  {t("config.toRitual")}
                </button>
              )}
              <button
                type="button"
                className={both ? "button-secondary" : "button-primary"}
                onClick={() => navigate("/")}
              >
                {t("ritual.toApp")}
              </button>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  const key = STEP_KEYS[index]!;
  const Step = STEP_COMPONENTS[key];
  const mode: StepMode = {
    kind: "dialog",
    index,
    total: STEP_KEYS.length,
    next: () => (index + 1 < STEP_KEYS.length ? setIndex(index + 1) : finish()),
    skip: () => (index + 1 < STEP_KEYS.length ? setIndex(index + 1) : finish()),
    end: finish,
  };

  return (
    <div className="page page-dialog" key={index}>
      <h1 className="page-title" ref={heading} tabIndex={-1}>
        {t("config.dialogTitle")}
      </h1>
      <ol
        className="step-dots"
        aria-label={t("config.progress", {
          n: index + 1,
          total: STEP_KEYS.length,
        })}
      >
        {STEP_KEYS.map((k, i) => (
          <li
            key={k}
            className={i < index ? "done" : i === index ? "current" : ""}
            aria-current={i === index ? "step" : undefined}
          >
            <span className="visually-hidden">
              {t(`config.step.${k}.title`)}
            </span>
          </li>
        ))}
      </ol>
      <div className="grid grid-single">
        <Step key={key} mode={mode} />
        {busy && <p className="muted">{t("couple.busy")}</p>}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

/** "Paarprofil": all steps as cards for later changes, consent withdrawal, the lock and its history. */
export function ProfilePage() {
  const { t } = useTranslation();
  const cfg = useConfig();
  if (!cfg.view) return null;
  const done = cfg.view.me.done && cfg.view.partner?.done;
  return (
    <div className="grid grid-single">
      {done && (
        <Card title={t("ritual.title")} icon="🔒">
          <p>{t("ritual.profileBody")}</p>
          <div className="actions">
            <button
              type="button"
              className="button-primary"
              onClick={() => navigate("/ritual")}
            >
              {t("ritual.watch")}
            </button>
          </div>
        </Card>
      )}
      {STEP_KEYS.map((k) => {
        const Step = STEP_COMPONENTS[k];
        return <Step key={k} mode={{ kind: "settings" }} />;
      })}
      <PacksCard />
      <SeasonsCard />
      <DistanceCard />
      <PreferencesCard />
      <LockHistory />
    </div>
  );
}
