// "Euer Jahr in Herzen" (M18c, F-94): numbers of a year, from 1 December on. Seeing them is free;
// the picture needs paid Plus and the consent of both. Only counts, never answers (A-02).
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, Segmented } from "../components/ui";
import { api, type YearStats } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { ConsentCard } from "./ConsentCard";
import { drawYearCard } from "./cards";

export function YearCard(props: { partnerName: string }) {
  const { t, i18n } = useTranslation();
  const { active, vacationTick, today } = useCouple();
  const [years, setYears] = useState<YearStats[] | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const revealedToday = today?.revealed ?? false;

  useEffect(() => {
    let alive = true;
    if (active)
      void api.years().then(
        (r) => alive && setYears(r.years),
        () => undefined,
      );
    return () => {
      alive = false;
    };
  }, [active, vacationTick, revealedToday]);

  if (!active || !years || years.length === 0) return null;
  const s = years.find((y) => y.year === pick) ?? years[0]!;
  const num = new Intl.NumberFormat(i18n.language);
  const kindLine = s.topKind ? t("cards.yearTop", { kind: t(`vacation.kind.${s.topKind}`) }) : null;
  // A zero says nothing about a year: only what happened is shown.
  const figures: [string, string][] = [
    [s.questions, t("cards.yearQuestions", { count: s.questions })] as const,
    [s.hearts, t("cards.yearHearts", { count: s.hearts })] as const,
    [s.checkins, t("cards.yearCheckins", { count: s.checkins })] as const,
    [s.ownQuestions, t("cards.yearOwn", { count: s.ownQuestions })] as const,
    [s.houseRounds, t("cards.yearHouse", { count: s.houseRounds })] as const,
  ]
    .filter(([n]) => n > 0)
    .map(([n, label]) => [num.format(n), label]);
  const title = t("cards.yearTitle", { year: s.year });
  return (
    <div className="grid grid-single">
      <Card title={title} icon="💗">
        {years.length > 1 && (
          <div className="field">
            <span className="field-label">{t("cards.yearPick")}</span>
            <Segmented
              label={t("cards.yearPick")}
              value={String(s.year)}
              options={years.map((y) => ({ value: String(y.year), label: String(y.year) }))}
              onChange={(v) => setPick(Number(v))}
            />
          </div>
        )}
        <dl className="year-figures">
          {figures.map(([n, label]) => (
            <div key={label} className="year-figure">
              <dt>{label}</dt>
              <dd>{n}</dd>
            </div>
          ))}
        </dl>
        {kindLine && <p>{kindLine}</p>}
        <ConsentCard
          key={s.year}
          subject={`year:${s.year}`}
          partner={props.partnerName}
          intro={t("cards.yearIntro", { name: props.partnerName })}
          fileName={`miteinander-${s.year}.png`}
          alt={t("cards.figuresAlt", { title, list: figures.map(([n, label]) => `${n} ${label}`).join(", ") })}
          draw={() => drawYearCard({ byline: t("cards.byline"), title, figures, line: kindLine, appName: t("app.name") })}
        />
      </Card>
    </div>
  );
}
