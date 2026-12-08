import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { navigate } from "../router";
import { useSolo } from "./SoloContext";

export function PartnerSettings() {
  const { t } = useTranslation();
  const { settings, updateSettings } = useSolo();
  const id = useId();
  const [name, setName] = useState(settings.partnerName);
  const [pronouns, setPronouns] = useState(settings.partnerPronouns);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setName(settings.partnerName);
    setPronouns(settings.partnerPronouns);
  }, [settings.partnerName, settings.partnerPronouns]);

  return (
    <Card title={t("more.partnerTitle")} icon="🧸">
      <p>{t("more.partnerHint")}</p>
      <form
        className="answer-form"
        onSubmit={(e) => {
          e.preventDefault();
          void updateSettings({ partnerName: name.trim(), partnerPronouns: pronouns.trim() }).then(() => setSaved(true));
        }}
      >
        <label className="field-label" htmlFor={`${id}-name`}>
          {t("more.partnerName")}
        </label>
        <input
          id={`${id}-name`}
          className="input"
          maxLength={40}
          autoComplete="off"
          placeholder={t("solo.partnerDefault")}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setSaved(false);
          }}
        />
        <label className="field-label" htmlFor={`${id}-pronouns`}>
          {t("more.partnerPronouns")}
        </label>
        <input
          id={`${id}-pronouns`}
          className="input"
          maxLength={40}
          autoComplete="off"
          value={pronouns}
          onChange={(e) => {
            setPronouns(e.target.value);
            setSaved(false);
          }}
        />
        <div className="actions">
          <button type="submit" className="button-secondary">
            {t("more.save")}
          </button>
          <span className="muted" role="status">
            {saved ? t("more.partnerSaved") : ""}
          </span>
        </div>
      </form>
    </Card>
  );
}

export function ResetSolo() {
  const { t } = useTranslation();
  const { resetAll } = useSolo();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Card title={t("more.resetTitle")} icon="🧹">
      <p>{t("more.resetBody")}</p>
      <div className="actions">
        <button type="button" className="button-danger" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
          {t("more.resetButton")}
        </button>
      </div>
      <dialog ref={dialog} className="sheet" aria-labelledby="reset-title">
        <div className="sheet-inner">
          <h2 id="reset-title" className="sheet-title">
            {t("more.resetConfirmTitle")}
          </h2>
          <p className="sheet-text">{t("more.resetConfirmBody")}</p>
          <div className="actions">
            <button
              type="button"
              className="button-danger"
              onClick={() => {
                dialog.current?.close();
                void resetAll().then(() => navigate("/"));
              }}
            >
              {t("more.resetConfirm")}
            </button>
            <button type="button" className="button-secondary" autoFocus onClick={() => dialog.current?.close()}>
              {t("solo.cancel")}
            </button>
          </div>
        </div>
      </dialog>
    </Card>
  );
}
