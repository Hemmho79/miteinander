// Entry points to the couple quiz (F-94): a hint at the right moment instead of a hidden link.
// The tab bar stays the same (WCAG 3.2.3); hints can be turned off on this device.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton } from "../components/ui";

const KEY = "mt.quizHint";

function hintsOff(): boolean {
  try {
    return localStorage.getItem(KEY) === "off";
  } catch {
    return false;
  }
}

/** "waiting": after my answer; "revealed": after the reveal; "today": daily question done. */
export function QuizHint(props: { moment: "waiting" | "revealed" | "today" }) {
  const { t } = useTranslation();
  const [off, setOff] = useState(hintsOff);
  if (off) return null;
  const hide = () => {
    try {
      localStorage.setItem(KEY, "off");
    } catch {
      /* storage unavailable: hide for this view only */
    }
    setOff(true);
  };
  return (
    <Card title={t(`quizHint.${props.moment}Title`)} icon="🎲">
      <p>{t(`quizHint.${props.moment}Body`)}</p>
      <div className="actions">
        <LinkButton href="/quiz" label={t("quizHint.play")} secondary />
        <button type="button" className="button-text quiz-hint-hide" onClick={hide}>
          {t("quizHint.hide")}
        </button>
      </div>
    </Card>
  );
}

/** The "play together" group at the top of More; always shown, also when hints are off. */
export function PlayTogether() {
  const { t } = useTranslation();
  return (
    <Card title={t("quizHint.groupTitle")} icon="🎲">
      <p>{t("quizHint.groupBody")}</p>
      <div className="actions">
        <LinkButton href="/quiz" label={t("quizHint.play")} />
      </div>
    </Card>
  );
}
