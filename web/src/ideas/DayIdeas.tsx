// Three ideas for an agreed heart day (F-93, M17a), with the reason (only what both like), a
// place from the region pack with a rough travel time, plan B for bad weather, "Nicht für uns"
// (a veto without a sender) and "Andere Ideen". Device-only filter: step-free ideas.
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { navigate } from "../router";
import { rank, reasons, type Idea } from "../../../server/src/shared/ideas";
import type { VacationPlanView } from "../../../server/src/shared/vacation";
import { api } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { usePreferences } from "../prefs/usePreferences";
import { feasible, loadPack, placeFor, type Match, type Pack } from "./places";
import { useIdeas } from "./useIdeas";

function Link(props: { to: string; children: string }) {
  return (
    <a
      href={props.to}
      onClick={(e) => {
        e.preventDefault();
        navigate(props.to);
      }}
    >
      {props.children}
    </a>
  );
}

const SHOWN = 3;
const STEP_FREE_KEY = "mt.ideasStepFree";
const BUDGET = ["€0", "€", "€€", "€€€"] as const;

export function DayIdeas(props: { plan: VacationPlanView; day: string }) {
  const { t, i18n } = useTranslation();
  const en = i18n.language.startsWith("en");
  const prefs = usePreferences();
  const ideas = useIdeas(props.plan, props.day);
  const [pack, setPack] = useState<Pack | null>(null);
  const [stepFree, setStepFree] = useState(() => localStorage.getItem(STEP_FREE_KEY) === "1");
  const [hidden, setHidden] = useState<Idea | null>(null);
  const region = prefs.region;
  const home = prefs.home ?? null;
  const travel = prefs.view?.travelTogether ?? null;
  const together = useMemo(() => prefs.view?.together ?? [], [prefs.view]);

  useEffect(() => {
    let alive = true;
    if (region) void loadPack(region).then((p) => alive && setPack(p));
    else setPack(null);
    return () => {
      alive = false;
    };
  }, [region]);

  const shown = useMemo(() => {
    if (!ideas.ideas) return null;
    const ranked = rank(ideas.catalogue, ideas.ideas.map((i) => i.id), together, null);
    return ranked
      .filter((i) => !stepFree || i.stepFree)
      .filter((i) => feasible(i, pack, home, travel, props.day))
      .slice(0, SHOWN);
  }, [ideas.ideas, ideas.catalogue, together, stepFree, pack, home, travel, props.day]);

  const toggleStepFree = (on: boolean) => {
    setStepFree(on);
    localStorage.setItem(STEP_FREE_KEY, on ? "1" : "0");
  };
  const veto = async (idea: Idea) => {
    await ideas.veto(idea.id);
    setHidden(idea);
  };

  return (
    <section className="day-ideas" aria-labelledby="day-ideas-title">
      <h4 id="day-ideas-title" className="sub-title">
        {t("ideas.title")}
      </h4>
      {!region && (
        <p className="muted small">
          {t("ideas.noRegion")} <Link to="/profile">{t("ideas.toPreferences")}</Link>
        </p>
      )}
      {region && pack === null && <p className="muted small">{t("ideas.noPack")}</p>}
      {hidden && (
        <p role="status" className="idea-hidden">
          {t("ideas.hidden", { title: hidden[en ? "en" : "de"].title })}{" "}
          <button
            type="button"
            className="button-text"
            onClick={() => {
              void ideas.unveto(hidden.id);
              setHidden(null);
            }}
          >
            {t("ideas.undo")}
          </button>
        </p>
      )}
      {ideas.error && <p role="alert">{ideas.error === "plus_required" ? t("ideas.plus") : t("ideas.error")}</p>}
      {shown === null && !ideas.error && <p className="muted small">{t("ideas.loading")}</p>}
      {shown && shown.length === 0 && <p>{t("ideas.none")}</p>}
      {shown && shown.length > 0 && (
        <ul className="idea-list">
          {shown.map((idea) => (
            <IdeaCard key={idea.id} idea={idea} match={placeFor(idea, pack, home, travel, props.day)} together={together} en={en} planB={ideas.catalogue.find((i) => i.id === idea.planB) ?? null} onVeto={() => void veto(idea)} />
          ))}
        </ul>
      )}
      <div className="actions">
        {ideas.round < ideas.maxRounds - 1 ? (
          <button type="button" className="button-secondary" onClick={ideas.more}>
            {t("ideas.more")}
          </button>
        ) : (
          <p className="muted small">{t("ideas.noMore")}</p>
        )}
      </div>
      <label className="check small">
        <input type="checkbox" checked={stepFree} onChange={(e) => toggleStepFree(e.target.checked)} />
        <span>{t("ideas.stepFree")}</span>
      </label>
      <p className="muted small">
        <Link to="/sources">{t("ideas.sources")}</Link>
      </p>
    </section>
  );
}

function IdeaCard(props: { idea: Idea; match: Match | null; together: readonly string[]; en: boolean; planB: Idea | null; onVeto: () => void }) {
  const { t } = useTranslation();
  const { idea, match, en } = props;
  const text = idea[en ? "en" : "de"];
  const why = reasons(idea, props.together);
  const titleId = `idea-${idea.id}`;
  return (
    <li className="idea-card" aria-labelledby={titleId}>
      <h5 id={titleId} className="idea-title">
        {text.title}
      </h5>
      <p>{text.text}</p>
      {match && <PlaceLine match={match} en={en} />}
      <p className="idea-meta small">
        <span>{t(`ideas.budget.${idea.budget}`, { sign: BUDGET[idea.budget] })}</span>
        <span>{t(`ideas.setting.${idea.setting}`)}</span>
      </p>
      {why.length > 0 && <p className="idea-why small">{t("ideas.why", { list: why.map((id) => t(`prefs.item.${id}`)).join(", ") })}</p>}
      {props.planB && <p className="muted small">{t("ideas.planB", { title: props.planB[en ? "en" : "de"].title })}</p>}
      <div className="actions">
        <button type="button" className="button-text" onClick={props.onVeto} aria-describedby={titleId}>
          {t("ideas.veto")}
        </button>
      </div>
    </li>
  );
}

function PlaceLine(props: { match: Match; en: boolean }) {
  const { t } = useTranslation();
  const couple = useCouple();
  const [reported, setReported] = useState(false);
  const { place, trip } = props.match;
  const name = props.en ? place.nameEn : place.nameDe;
  const report = async () => {
    // Couples report to the server (F-62); the solo mode sends nothing.
    if (couple.active) await api.report(`place:${place.id}`, "mistake").catch(() => undefined);
    setReported(true);
  };
  return (
    <div className="idea-place small">
      <p>
        <span aria-hidden="true">📍 </span>
        {t("ideas.place", { name, kind: t(`ideas.kind.${place.kind}`) })}
        {trip !== "unknown" && <> · {t(`ideas.trip.${trip.mode}`, { count: trip.minutes })}</>}
      </p>
      <p className="idea-place-links">
        <a href={`https://www.wikidata.org/wiki/${place.id}`} target="_blank" rel="noopener noreferrer">
          {t("ideas.aboutPlace", { name })}
        </a>
        {reported ? (
          <span role="status">{t("ideas.reported")}</span>
        ) : (
          <button type="button" className="button-text" onClick={() => void report()}>
            {t("ideas.report")}
          </button>
        )}
      </p>
    </div>
  );
}
