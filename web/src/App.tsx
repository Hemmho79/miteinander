import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Header } from "./components/Header";
import { TabBar } from "./components/TabBar";
import { Page } from "./pages";
import { tabForPath, usePath } from "./router";
import { Card, Skeleton } from "./components/ui";
import { Onboarding } from "./solo/Onboarding";
import { useSolo } from "./solo/SoloContext";
import { useCouple } from "./couple/CoupleContext";
import { navigate } from "./router";

export function App() {
  const { t, i18n } = useTranslation();
  const path = usePath();
  const tab = tabForPath(path);
  const title = tab ? t(`${tab}.title`) : t("notFound.title");
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  const solo = useSolo();
  const couple = useCouple();
  // An invitation link opens pairing even if this device already runs the solo mode.
  const joinLink = path.replace(/\/+$/, "") === "/join";
  const onboarded = couple.active || (solo.settings.ageConfirmed && solo.settings.mode === "solo" && !joinLink);
  const loading = solo.loading || couple.loading;

  useEffect(() => {
    if (couple.active && joinLink) navigate("/");
  }, [couple.active, joinLink]);

  useEffect(() => {
    document.title = `${title} · ${t("app.name")}`;
  }, [title, t, i18n.language]);

  // Move focus to the page heading after navigation (screen readers, keyboard).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
    window.scrollTo({ top: 0 });
  }, [path]);

  return (
    <>
      <a className="skip-link" href="#main">
        {t("app.skipToContent")}
      </a>
      <Header />
      <main id="main" className="main" tabIndex={-1}>
        {loading ? (
          <div className="page">
            <Skeleton lines={4} label={t("common.loading")} />
          </div>
        ) : solo.error ? (
          <div className="page">
            <h1 className="page-title">{t("app.name")}</h1>
            <Card title={t("app.name")} icon="⚠️">
              <p>{t("solo.loadError")}</p>
            </Card>
          </div>
        ) : !onboarded ? (
          <Onboarding />
        ) : (
          <div className="page" key={path}>
            <h1 className="page-title" ref={heading} tabIndex={-1}>
              {title}
            </h1>
            <Page tab={tab} />
          </div>
        )}
      </main>
      {onboarded && <TabBar active={tab} />}
    </>
  );
}
