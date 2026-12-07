import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Header } from "./components/Header";
import { TabBar } from "./components/TabBar";
import { Page } from "./pages";
import { tabForPath, usePath } from "./router";

export function App() {
  const { t, i18n } = useTranslation();
  const path = usePath();
  const tab = tabForPath(path);
  const title = tab ? t(`${tab}.title`) : t("notFound.title");
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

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
        <div className="page" key={path}>
          <h1 className="page-title" ref={heading} tabIndex={-1}>
            {title}
          </h1>
          <Page tab={tab} />
        </div>
      </main>
      <TabBar active={tab} />
    </>
  );
}
