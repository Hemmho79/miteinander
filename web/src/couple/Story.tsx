// Timeline "Unsere Geschichte" (M27, F-24): the anniversary, the pairing day, milestones of
// questions revealed together and agreed own days with a year. Nothing one-sided, no content.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton, Skeleton } from "../components/ui";
import { useConfig } from "../config/useConfig";
import { appName } from "../safety/disguise";
import { api, type SpecialDay, type StoryView } from "./api";
import { useCouple } from "./CoupleContext";

export function StoryEntry() {
  const { t } = useTranslation();
  const { me } = useCouple();
  if (me?.status !== "paired") return null;
  return (
    <Card title={t("story.title")} icon="📜">
      <p>{t("story.intro")}</p>
      <div className="actions">
        <LinkButton href="/geschichte" label={t("story.open")} />
      </div>
    </Card>
  );
}

export function StoryPage() {
  const { t, i18n } = useTranslation();
  const couple = useCouple();
  const cfg = useConfig();
  const paired = couple.me?.status === "paired";
  const [story, setStory] = useState<StoryView | null>(null);
  const [days, setDays] = useState<SpecialDay[] | null>(null);
  useEffect(() => {
    if (!paired) return;
    let alive = true;
    void api.story().then((s) => alive && setStory(s), () => undefined);
    void api.days().then((d) => alive && setDays(d.days), () => alive && setDays([]));
    return () => {
      alive = false;
    };
  }, [paired, couple.daysTick]);

  if (!paired) {
    return (
      <Card title={t("story.title")} icon="📜">
        <p>{t("story.notPaired")}</p>
      </Card>
    );
  }
  if (!story || !days || !cfg.view) {
    return (
      <Card title={t("story.title")} icon="📜">
        <Skeleton lines={3} label={t("common.loading")} />
      </Card>
    );
  }
  const items: { key: string; date: string; label: string }[] = [];
  const since = (cfg.view.shared.rituals as { since?: string } | undefined)?.since;
  if (since) items.push({ key: "since", date: since, label: t("story.since") });
  if (story.pairedOn) items.push({ key: "paired", date: story.pairedOn, label: t("story.paired", { app: appName() }) });
  for (const m of story.milestones) items.push({ key: `m${m.n}`, date: m.date, label: m.n === 1 ? t("story.first") : t("story.milestone", { count: m.n }) });
  for (const d of days) if (d.agreed && d.date.length === 10) items.push({ key: d.id, date: d.date, label: d.title });
  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const fmt = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="grid">
      <Card title={t("story.title")} icon="📜">
        <p>{t("story.intro")}</p>
        <ol className="story" aria-label={t("story.list")}>
          {items.map((x) => (
            <li key={x.key}>
              <time dateTime={x.date}>{fmt.format(Date.parse(`${x.date}T12:00:00`))}</time>
              <span>{x.label}</span>
            </li>
          ))}
        </ol>
        <p className="muted">{t("story.revealed", { count: story.revealed })}</p>
        <p className="muted">{t("story.daysHint")}</p>
      </Card>
    </div>
  );
}
