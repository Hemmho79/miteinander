// Monthly review (M28, F-33): counts of completed months, only what both did together, never
// content (A-02). Seeing it is free; there is no picture to share (that is the year's, F-34).
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { api, type MonthStats } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";

export function MonthCard() {
  const { t, i18n } = useTranslation();
  const { active } = useCouple();
  const [months, setMonths] = useState<MonthStats[] | null>(null);
  const [pick, setPick] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (active)
      void api.months().then(
        (r) => alive && setMonths(r.months),
        () => undefined,
      );
    return () => {
      alive = false;
    };
  }, [active]);

  if (!active || !months || months.length === 0) return null;
  const s = months.find((m) => m.month === pick) ?? months[0]!;
  const name = (m: string) => new Intl.DateTimeFormat(i18n.language, { month: "long", year: "numeric" }).format(Date.parse(`${m}-15T12:00:00`));
  const num = new Intl.NumberFormat(i18n.language);
  const figures = (
    [
      [s.questions, t("cards.yearQuestions", { count: s.questions })],
      [s.hearts, t("cards.yearHearts", { count: s.hearts })],
      [s.checkins, t("cards.yearCheckins", { count: s.checkins })],
      [s.ownQuestions, t("cards.yearOwn", { count: s.ownQuestions })],
      [s.houseRounds, t("cards.yearHouse", { count: s.houseRounds })],
    ] as [number, string][]
  ).filter(([n]) => n > 0);
  return (
    <div className="grid grid-single">
      <Card title={t("cards.monthTitle", { month: name(s.month) })} icon="🗓️">
        <p className="muted">{t("cards.monthIntro")}</p>
        {months.length > 1 && (
          <label className="field">
            <span className="field-label">{t("cards.monthPick")}</span>
            <select className="input" value={s.month} onChange={(e) => setPick(e.target.value)}>
              {months.map((m) => (
                <option key={m.month} value={m.month}>
                  {name(m.month)}
                </option>
              ))}
            </select>
          </label>
        )}
        {figures.length ? (
          <dl className="year-figures">
            {figures.map(([n, label]) => (
              <div key={label} className="year-figure">
                <dt>{label}</dt>
                <dd>{num.format(n)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>{t("cards.monthNone", { month: name(s.month) })}</p>
        )}
      </Card>
    </div>
  );
}
