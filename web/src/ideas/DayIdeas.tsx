// Three ideas for an agreed heart day (F-93, M17a), with the reason (only what both like), a
// place from the region pack with a rough travel time, plan B for bad weather, "Nicht für uns"
// (a veto without a sender) and "Andere Ideen". Device-only filter: step-free ideas.
// M17b (F-97): the plan of the day (proposal and consent), hearts, the ideas both kept, own
// ideas and "Programm ansehen" as a plain link.
import { IdeaLink } from "./IdeaLink";
import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { navigate } from "../router";
import { BUDGETS, OWN_TEXT_MAX, OWN_TITLE_MAX, rank, reasons, type Budget, type Idea, type OwnIdeaData, type OwnIdeaView } from "../../../server/src/shared/ideas";
import { DAY_KINDS, type DayKind, type VacationPlanView } from "../../../server/src/shared/vacation";
import type { VacationBackend } from "../vacation/useVacation";
import { api } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { usePreferences } from "../prefs/usePreferences";
import { feasible, loadPack, placeFor, type Match, type Pack } from "./places";
import { useIdeas } from "./useIdeas";
import { ideaTitle, useCoupleIdeas, type CoupleIdeas } from "./useCoupleIdeas";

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
/** Places with a programme of their own (F-97). */
const PROGRAMME_KINDS = new Set(["cinema", "theatre", "planetarium"]);

export function DayIdeas(props: { v: VacationBackend; plan: VacationPlanView; day: string; partnerName: string }) {
  const { t, i18n } = useTranslation();
  const en = !i18n.language.startsWith("de"); // content exists in de and en; other languages read the English text
  const prefs = usePreferences();
  const ideas = useIdeas(props.plan, props.day);
  const ci = useCoupleIdeas();
  const kind = props.plan.kinds.find((k) => k.day === props.day && k.agreed)?.kind ?? null;
  const planned = props.plan.kinds.find((k) => k.day === props.day)?.idea ?? null;
  const propose = (id: string | null) => void props.v.setDayIdea(props.plan.id, props.day, id);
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
    // M17c: tags of ideas both found "schön" weigh a little more.
    const loved = props.plan.reviews
      .filter((r) => r.mine?.rating === "good" && r.partner?.rating === "good")
      .flatMap((r) => ideas.catalogue.find((i) => i.id === props.plan.kinds.find((k) => k.day === r.day)?.idea?.id)?.tags ?? []);
    const ranked = rank(ideas.catalogue, ideas.ideas.map((i) => i.id), together, null, loved);
    return ranked
      .filter((i) => !stepFree || i.stepFree)
      .filter((i) => feasible(i, pack, home, travel, props.day))
      .slice(0, SHOWN);
  }, [ideas.ideas, ideas.catalogue, together, stepFree, pack, home, travel, props.day, props.plan]);

  const toggleStepFree = (on: boolean) => {
    setStepFree(on);
    localStorage.setItem(STEP_FREE_KEY, on ? "1" : "0");
  };
  const veto = async (idea: Idea) => {
    await ideas.veto(idea.id);
    setHidden(idea);
  };

  const liked = new Set(ci.view?.liked ?? []);
  const shared = {
    liked,
    plannedId: planned?.id ?? null,
    onLike: (id: string, on: boolean) => void ci.like(id, on),
    onPropose: (id: string) => propose(id),
  };
  return (
    <>
      <DayPlan ci={ci} planned={planned} en={en} partnerName={props.partnerName} onSet={propose} />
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
              <IdeaCard
                key={idea.id}
                idea={idea}
                match={placeFor(idea, pack, home, travel, props.day)}
                together={together}
                en={en}
                planB={ideas.catalogue.find((i) => i.id === idea.planB) ?? null}
                onVeto={() => void veto(idea)}
                {...shared}
              />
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
      {kind && <OurIdeas ci={ci} kind={kind} en={en} partnerName={props.partnerName} {...shared} />}
    </>
  );
}

/** The plan of the day (F-97): proposal and consent like the kind of the day (F-82). */
function DayPlan(props: { ci: CoupleIdeas; planned: { id: string; byMe: boolean; agreed: boolean } | null; en: boolean; partnerName: string; onSet: (id: string | null) => void }) {
  const { t } = useTranslation();
  const p = props.planned;
  const title = p && props.ci.view ? ideaTitle(p.id, props.ci.catalogue, props.ci.view.own, props.en) : null;
  const name = props.partnerName;
  return (
    <section className="day-plan" aria-labelledby="day-plan-title">
      <h4 id="day-plan-title" className="sub-title">
        {t("ideas.plan.title")}
      </h4>
      {!p || !title ? (
        <p className="muted small">{t("ideas.plan.none")}</p>
      ) : p.agreed ? (
        <>
          <p className="day-plan-idea">
            <span aria-hidden="true">📌 </span>
            {t("ideas.plan.agreed", { title })}
          </p>
          <div className="actions">
            <button type="button" className="button-text" onClick={() => props.onSet(null)}>
              {t("ideas.plan.remove")}
            </button>
          </div>
        </>
      ) : p.byMe ? (
        <>
          <p>{t("ideas.plan.pendingMine", { title, name })}</p>
          <div className="actions">
            <button type="button" className="button-text" onClick={() => props.onSet(null)}>
              {t("ideas.plan.withdraw")}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>{t("ideas.plan.pendingPartner", { title, name })}</p>
          <div className="actions">
            <button type="button" className="button-primary" onClick={() => props.onSet(p.id)}>
              {t("ideas.plan.agree")}
            </button>
            <button type="button" className="button-secondary" onClick={() => props.onSet(null)}>
              {t("ideas.plan.decline")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

interface Shared {
  liked: Set<string>;
  plannedId: string | null;
  onLike: (id: string, on: boolean) => void;
  onPropose: (id: string) => void;
}

/** Heart and "propose for this day" for one idea. */
function IdeaActions(props: Shared & { id: string; titleId: string; children?: ReactNode }) {
  const { t } = useTranslation();
  const on = props.liked.has(props.id);
  return (
    <div className="actions idea-actions">
      <button type="button" className="button-text idea-heart" aria-pressed={on} aria-describedby={props.titleId} onClick={() => props.onLike(props.id, !on)}>
        <span aria-hidden="true">{on ? "❤️" : "🤍"} </span>
        {on ? t("ideas.liked") : t("ideas.like")}
      </button>
      {props.plannedId === props.id ? (
        <span className="chip">{t("ideas.plan.chip")}</span>
      ) : (
        <button type="button" className="button-secondary" aria-describedby={props.titleId} onClick={() => props.onPropose(props.id)}>
          {t("ideas.plan.propose")}
        </button>
      )}
      {props.children}
    </div>
  );
}

/** Ideas both kept and own ideas of this kind (F-97). */
function OurIdeas(props: Shared & { ci: CoupleIdeas; kind: DayKind; en: boolean; partnerName: string }) {
  const { t } = useTranslation();
  const { ci, kind, en } = props;
  const [editing, setEditing] = useState<OwnIdeaView | "new" | null>(null);
  const v = ci.view;
  if (!v) return null;
  const vetoed = new Set(v.vetoed);
  const matched = new Set(v.matched);
  const catalogue = v.matched.map((id) => ci.catalogue.find((i) => i.id === id)).filter((i): i is Idea => Boolean(i) && i!.area === kind);
  const own = v.own.filter((o) => o.area === kind && !vetoed.has(o.id));
  return (
    <section className="our-ideas" aria-labelledby="our-ideas-title">
      <h4 id="our-ideas-title" className="sub-title">
        {t("ideas.ours.title")}
      </h4>
      <p className="muted small">{t("ideas.ours.hint")}</p>
      {catalogue.length === 0 && own.length === 0 && <p className="small">{t("ideas.ours.none")}</p>}
      {(catalogue.length > 0 || own.length > 0) && (
        <ul className="our-list">
          {catalogue.map((idea) => (
            <li key={idea.id} className="our-item">
              <p className="idea-title" id={`our-${idea.id}`}>
                <span aria-hidden="true">💞 </span>
                {idea[en ? "en" : "de"].title}
              </p>
              <IdeaActions {...props} id={idea.id} titleId={`our-${idea.id}`} />
            </li>
          ))}
          {own.map((o) => (
            <li key={o.id} className="our-item">
              <p className="idea-title" id={`our-${o.id}`}>
                {matched.has(o.id) && <span aria-hidden="true">💞 </span>}
                {o.title}
              </p>
              {o.text && <p className="small">{o.text}</p>}
              <p className="idea-meta small">
                <span>{o.byMe ? t("ideas.own.byMe") : t("ideas.own.byPartner", { name: props.partnerName })}</span>
                <span>{t(`ideas.budget.${o.budget}`, { sign: BUDGET[o.budget] })}</span>
              </p>
              <IdeaActions {...props} id={o.id} titleId={`our-${o.id}`}>
                {o.byMe && (
                  <button type="button" className="button-text" aria-describedby={`our-${o.id}`} onClick={() => setEditing(o)}>
                    {t("ideas.own.edit")}
                  </button>
                )}
              </IdeaActions>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <OwnIdeaForm
          kind={kind}
          idea={editing === "new" ? null : editing}
          onCancel={() => setEditing(null)}
          onSave={async (data) => {
            if (editing === "new") await ci.create(data);
            else await ci.update(editing.id, data);
            setEditing(null);
          }}
          onDelete={
            editing === "new"
              ? undefined
              : async () => {
                  await ci.remove(editing.id);
                  setEditing(null);
                }
          }
        />
      ) : (
        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => setEditing("new")}>
            {t("ideas.own.add")}
          </button>
        </div>
      )}
      {ci.error && <p role="alert">{ci.error === "plus_required" ? t("ideas.plus") : t("ideas.error")}</p>}
    </section>
  );
}

function OwnIdeaForm(props: { kind: DayKind; idea: OwnIdeaView | null; onSave: (d: OwnIdeaData) => Promise<void>; onCancel: () => void; onDelete?: () => Promise<void> }) {
  const { t } = useTranslation();
  const id = useId();
  const [title, setTitle] = useState(props.idea?.title ?? "");
  const [text, setText] = useState(props.idea?.text ?? "");
  const [area, setArea] = useState<DayKind>(props.idea?.area ?? props.kind);
  const [budget, setBudget] = useState<Budget>(props.idea?.budget ?? 0);
  const [missing, setMissing] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setMissing(true);
      return;
    }
    void props.onSave({ area, budget, title, text });
  };
  return (
    <form className="own-idea-form" onSubmit={submit} noValidate aria-labelledby={`${id}-h`}>
      <h5 id={`${id}-h`} className="idea-title">
        {props.idea ? t("ideas.own.editTitle") : t("ideas.own.addTitle")}
      </h5>
      <p className="muted small">{t("ideas.own.note")}</p>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-title`}>
          {t("ideas.own.titleLabel")}
        </label>
        <input
          id={`${id}-title`}
          className="input"
          value={title}
          maxLength={OWN_TITLE_MAX}
          required
          aria-invalid={missing && !title.trim()}
          aria-describedby={missing && !title.trim() ? `${id}-err` : undefined}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      {missing && !title.trim() && (
        <p id={`${id}-err`} role="alert" className="field-error">
          {t("ideas.own.titleMissing")}
        </p>
      )}
      <div className="field">
        <label className="field-label" htmlFor={`${id}-textLabel`}>
          {t("ideas.own.textLabel")}
        </label>
        <textarea id={`${id}-textLabel`} className="textarea" value={text} maxLength={OWN_TEXT_MAX} rows={3} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-areaLabel`}>
          {t("ideas.own.areaLabel")}
        </label>
        <select id={`${id}-areaLabel`} className="input" value={area} onChange={(e) => setArea(e.target.value as DayKind)}>
          {DAY_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`vacation.kind.${k}`)}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-budgetLabel`}>
          {t("ideas.own.budgetLabel")}
        </label>
        <select id={`${id}-budgetLabel`} className="input" value={budget} onChange={(e) => setBudget(Number(e.target.value) as Budget)}>
          {BUDGETS.map((b) => (
            <option key={b} value={b}>
              {t(`ideas.budget.${b}`, { sign: BUDGET[b] })}
            </option>
          ))}
        </select>
      </div>
      <div className="actions">
        <button type="submit" className="button-primary">
          {t("ideas.own.save")}
        </button>
        <button type="button" className="button-text" onClick={props.onCancel}>
          {t("ideas.own.cancel")}
        </button>
        {props.onDelete && (
          <button type="button" className="button-text" onClick={() => void props.onDelete!()}>
            {t("ideas.own.delete")}
          </button>
        )}
      </div>
    </form>
  );
}

function IdeaCard(props: Shared & { idea: Idea; match: Match | null; together: readonly string[]; en: boolean; planB: Idea | null; onVeto: () => void }) {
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
      <IdeaActions {...props} id={idea.id} titleId={titleId}>
        <button type="button" className="button-text" onClick={props.onVeto} aria-describedby={titleId}>
          {t("ideas.veto")}
        </button>
        <IdeaLink id={idea.id} title={text.title} describedBy={titleId} />
      </IdeaActions>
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
        {place.website && PROGRAMME_KINDS.has(place.kind) && (
          <a href={place.website} target="_blank" rel="noopener noreferrer">
            {t("ideas.programme")}
            <span className="visually-hidden"> {t("ideas.programmeNote", { name })}</span>
          </a>
        )}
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
