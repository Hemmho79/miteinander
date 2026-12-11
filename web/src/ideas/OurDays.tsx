// "Eure Tage" in the review (F-99, M17c): heart days both rated, with what they were. Only days
// where both answered; the other person's answer is never shown before.
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { useVacation } from "../vacation/useVacation";
import { RATING_ICON } from "./DayReview";
import { ideaTitle, useCoupleIdeas } from "./useCoupleIdeas";

export function OurDays(props: { partnerName: string }) {
  const { t, i18n } = useTranslation();
  const v = useVacation();
  const ci = useCoupleIdeas();
  const en = !i18n.language.startsWith("de"); // content exists in de and en; other languages read the English text
  const fmt = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const days = (v.plans ?? [])
    .flatMap((p) =>
      p.reviews
        .filter((r) => r.mine && r.partner)
        .map((r) => {
          const k = p.kinds.find((x) => x.day === r.day);
          const idea = k?.idea?.agreed && ci.view ? ideaTitle(k.idea.id, ci.catalogue, ci.view.own, en) : null;
          return { ...r, kind: k?.kind ?? null, idea };
        }),
    )
    .sort((a, b) => b.day.localeCompare(a.day));
  if (days.length === 0) return null;
  return (
    <div className="grid grid-single our-days-wrap">
      <Card title={t("dayReview.ourDays")} icon="💞">
        <ul className="our-days">
          {days.map((d) => (
            <li key={d.day}>
              <p className="date-line">{fmt.format(new Date(`${d.day}T12:00:00Z`))}</p>
              {d.kind && (
                <p className="our-day-what">
                  {t(`vacation.kind.${d.kind}`)}
                  {d.idea ? `: ${d.idea}` : ""}
                </p>
              )}
              <ul className="review-both">
                <li>
                  <span className="review-who">{t("dayReview.who", { name: t("dayReview.you") })}</span> <span aria-hidden="true">{RATING_ICON[d.mine!.rating]} </span>
                  {t(`dayReview.rating.${d.mine!.rating}`)}
                  {d.mine!.note && <q>{d.mine!.note}</q>}
                </li>
                <li>
                  <span className="review-who">{t("dayReview.who", { name: props.partnerName })}</span> <span aria-hidden="true">{RATING_ICON[d.partner!.rating]} </span>
                  {t(`dayReview.rating.${d.partner!.rating}`)}
                  {d.partner!.note && <q>{d.partner!.note}</q>}
                </li>
              </ul>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
