import { useState } from "react";
import { useTranslation } from "react-i18next";
import { setLang } from "../i18n";
import { applyTheme, getThemePref, type Lang, type ThemePref } from "../prefs";
import { Card, Segmented } from "./ui";

/** Language and theme switches, used on the "More" tab and in the header menu. */
export function Settings(props: { headingLevel?: 2 | 3 }) {
  const { t, i18n } = useTranslation();
  const [theme, setTheme] = useState<ThemePref>(getThemePref());
  const lang: Lang = i18n.language === "en" || i18n.language === "fr" ? i18n.language : "de";

  return (
    <>
      <Card title={t("more.languageTitle")} icon="🌍" headingLevel={props.headingLevel}>
        <Segmented<Lang>
          label={t("more.languageTitle")}
          value={lang}
          options={[
            { value: "de", label: t("more.languageDe") },
            { value: "en", label: t("more.languageEn") },
            { value: "fr", label: t("more.languageFr") },
          ]}
          onChange={(v) => setLang(v)}
        />
        {lang === "fr" && <p className="muted small">{t("more.languageContentNote")}</p>}
      </Card>
      <Card title={t("more.themeTitle")} icon="🌗" headingLevel={props.headingLevel}>
        <Segmented<ThemePref>
          label={t("more.themeTitle")}
          value={theme}
          options={[
            { value: "system", label: t("more.themeSystem") },
            { value: "light", label: t("more.themeLight") },
            { value: "dark", label: t("more.themeDark") },
          ]}
          onChange={(v) => {
            applyTheme(v);
            setTheme(v);
          }}
        />
      </Card>
    </>
  );
}
