import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, Skeleton } from "./components/ui";
import { Settings } from "./components/Settings";
import { navigate, type TabId } from "./router";

function Strip() {
  const { t } = useTranslation();
  return (
    <ul className="strip">
      {(["one", "two", "three", "four"] as const).map((k) => (
        <li key={k}>{t(`strip.${k}`)}</li>
      ))}
    </ul>
  );
}

function Today() {
  const { t } = useTranslation();
  return (
    <>
      <Strip />
      <div className="grid">
        <Card title={t("today.dailyTitle")} icon="💭" chip={t("common.soon")}>
          <p>{t("today.dailyBody")}</p>
        </Card>
        <Card title={t("today.startTitle")} icon="🤝">
          <p>{t("today.startBody")}</p>
        </Card>
      </div>
    </>
  );
}

function Review() {
  const { t } = useTranslation();
  return (
    <div className="grid">
      <Card title={t("review.emptyTitle")} icon="📖">
        <p>{t("review.emptyBody")}</p>
      </Card>
    </div>
  );
}

function Question() {
  const { t } = useTranslation();
  return (
    <div className="grid">
      <Card title={t("question.cardTitle")} icon="✍️" chip={t("common.soon")}>
        <p>{t("question.cardBody")}</p>
      </Card>
    </div>
  );
}

function Plan() {
  const { t } = useTranslation();
  return (
    <div className="grid">
      <Card title={t("plan.vacationTitle")} icon="🏖️" chip={t("common.plus")}>
        <p>{t("plan.vacationBody")}</p>
      </Card>
    </div>
  );
}

function About() {
  const { t } = useTranslation();
  const [version, setVersion] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { version?: string }) => alive && setVersion(d.version ?? null))
      .catch(() => alive && setVersion(null));
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Card title={t("more.aboutTitle")} icon="💌">
      <p>{t("app.tagline")}</p>
      {version === undefined ? (
        <Skeleton lines={1} label={t("common.loading")} />
      ) : (
        <p className="muted">{version ? t("more.version", { version }) : t("more.versionUnavailable")}</p>
      )}
    </Card>
  );
}

function More() {
  return (
    <div className="grid">
      <Settings />
      <About />
    </div>
  );
}

const PAGES: Record<TabId, () => React.JSX.Element> = {
  today: Today,
  review: Review,
  question: Question,
  plan: Plan,
  more: More,
};

export function Page(props: { tab: TabId | null }) {
  const { t } = useTranslation();
  if (!props.tab) {
    return (
      <div className="grid">
        <Card title={t("notFound.body")} icon="🧭">
          <a
            className="button-primary"
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
          >
            {t("notFound.back")}
          </a>
        </Card>
      </div>
    );
  }
  const P = PAGES[props.tab];
  return <P />;
}
