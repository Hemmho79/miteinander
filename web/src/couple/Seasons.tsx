// Seasonal packs (F-94, M18d): Advent (1 to 24 December) and Valentine's week (8 to 14 February).
// A shared value like the topic packs (F-82): one person proposes, it applies once the other agrees,
// either can end it at once. Free, and it says nothing about the relationship, so no consent step.
// A seasonal day stays open for a few days for the person who has not answered it: no streaks, no
// counters, nobody is reminded of the other person's missing answer.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { useCouple } from "./CoupleContext";
import { ApiFailure, type SeasonDay } from "./api";
import { SEASONS, SEASON_DAYS, CATCH_UP_DAYS, addDays, questionText, seasonDay, type Season } from "../../../server/src/shared/logic";
import { questionById } from "../solo/questions";
import { AnswerForm, RevealedAnswers, useLang } from "../solo/ui";
import { toEntry, useCouplePartnerName, voices } from "./ui";
import { useBusy } from "../config/fields";
import { proposeIfChanged, Shared } from "../config/Steps";
import { useConfig } from "../config/useConfig";
import { navigate as navigateTo } from "../router";

const ICON: Record<Season, string> = { advent: "🕯️", valentine: "💝" };

/** "Advent calendar, door 4" above a seasonal question. */
export function SeasonLine(props: { season: SeasonDay | null | undefined }) {
  const { t } = useTranslation();
  if (!props.season) return null;
  return (
    <p className="season-line">
      <span aria-hidden="true">{ICON[props.season.name]}</span> {t(`seasons.line.${props.season.name}`, { day: props.season.day })}
    </p>
  );
}

/** The open seasonal day, only for the person who has not answered it (M18d). */
export function CatchUpCard() {
  const { t, i18n } = useTranslation();
  const lang = useLang();
  const { today, plus, answerCatchUp, refresh } = useCouple();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const open = today?.catchUp;
  const q = open ? questionById(open.questionId) : undefined;
  if (done) {
    return (
      <Card title={t("seasons.doneTitle")} icon="✅">
        <p role="status">{t("seasons.doneBody")}</p>
      </Card>
    );
  }
  // After the trial only reading stays (A-21): nothing to answer here then.
  if (!open || !q || (plus !== null && !plus.plus)) return null;
  const until = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long" }).format(
    new Date(`${addDays(open.date, CATCH_UP_DAYS)}T12:00:00`),
  );
  return (
    <Card title={t(`seasons.open.${open.season.name}`, { day: open.season.day })} icon={ICON[open.season.name]} id="catchup">
      <p className="muted">{t("seasons.openBody", { date: until })}</p>
      <p className="question-preview">{questionText(q, lang, open.variant)}</p>
      {q.status !== "approved" && <p className="draft-note">{t("solo.draftNote")}</p>}
      <AnswerForm
        q={q}
        onSubmit={(v) => {
          setError(null);
          answerCatchUp(open.date, v)
            .then(() => setDone(true))
            .catch((e: unknown) => (e instanceof ApiFailure && e.code === "plus_required" ? void refresh() : setError(t("couple.saveError"))));
        }}
      />
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </Card>
  );
}

/** Choosing the seasonal packs together (settings). */
export function SeasonsCard() {
  const { t } = useTranslation();
  const cfg = useConfig();
  const view = cfg.view;
  const cur = (view?.proposals.seasons?.byMe ? view.proposals.seasons.value : view?.shared.seasons) as { list?: Season[] } | undefined;
  const [list, setList] = useState<Season[]>(cur?.list ?? []);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useBusy();
  if (!view || cfg.mode !== "couple" || !view.partner) return null;

  return (
    <Card title={t("seasons.title")} icon="🗓️" chip={t("seasons.chip")}>
      <form
        className="answer-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          void run(async () => {
            if (list.length > 0) await proposeIfChanged(cfg, "seasons", { list: [...list].sort() });
            else if (view.shared.seasons) await cfg.remove("seasons");
          }).then((ok) => ok && setSaved(true));
        }}
      >
        <p>{t("seasons.intro")}</p>
        <fieldset className="step-fields" disabled={busy}>
          <legend className="field-label">{t("seasons.legend")}</legend>
          <div className="option-list">
            {SEASONS.map((s) => (
              <label key={s} className="option option-detail">
                <input type="checkbox" checked={list.includes(s)} onChange={(e) => setList((l) => (e.target.checked ? [...l, s] : l.filter((x) => x !== s)))} />
                <span>
                  <span className="option-name">{t(`seasons.name.${s}`)}</span>
                  <span className="muted option-desc">{t(`seasons.desc.${s}`)}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="muted">{t("seasons.catchUpNote", { count: CATCH_UP_DAYS })}</p>
        </fieldset>
        <Shared field="seasons" />
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy} aria-busy={busy || undefined}>
            {t("seasons.propose")}
          </button>
        </div>
        <p className="muted" role="status">
          {saved ? t("config.saved") : ""}
        </p>
      </form>
    </Card>
  );
}

/** Days before a season when Today starts to offer it. */
const OFFER_DAYS = 7;

/** The season running today or starting within a week, if any. */
export function upcomingSeason(today: string): Season | null {
  return SEASONS.find((s) => seasonDay(s, today) !== null || seasonDay(s, addDays(today, OFFER_DAYS)) !== null) ?? null;
}

const offerKey = (s: Season, today: string) => `mt.seasonOffer.${s}.${today.slice(0, 4)}`;

/**
 * On Today, around a season: offers the pack until both chose it. Shows a proposal of the other
 * person to agree or decline. Can be hidden on this device for this season.
 */
export function SeasonOffer() {
  const { t } = useTranslation();
  const cfg = useConfig();
  const { today } = useCouple();
  const { busy, error, run } = useBusy();
  const date = today?.date;
  const season = date ? upcomingSeason(date) : null;
  const [hidden, setHidden] = useState(() => {
    try {
      return Boolean(season && date && localStorage.getItem(offerKey(season, date)) === "off");
    } catch {
      return false;
    }
  });
  const view = cfg.view;
  if (!season || !date || hidden || !view || cfg.mode !== "couple" || !view.partner) return null;
  const agreed = view.shared.seasons?.list ?? [];
  const proposal = view.proposals.seasons;
  if (agreed.includes(season) && !proposal) return null;
  const hide = () => {
    try {
      localStorage.setItem(offerKey(season, date), "off");
    } catch {
      /* storage unavailable: hide for this view only */
    }
    setHidden(true);
  };
  return (
    <Card title={t(`seasons.offerTitle.${season}`)} icon={ICON[season]} chip={t("seasons.chip")}>
      <p>{t(`seasons.offerBody.${season}`)}</p>
      {proposal ? (
        <Shared field="seasons" />
      ) : (
        <>
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button
              type="button"
              className="button-secondary"
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={() => void run(() => proposeIfChanged(cfg, "seasons", { list: [...new Set([...agreed, season])].sort() }))}
            >
              {t(`seasons.offerPropose.${season}`)}
            </button>
            <button type="button" className="button-text quiz-hint-hide" onClick={hide}>
              {t("seasons.offerHide")}
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

/** The date of a season's day in a year (day 1 = first day of the season). */
function seasonDate(season: Season, year: string, day: number): string {
  return season === "advent" ? `${year}-12-${String(day).padStart(2, "0")}` : addDays(`${year}-02-08`, day - 1);
}

type Door = "today" | "open" | "opened" | "closed" | "missed";

/**
 * The season as a calendar (M18d): Advent with 24 doors, Valentine's week with 7. Past doors you
 * both answered are opened and show the day; today's door leads to the question; a door you can
 * still catch up is marked; future doors stay shut (no peeking). Missed doors are simply shut:
 * no counters, no streaks.
 */
export function SeasonCalendar() {
  const { t, i18n } = useTranslation();
  const lang = useLang();
  const { today, history, loadHistory } = useCouple();
  const partner = useCouplePartnerName();
  const [picked, setPicked] = useState<number | null>(null);
  // A season chosen after today's question was answered starts tomorrow; show it already (M18d).
  const season = today?.season?.name ?? today?.seasonStarts?.name ?? null;
  useEffect(() => {
    if (season) void loadHistory();
  }, [season, loadHistory]);
  if (!today || !season) return null;
  const year = today.date.slice(0, 4);
  const days = Array.from({ length: SEASON_DAYS[season] }, (_, i) => i + 1);
  const byDate = new Map((history ?? []).map((d) => [d.date, d]));
  const state = (n: number): Door => {
    const date = seasonDate(season, year, n);
    if (date === today.date) return today.season ? "today" : "closed";
    if (date > today.date) return "closed";
    if (today.catchUp?.date === date) return "open";
    const d = byDate.get(date);
    return d?.season?.name === season && d.revealed && (d.mine || d.partner) ? "opened" : "missed";
  };
  const chosen = picked !== null ? byDate.get(seasonDate(season, year, picked)) : undefined;
  const q = chosen ? questionById(chosen.questionId) : undefined;
  const fmt = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long" });

  return (
    <Card title={t(`seasons.calendarTitle.${season}`)} icon={ICON[season]}>
      {today.seasonStarts && <p>{t(`seasons.startsTomorrow.${season}`)}</p>}
      <ol className={`season-doors season-doors-${season}`}>
        {days.map((n) => {
          const st = state(n);
          const label = t(`seasons.door.${st}`, { day: n });
          const pressed = st === "opened" ? picked === n : undefined;
          const go = () => {
            if (st === "today") return void navigateTo("/question");
            if (st === "open") return document.getElementById("catchup")?.scrollIntoView({ behavior: "smooth", block: "start" });
            if (st === "opened") setPicked(picked === n ? null : n);
          };
          return (
            <li key={n}>
              <button
                type="button"
                className={`season-door is-${st}`}
                aria-label={label}
                aria-pressed={pressed}
                aria-disabled={st === "closed" || st === "missed" || undefined}
                onClick={st === "closed" || st === "missed" ? undefined : go}
              >
                <span aria-hidden="true">{n}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="muted season-legend">{t("seasons.doorLegend")}</p>
      {chosen && q && (
        <div className="season-detail" aria-live="polite">
          <p className="date-line">{fmt.format(new Date(`${chosen.date}T12:00:00`))}</p>
          <p className="question-preview">{questionText(q, lang, chosen.variant)}</p>
          <RevealedAnswers day={toEntry(chosen)} q={q} partnerName={partner} voices={voices(chosen)} />
        </div>
      )}
    </Card>
  );
}
