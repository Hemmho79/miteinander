// Sources and licences of the place data (F-93, M17a). Only facts are used (name, kind,
// coordinates); no texts and no images of others. Legal check of the attribution: to be checked.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";

interface Index {
  source: string;
  fetched: string;
  regions: Record<string, number>;
}

export function SourcesPage() {
  const { t, i18n } = useTranslation();
  const [index, setIndex] = useState<Index | null>(null);
  useEffect(() => {
    void fetch("/places/index.json")
      .then((r) => (r.ok ? (r.json() as Promise<Index>) : null))
      .then(setIndex)
      .catch(() => setIndex(null));
  }, []);
  const total = index ? Object.values(index.regions).reduce((a, b) => a + b, 0) : 0;
  const date = index ? new Intl.DateTimeFormat(i18n.language.startsWith("en") ? "en-GB" : i18n.language.startsWith("fr") ? "fr-FR" : "de-DE", { dateStyle: "long" }).format(new Date(`${index.fetched}T12:00:00Z`)) : null;
  return (
    <div className="grid grid-single">
      <Card title={t("sources.places.title")} icon="🗺️">
        <p>{t("sources.places.body")}</p>
        <ul>
          <li>
            {t("sources.places.wikidata")}{" "}
            <a href="https://www.wikidata.org/" target="_blank" rel="noopener noreferrer">
              wikidata.org
            </a>
          </li>
        </ul>
        {index && date && <p className="muted small">{t("sources.places.stand", { count: total, date })}</p>}
        <p className="muted small">{t("sources.places.only")}</p>
        <p className="muted small">{t("sources.places.report")}</p>
      </Card>
      <Card title={t("sources.holidays.title")} icon="📅">
        <p>{t("sources.holidays.body")}</p>
      </Card>
      <Card title={t("sources.ideas.title")} icon="💡">
        <p>{t("sources.ideas.body")}</p>
      </Card>
    </div>
  );
}
