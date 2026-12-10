// Shared vacation planning under "Plan" (F-88.8, F-91, A-25). Each person plans on their own,
// then submits: from then on the other person sees the days live, until withdrawn. Days both
// chose are hearts and shared at once; what a heart becomes (vacation, day trip, date night)
// applies after both agreed (F-82). The own leave quota stays private.
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DayIdeas } from "../ideas/DayIdeas";
import { DayReview, localToday } from "../ideas/DayReview";
import { BudgetCard } from "./Budget";
import { ideaTitle, useCoupleIdeas } from "../ideas/useCoupleIdeas";
import { COUNTRIES, SUBDIVISIONS, addDays, holidaysBetween, parse, weekday, type Region } from "../../../server/src/shared/holidays";
import { DAY_KINDS, leaveCandidates, type DayKind, type DayKindView, type Quota, type VacationPlanView, type WorkSettingsData } from "../../../server/src/shared/vacation";
import { Card, LinkButton, Segmented, Skeleton } from "../components/ui";
import { useNames } from "../config/useConfig";
import { useCouple } from "../couple/CoupleContext";
import { BridgesShare } from "./BridgesShare";
import { ConsentCard } from "../share/ConsentCard";
import { drawMatchCard } from "../share/cards";
import { FIVE_DAYS, SIX_DAYS, bridges, leaveDays, monthEnd, monthStart, plannedLeave, ranges, type Bridge } from "./calc";
import { CalendarHome } from "./CalendarHome";
import { Calendar, KIND_ICON, Legend, type DayInfo } from "./Calendar";
import { toIcs } from "./ics";
import { TRADITIONS, loadTraditions, saveTraditions, supported, traditionDays, type Tradition } from "./traditions";
import { useVaultRestored } from "../couple/vault";
import { usePaid } from "../plus/paid";
import { schoolDays, type SchoolDays } from "./school";
import { useVacation, type VacationBackend } from "./useVacation";
import { regionLabel, useFmt } from "./format";

const DEFAULT_SETTINGS: WorkSettingsData = { region: "DE", workdays: FIVE_DAYS, halfDays: false };


export function VacationPage() {
  const v = useVacation();
  const { t } = useTranslation();
  const [openId, setOpenId] = useState<string | null>(null);
  // M20 (F-101): the setup runs once; "Brückentage & Kontingent" opens the tool for the calendar.
  const [setup, setSetup] = useState(false);
  // Skipped on this device: the setup does not come back by itself (it stays in the tool).
  const [skipped, setSkipped] = useState(() => readSkipped());
  const [traditions, setTraditions] = useTraditions();
  const partnerName = useNamesPartner();
  const open = v.plans?.find((p) => p.id === openId) ?? null;
  const main = v.plans?.find((p) => p.main) ?? null;

  if (v.plans === null) return <Skeleton lines={4} label={t("common.loading")} />;
  if (open) return <PlanView v={v} plan={open} back={() => setOpenId(null)} traditions={traditions} setTraditions={setTraditions} />;
  if (main && (setup || (!main.me.settings && skipped !== main.id)) && !v.locked)
    return (
      <Setup
        v={v}
        plan={main}
        onDone={() => {
          setSetup(false);
          if (!main.me.settings) {
            writeSkipped(main.id);
            setSkipped(main.id);
          }
        }}
      />
    );
  const others = v.plans.filter((p) => !p.main);
  return (
    <div className="stack">
      {(!main || v.locked) && (
        <div className="grid">
          <Intro v={v} />
          {!main && !v.locked && (
            <Card title={t("vacation.setup.title")} icon="🧭">
              <p>{t("vacation.setup.body")}</p>
              <div className="actions">
                <button
                  type="button"
                  className="button-primary"
                  onClick={() =>
                    void v.createMain().then((id) => {
                      if (id) setSetup(true);
                    })
                  }
                >
                  {t("vacation.setup.start")}
                </button>
              </div>
            </Card>
          )}
        </div>
      )}
      {main && <CalendarHome v={v} plan={main} settings={main.me.settings ?? DEFAULT_SETTINGS} traditions={traditions} onTool={() => setOpenId(main.id)} />}
      <div className="grid">
        {main && <TraditionsCard value={traditions} onChange={setTraditions} partnerName={partnerName} />}
        {others.length > 0 && (
          <Card title={t("vacation.othersTitle")} icon="🗂️">
            <p>{t("vacation.othersBody")}</p>
          </Card>
        )}
        {others.map((p) => (
          <PlanCard key={p.id} plan={p} onOpen={() => setOpenId(p.id)} />
        ))}
      </div>
      {main && !v.locked && (
        <details className="range-adder">
          <summary>{t("vacation.newPeriod")}</summary>
          <NewPlan v={v} onCreated={setOpenId} />
        </details>
      )}
      <Disclaimer />
    </div>
  );
}

const SKIP_KEY = "mt.planSetup";
function readSkipped(): string | null {
  try {
    return localStorage.getItem(SKIP_KEY);
  } catch {
    return null;
  }
}
function writeSkipped(id: string): void {
  try {
    localStorage.setItem(SKIP_KEY, id);
  } catch {
    /* storage unavailable: the setup comes back next time */
  }
}

/** F-95: feast days of further traditions, only on this device. */
function useTraditions(): [Tradition[], (list: Tradition[]) => void] {
  const [list, setList] = useState<Tradition[]>(loadTraditions);
  const restored = useVaultRestored();
  useEffect(() => {
    if (restored) setList(loadTraditions());
  }, [restored]);
  return [
    list,
    (next) => {
      saveTraditions(next);
      setList(next);
    },
  ];
}

function useNamesPartner(): string {
  const { t } = useTranslation();
  return useNames().partner || t("solo.partnerDefault");
}

/** M20 (F-101): the setup on the first visit: work week and quota, then bridge days. */
function Setup(props: { v: VacationBackend; plan: VacationPlanView; onDone: () => void }) {
  const { t } = useTranslation();
  const { v, plan } = props;
  const settings = plan.me.settings;
  const wishes = useMemo(() => new Set(plan.me.wishes), [plan.me.wishes]);
  const from = localToday() > monthStart(plan.from) ? localToday() : monthStart(plan.from);
  return (
    <div className="grid">
      <Card title={t("vacation.setup.title")} icon="🧭" chip={t(settings ? "vacation.setup.step2" : "vacation.setup.step1")}>
        <p>{settings ? t("vacation.setup.bridgesBody") : t("vacation.setup.settingsBody")}</p>
        <div className="actions">
          <button
            type="button"
            className={settings ? "button-primary" : "button-text"}
            onClick={props.onDone}
          >
            {settings ? t("vacation.setup.done") : t("vacation.setup.skip")}
          </button>
        </div>
      </Card>
      {!settings && <SettingsCard v={v} plan={plan} />}
      {settings && <BridgesCard settings={settings} from={from} to={monthEnd(plan.to)} wishes={wishes} onTake={(b) => v.setMine(plan.id, { wishes: [...new Set([...wishes, ...b.leave])] })} />}
    </div>
  );
}

function Intro(props: { v: VacationBackend }) {
  const { t } = useTranslation();
  const f = useFmt();
  const { v } = props;
  if (v.locked)
    return (
      <Card title={t("vacation.lockedTitle")} icon="🔒">
        <p>{v.mode === "couple" ? t("vacation.lockedCouple") : t("vacation.lockedSolo")}</p>
        {v.mode === "couple" && (
          <div className="actions">
            <LinkButton href="/plus" label={t("plus.open")} />
          </div>
        )}
      </Card>
    );
  return (
    <Card title={t("plan.vacationTitle")} icon="🏖️" chip={t("common.plus")}>
      <p>{t("plan.vacationBody")}</p>
      {v.mode === "solo" && (
        <p className="muted">{v.soloTrialEnds ? t("vacation.soloTrialUntil", { date: f.date(v.soloTrialEnds) }) : t("vacation.soloTrial")}</p>
      )}
    </Card>
  );
}

type PlanState = "planning" | "submitted" | "shared";

function stateOf(p: VacationPlanView): PlanState {
  if (!p.me.submitted) return "planning";
  return p.partner.submitted ? "shared" : "submitted";
}

function PlanCard(props: { plan: VacationPlanView; onOpen: () => void }) {
  const { t } = useTranslation();
  const f = useFmt();
  const p = props.plan;
  const state = stateOf(p);
  return (
    <Card title={t("vacation.planTitle", { range: f.monthRange(p.from, p.to) })} icon="🗓️" chip={t(`vacation.state.${state}`)}>
      <p>{t(`vacation.stateBody.${state}`)}</p>
      {p.matches.length > 0 && <p className="muted">{t("vacation.heartsCount", { count: p.matches.length })}</p>}
      <div className="actions">
        <button type="button" className="button-primary" onClick={props.onOpen}>
          {t("vacation.open")}
        </button>
      </div>
    </Card>
  );
}

function NewPlan(props: { v: VacationBackend; onCreated: (id: string) => void }) {
  const { t } = useTranslation();
  const year = new Date().getFullYear();
  const [from, setFrom] = useState(`${year + 1}-01`);
  const [to, setTo] = useState(`${year + 1}-12`);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card title={t("vacation.newTitle")} icon="✏️">
      <p>{props.v.mode === "couple" ? t("vacation.newBodyCouple") : t("vacation.newBodySolo")}</p>
      <form
        className="answer-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!from || !to || from > to) return setError(t("vacation.rangeInvalid"));
          const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5)) - Number(from.slice(5)) + 1;
          if (months > 24) return setError(t("vacation.rangeTooLong"));
          setError(null);
          setBusy(true);
          void props.v.create(from, to).then((id) => {
            setBusy(false);
            if (id) props.onCreated(id);
          });
        }}
      >
        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="vac-from">
              {t("vacation.from")}
            </label>
            <input id="vac-from" className="input" type="month" value={from} onChange={(e) => setFrom(e.target.value)} required />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="vac-to">
              {t("vacation.to")}
            </label>
            <input id="vac-to" className="input" type="month" value={to} onChange={(e) => setTo(e.target.value)} required />
          </div>
        </div>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy} aria-busy={busy || undefined}>
            {t("vacation.start")}
          </button>
        </div>
      </form>
    </Card>
  );
}

function Disclaimer() {
  const { t } = useTranslation();
  return (
    <p className="muted small">
      {t("vacation.disclaimer")} {t("vacation.localNote")} {t("vacation.dataCredit")}
    </p>
  );
}

// ---------- one plan ----------

function PlanView(props: { v: VacationBackend; plan: VacationPlanView; back: () => void; traditions: Tradition[]; setTraditions: (l: Tradition[]) => void }) {
  const { v, plan } = props;
  const { t } = useTranslation();
  const f = useFmt();
  const names = useNames();
  const partnerName = names.partner || t("solo.partnerDefault");
  const mine = plan.me.settings ?? DEFAULT_SETTINGS;
  const partner = plan.partner.settings;
  const from = monthStart(plan.from);
  const to = monthEnd(plan.to);
  const [selected, setSelected] = useState<string | null>(null);
  const readOnly = v.locked;

  const ownHol = useMemo(() => holidaysBetween([mine.region], from, to), [mine.region, from, to]);
  const otherHol = useMemo(() => (partner ? holidaysBetween([partner.region], from, to) : new Map()), [partner, from, to]);
  // F-95: only on this device, never sent.
  const { traditions, setTraditions } = props;
  const feasts = useMemo(() => traditionDays(traditions, from, to), [traditions, from, to]);
  const [school, setSchool] = useState<SchoolDays | null>(null);
  useEffect(() => {
    let alive = true;
    void schoolDays([mine.region], from, to).then((s) => alive && setSchool(s));
    return () => {
      alive = false;
    };
  }, [mine.region, from, to]);

  const wishes = useMemo(() => new Set(plan.me.wishes), [plan.me.wishes]);
  const partnerWishes = useMemo(() => new Set(plan.partner.wishes ?? []), [plan.partner.wishes]);
  const matches = useMemo(() => new Set(plan.matches), [plan.matches]);
  const kinds = useMemo(() => new Map(plan.kinds.map((k) => [k.day, k])), [plan.kinds]);
  const holidayName = (id: string) => t(`vacation.holiday.${id}`);
  // A day that is no longer shared closes its card.
  const open = selected && matches.has(selected) ? selected : null;

  const info = (d: string): DayInfo => {
    const own = (ownHol.get(d) ?? []).map((h) => holidayName(h.id));
    const other = (otherHol.get(d) ?? []).map((h: { id: string }) => holidayName(h.id)).filter((n: string) => !own.includes(n));
    const k = kinds.get(d);
    return {
      holidays: [...own, ...other.map((n: string) => t("vacation.cal.onlyPartner", { name: n, partner: partnerName }))],
      traditions: (feasts.get(d) ?? []).map((id) => t(`vacation.tradition.${id}`)),
      school: Boolean(school?.days.has(d)),
      mine: wishes.has(d),
      partner: partnerWishes.has(d),
      heart: matches.has(d) ? "planned" : null,
      kind: k ? { kind: k.kind, agreed: k.agreed } : null,
      workday: mine.workdays.includes(weekday(d)) && !ownHol.has(d),
    };
  };

  const toggleWish = (d: string) => {
    const next = new Set(wishes);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    void v.setMine(plan.id, { wishes: [...next] });
  };
  // A heart opens its card (what the day becomes); other days toggle the own wish.
  const onDay = (d: string) => (matches.has(d) ? setSelected(d) : toggleWish(d));
  const live = plan.me.submitted;

  return (
    <div className="plan-view">
      <div className="plan-head">
        <button type="button" className="button-text no-print" onClick={props.back}>
          {t("vacation.back")}
        </button>
        <h2 className="section-title">{t("vacation.planTitle", { range: f.monthRange(plan.from, plan.to) })}</h2>
      </div>
      {v.error && (
        <p className="field-error" role="alert">
          {v.error === "plus_required" ? t("vacation.lockedCouple") : v.error === "network" ? t("plus.network") : t("plus.error")}
        </p>
      )}
      <div className="grid">
        <StatusCard v={v} plan={plan} partnerName={partnerName} />
        <SettingsCard v={v} plan={plan} />
        <QuotaCard plan={plan} settings={mine} />
        {plan.matches.length > 0 && <SharedCard plan={plan} partnerName={partnerName} mine={mine} />}
        {plan.matches.length > 0 && <BudgetCard v={v} plan={plan} partnerName={partnerName} fmtDay={f.weekdayDate} />}
      </div>

      <Card title={t("vacation.calTitle")} icon="📅">
        <p>{readOnly ? "" : live ? t("vacation.calBodyLive", { name: partnerName }) : t("vacation.calBodyPrivate")}</p>
        {school && school.missingYears.length > 0 && <p className="muted">{t("vacation.schoolMissing", { years: school.missingYears.join(", ") })}</p>}
        <Legend partnerName={partnerName} revealed={plan.partner.submitted} proposed={false} planned={plan.matches.length > 0} kinds={plan.kinds.length > 0} traditions={traditions.length > 0} />
        <Calendar
          from={plan.from}
          to={plan.to}
          info={info}
          onToggle={readOnly ? null : onDay}
          pressed={(d) => wishes.has(d)}
          partnerName={partnerName}
          label={t("vacation.calLabel")}
        />
        {open && !readOnly && (
          <DayCard
            v={v}
            plan={plan}
            day={open}
            partnerName={partnerName}
            onRemoveWish={() => {
              toggleWish(open);
              setSelected(null);
            }}
            onClose={() => setSelected(null)}
          />
        )}
        {!readOnly && <RangeAdder plan={plan} onAdd={(days, add) => v.setMine(plan.id, { wishes: add ? [...new Set([...wishes, ...days])] : [...wishes].filter((d) => !days.includes(d)) })} />}
      </Card>

      <div className="grid">
        {!readOnly && <BridgesCard settings={mine} from={from} to={to} wishes={wishes} onTake={(b) => v.setMine(plan.id, { wishes: [...new Set([...wishes, ...b.leave])] })} />}
        <ExportCard plan={plan} partnerName={partnerName} />
        <TraditionsCard value={traditions} onChange={setTraditions} partnerName={partnerName} />
      </div>
      <DeleteCard v={v} plan={plan} back={props.back} />
      <Disclaimer />
    </div>
  );
}

/** F-95: which feast days of further traditions the calendar shows; only on this device. */
function TraditionsCard(props: { value: Tradition[]; onChange: (v: Tradition[]) => void; partnerName: string }) {
  const { t } = useTranslation();
  const available = TRADITIONS.filter(supported);
  return (
    <Card title={t("vacation.traditionsTitle")} icon="✨" chip={t("vacation.private")}>
      <p>{t("vacation.traditionsBody", { name: props.partnerName })}</p>
      <fieldset className="tradition-list">
        <legend className="visually-hidden">{t("vacation.traditionsTitle")}</legend>
        {available.map((id) => (
          <label key={id} className="check">
            <input
              type="checkbox"
              checked={props.value.includes(id)}
              onChange={(e) => props.onChange(e.target.checked ? TRADITIONS.filter((x) => x === id || props.value.includes(x)) : props.value.filter((x) => x !== id))}
            />
            {t(`vacation.tradition.${id}`)}
          </label>
        ))}
      </fieldset>
      <p className="muted small">{t("vacation.traditionsNote")}</p>
    </Card>
  );
}

function StatusCard(props: { v: VacationBackend; plan: VacationPlanView; partnerName: string }) {
  const { t } = useTranslation();
  const { plan, v } = props;
  const name = props.partnerName;
  const chip = plan.partner.submitted ? t("vacation.partnerSubmitted", { name }) : t("vacation.partnerPlanning", { name });
  if (!plan.me.submitted)
    return (
      <Card title={t("vacation.statusTitlePrivate")} icon="🤫" chip={chip}>
        <p>{t("vacation.statusBodyPrivate", { name })}</p>
        {!v.locked && (
          <div className="actions">
            <button type="button" className="button-primary" onClick={() => void v.setSubmitted(plan.id, true)}>
              {t("vacation.submit")}
            </button>
          </div>
        )}
      </Card>
    );
  // Withdrawing is always possible, also without Plus (E-02).
  return (
    <Card title={t("vacation.statusTitleSubmitted")} icon="📨" chip={chip}>
      <p>{t("vacation.statusBodySubmitted", { name })}</p>
      {!plan.partner.submitted && <p>{t("vacation.statusWaiting", { name })}</p>}
      <p className="muted">{t("vacation.withdrawHint", { name })}</p>
      <div className="actions">
        <button type="button" className="button-secondary" onClick={() => void v.setSubmitted(plan.id, false)}>
          {t("vacation.withdraw")}
        </button>
      </div>
    </Card>
  );
}

/** What a heart becomes (F-91): proposed by one person, applies once the other agreed (F-82). */
function DayCard(props: { v: VacationBackend; plan: VacationPlanView; day: string; partnerName: string; onRemoveWish: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const f = useFmt();
  const { v, plan, day } = props;
  const name = props.partnerName;
  const k = plan.kinds.find((x) => x.day === day) ?? null;
  const label = (kind: DayKind) => t(`vacation.kind.${kind}`);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [day]);
  const set = (kind: DayKind | null) => void v.setKind(plan.id, day, kind);
  let status: string;
  if (!k) status = t("vacation.day.none");
  else if (k.agreed) status = t("vacation.day.agreed", { kind: label(k.kind) });
  else if (k.byMe) status = t("vacation.day.pendingMine", { kind: label(k.kind), name });
  else status = t("vacation.day.pendingPartner", { kind: label(k.kind), name });
  return (
    <section className="day-card" ref={ref} tabIndex={-1} aria-labelledby="day-card-title">
      <h3 id="day-card-title" className="day-card-title">
        <span aria-hidden="true">💞 </span>
        {f.weekdayDate(day)}
      </h3>
      <p role="status">{status}</p>
      {k && !k.agreed && !k.byMe && (
        <div className="actions">
          <button type="button" className="button-primary" onClick={() => set(k.kind)}>
            {t("vacation.day.agree")}
          </button>
          <button type="button" className="button-secondary" onClick={() => set(null)}>
            {t("vacation.day.decline")}
          </button>
        </div>
      )}
      <fieldset className="kind-choice">
        <legend>{k ? t("vacation.day.change") : t("vacation.day.choose")}</legend>
        <div className="kind-options">
          {DAY_KINDS.map((kind) => (
            <button key={kind} type="button" className="kind-option" aria-pressed={k?.kind === kind} onClick={() => set(kind)}>
              <span aria-hidden="true">{KIND_ICON[kind]}</span> {label(kind)}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="muted small">{t("vacation.day.dateNote")}</p>
      {k?.agreed && day < localToday() && <DayReview v={v} plan={plan} day={day} partnerName={name} />}
      {k?.agreed && <DayIdeas v={v} plan={plan} day={day} partnerName={name} />}
      {k?.agreed && <MatchShare plan={plan} day={day} kind={k.kind} idea={k.idea?.agreed ? k.idea.id : null} partnerName={name} />}
      <div className="actions">
        {k && (k.agreed || k.byMe) && (
          <button type="button" className="button-text" onClick={() => set(null)}>
            {k.agreed ? t("vacation.day.remove") : t("vacation.day.withdrawKind")}
          </button>
        )}
        <button type="button" className="button-text" onClick={props.onRemoveWish}>
          {t("vacation.day.removeWish")}
        </button>
        <button type="button" className="button-text" onClick={props.onClose}>
          {t("vacation.day.close")}
        </button>
      </div>
    </section>
  );
}


function SettingsCard(props: { v: VacationBackend; plan: VacationPlanView }) {
  const { t, i18n } = useTranslation();
  const { plan, v } = props;
  const saved = plan.me.settings;
  const [s, setS] = useState<WorkSettingsData>(saved ?? DEFAULT_SETTINGS);
  const [total, setTotal] = useState(plan.me.quota ? String(plan.me.quota.total) : "");
  const [used, setUsed] = useState(plan.me.quota ? String(plan.me.quota.used) : "");
  const [editing, setEditing] = useState(!saved);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const preset = s.workdays.join() === FIVE_DAYS.join() ? "five" : s.workdays.join() === SIX_DAYS.join() ? "six" : "custom";
  const wdNames = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(i18n.language.startsWith("en") ? "en" : "de", { weekday: "long", timeZone: "UTC" });
    return [1, 2, 3, 4, 5, 6, 0].map((wd) => ({ wd, name: fmt.format(parse(`2024-01-0${wd === 0 ? 7 : wd}`)) }));
  }, [i18n.language]);

  if (!editing && saved)
    return (
      <Card title={t("vacation.settingsTitle")} icon="⚙️">
        <p>
          {regionLabel(t, saved.region)} · {t("vacation.workdaysCount", { n: saved.workdays.length })}
          {saved.halfDays ? ` · ${t("vacation.halfDaysShort")}` : ""}
        </p>
        {!v.locked && (
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setEditing(true)}>
              {t("vacation.change")}
            </button>
          </div>
        )}
      </Card>
    );

  const num = (x: string) => (x.trim() === "" ? null : Number(x.replace(",", ".")));
  return (
    <Card title={t("vacation.settingsTitle")} icon="⚙️">
      <p>{t("vacation.settingsBody")}</p>
      <form
        className="answer-form"
        onSubmit={(e) => {
          e.preventDefault();
          const tot = num(total);
          const us = num(used);
          let quota: Quota | null = null;
          if (tot !== null || us !== null) {
            const q = { total: tot ?? 0, used: us ?? 0 };
            const ok = (n: number) => Number.isFinite(n) && n >= 0 && n <= 366 && Math.round(n * 2) === n * 2;
            if (!ok(q.total) || !ok(q.used)) return setError(t("vacation.quotaInvalid"));
            quota = q;
          }
          if (s.workdays.length === 0) return setError(t("vacation.workdaysInvalid"));
          setError(null);
          void v.setMine(plan.id, { settings: s, quota }).then(() => {
            setStatus(t("config.saved"));
            setEditing(false);
          });
        }}
      >
        <div className="field">
          <label className="field-label" htmlFor="vac-region">
            {t("vacation.regionLabel")}
          </label>
          <select id="vac-region" className="input" value={s.region} onChange={(e) => setS({ ...s, region: e.target.value })}>
            {COUNTRIES.map((c) => (
              <optgroup key={c} label={t(`vacation.region.${c}`)}>
                <option value={c}>{t("vacation.nationwide", { country: t(`vacation.region.${c}`) })}</option>
                {SUBDIVISIONS[c].map((sub) => (
                  <option key={sub} value={`${c}-${sub}`}>
                    {t(`vacation.region.${c}-${sub}`)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="field">
          <span className="field-label" id="vac-wd-label">
            {t("vacation.workdaysLabel")}
          </span>
          <Segmented
            label={t("vacation.workdaysLabel")}
            value={preset}
            options={[
              { value: "five", label: t("vacation.five") },
              { value: "six", label: t("vacation.six") },
              { value: "custom", label: t("vacation.custom") },
            ]}
            onChange={(p) => setS({ ...s, workdays: p === "five" ? FIVE_DAYS : p === "six" ? SIX_DAYS : s.workdays })}
          />
          {preset === "custom" && (
            <fieldset className="weekday-list" aria-labelledby="vac-wd-label">
              {wdNames.map(({ wd, name }) => (
                <label key={wd} className="check">
                  <input
                    type="checkbox"
                    checked={s.workdays.includes(wd)}
                    onChange={(e) => setS({ ...s, workdays: e.target.checked ? [...s.workdays, wd].sort() : s.workdays.filter((x) => x !== wd) })}
                  />
                  {name}
                </label>
              ))}
            </fieldset>
          )}
        </div>
        <label className="check">
          <input type="checkbox" checked={s.halfDays} onChange={(e) => setS({ ...s, halfDays: e.target.checked })} />
          {t("vacation.halfDays")}
        </label>
        <div className="field-row">
          <div className="field">
            <label className="field-label" htmlFor="vac-total">
              {t("vacation.total")}
            </label>
            <input id="vac-total" className="input input-num" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="vac-used">
              {t("vacation.usedBefore")}
            </label>
            <input id="vac-used" className="input input-num" inputMode="decimal" value={used} onChange={(e) => setUsed(e.target.value)} />
          </div>
        </div>
        <p className="muted field-hint">{t("vacation.quotaPrivate")}</p>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-primary">
            {t("vacation.save")}
          </button>
          {saved && (
            <button type="button" className="button-text" onClick={() => setEditing(false)}>
              {t("plus.keep")}
            </button>
          )}
        </div>
        <p className="muted" role="status">
          {status}
        </p>
      </form>
    </Card>
  );
}

function QuotaCard(props: { plan: VacationPlanView; settings: WorkSettingsData }) {
  const { t } = useTranslation();
  const f = useFmt();
  const q = props.plan.me.quota;
  // An agreed date night is an evening: it costs no leave (F-91).
  const planned = plannedLeave(props.plan.me.wishes, props.plan.me.halves, props.plan.kinds, props.settings, props.plan.me.comp);
  if (!q)
    return (
      <Card title={t("vacation.quotaTitle")} icon="🧮">
        <p>{t("vacation.quotaEmpty", { n: f.num(planned) })}</p>
      </Card>
    );
  const left = q.total - q.used - planned;
  return (
    <Card title={t("vacation.quotaTitle")} icon="🧮" chip={t("vacation.private")}>
      <dl className="quota">
        <div>
          <dt>{t("vacation.total")}</dt>
          <dd>{f.num(q.total)}</dd>
        </div>
        <div>
          <dt>{t("vacation.usedBefore")}</dt>
          <dd>{f.num(q.used)}</dd>
        </div>
        <div>
          <dt>{t("vacation.planned")}</dt>
          <dd>{f.num(planned)}</dd>
        </div>
        <div className={left < 0 ? "quota-over" : ""}>
          <dt>{t("vacation.left")}</dt>
          <dd>{f.num(left)}</dd>
        </div>
      </dl>
      {left < 0 && <p className="field-error">{t("vacation.over")}</p>}
    </Card>
  );
}

function RangeAdder(props: { plan: VacationPlanView; onAdd: (days: string[], add: boolean) => Promise<void> }) {
  const { t } = useTranslation();
  const min = monthStart(props.plan.from);
  const max = monthEnd(props.plan.to);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = (add: boolean) => {
    if (!a || !b || b < a || a < min || max < b) return setError(t("vacation.rangeDaysInvalid"));
    setError(null);
    const list: string[] = [];
    for (let d = a; d <= b; d = new Date(parse(d).getTime() + 86_400_000).toISOString().slice(0, 10)) list.push(d);
    void props.onAdd(list, add).then(() => {
      setA("");
      setB("");
    });
  };
  return (
    <details className="range-adder">
      <summary>{t("vacation.rangeTitle")}</summary>
      <div className="field-row">
        <div className="field">
          <label className="field-label" htmlFor="vac-a">
            {t("vacation.rangeFrom")}
          </label>
          <input id="vac-a" className="input" type="date" min={min} max={max} value={a} onChange={(e) => setA(e.target.value)} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="vac-b">
            {t("vacation.rangeTo")}
          </label>
          <input id="vac-b" className="input" type="date" min={min} max={max} value={b} onChange={(e) => setB(e.target.value)} />
        </div>
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button-secondary" onClick={() => submit(true)}>
          {t("vacation.rangeAdd")}
        </button>
        <button type="button" className="button-text" onClick={() => submit(false)}>
          {t("vacation.rangeRemove")}
        </button>
      </div>
    </details>
  );
}

function BridgesCard(props: { settings: WorkSettingsData; from: string; to: string; wishes: Set<string>; onTake: (b: Bridge) => Promise<void> }) {
  const { t } = useTranslation();
  const f = useFmt();
  const list = useMemo(() => bridges(props.settings, props.from, props.to), [props.settings, props.from, props.to]);
  return (
    <Card title={t("vacation.bridgesTitle")} icon="🌉">
      {list.length === 0 ? (
        <p>{t("vacation.bridgesNone")}</p>
      ) : (
        <ul className="bridge-list">
          {list.map((b) => {
            const taken = b.leave.every((d) => props.wishes.has(d));
            return (
              <li key={b.leave.join()} className="bridge">
                <div>
                  <p className="bridge-main">{t("vacation.bridgeMain", { leave: f.num(b.cost), free: b.free })}</p>
                  <p className="muted">
                    {t("vacation.bridgeDays", { days: b.leave.map(f.weekdayDate).join(", "), range: f.range(b.from, b.to) })}
                  </p>
                </div>
                {taken ? (
                  <span className="chip">{t("vacation.bridgeTaken")}</span>
                ) : (
                  <button
                    type="button"
                    className="button-secondary"
                    aria-label={t("vacation.bridgeTakeLabel", { days: b.leave.map(f.weekdayDate).join(", ") })}
                    onClick={() => void props.onTake(b)}
                  >
                    {t("vacation.bridgeTake")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <BridgesShare
        list={list}
        title={t("cards.bridgesPlanTitle", { range: f.monthRange(props.from.slice(0, 7), props.to.slice(0, 7)), region: regionLabel(t, props.settings.region) })}
        fileName={`brueckentage-${props.from.slice(0, 7)}.png`}
      />
    </Card>
  );
}

/** Ranges of consecutive shared days with the same agreed kind and the same agreed idea (F-97). */
function kindRanges(days: string[], kinds: DayKindView[], titleOf: (id: string) => string | null = () => null) {
  const of = new Map(kinds.filter((k) => k.agreed).map((k) => [k.day, k]));
  const out: { from: string; to: string; kind: DayKind | null; idea: string | null }[] = [];
  for (const d of [...new Set(days)].sort()) {
    const k = of.get(d);
    const kind = k?.kind ?? null;
    const idea = k?.idea?.agreed ? titleOf(k.idea.id) : null;
    const last = out[out.length - 1];
    if (last && last.kind === kind && last.idea === idea && addDays(last.to, 1) === d) last.to = d;
    else out.push({ from: d, to: d, kind, idea });
  }
  return out;
}

/** The date-match card of a heart day (M18c, F-94): only for a couple, with paid Plus and both. */
export function MatchShare(props: { plan: VacationPlanView; day: string; kind: DayKind; idea: string | null; partnerName: string }) {
  const { t, i18n } = useTranslation();
  const couple = useCouple();
  const titleOf = useIdeaTitles();
  if (!couple.active) return null;
  const date = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(parse(props.day));
  const idea = props.idea ? titleOf(props.idea) : null;
  const kind = t(`vacation.kind.${props.kind}`);
  return (
    <section className="day-share" aria-labelledby="match-share-title">
      <h4 id="match-share-title" className="sub-title">
        {t("cards.matchTitle")}
      </h4>
      <ConsentCard
        subject={`match:${props.plan.id}:${props.day}`}
        partner={props.partnerName}
        intro={t("cards.matchIntro", { name: props.partnerName })}
        fileName={`miteinander-${props.day}.png`}
        alt={t("cards.matchAlt", { date, kind })}
        draw={() => drawMatchCard({ byline: t("cards.byline"), date, kind, idea, appName: t("app.name") })}
      />
    </section>
  );
}

/** Titles of catalogue and own ideas for the plan list and the calendar file. */
function useIdeaTitles() {
  const { i18n } = useTranslation();
  const ci = useCoupleIdeas();
  const en = i18n.language.startsWith("en");
  return (id: string) => (ci.view ? ideaTitle(id, ci.catalogue, ci.view.own, en) : null);
}

/** The shared plan (F-91): the days both chose, with what they became. */
function SharedCard(props: { plan: VacationPlanView; partnerName: string; mine: WorkSettingsData }) {
  const { t } = useTranslation();
  const f = useFmt();
  const { plan } = props;
  const leave = leaveCandidates(plan.matches, plan.kinds);
  const partnerSettings = plan.partner.settings;
  const titleOf = useIdeaTitles();
  return (
    <Card title={t("vacation.confirmedTitle")} icon="💞" chip={t("vacation.heartsCount", { count: plan.matches.length })}>
      <ul className="range-list">
        {kindRanges(plan.matches, plan.kinds, titleOf).map((r) => (
          <li key={r.from}>
            {f.range(r.from, r.to)}
            {r.kind && (
              <>
                {" · "}
                <span aria-hidden="true">{KIND_ICON[r.kind]} </span>
                {t(`vacation.kind.${r.kind}`)}
                {r.idea && `: ${r.idea}`}
              </>
            )}
          </li>
        ))}
      </ul>
      <p>
        {t("vacation.youNeed", { n: f.num(leaveDays(leave, props.mine)) })}
        {partnerSettings ? ` ${t("vacation.partnerNeeds", { name: props.partnerName, n: f.num(leaveDays(leave, partnerSettings)) })}` : ""}
      </p>
      <p className="muted">{t("vacation.sharedHint")}</p>
    </Card>
  );
}

function ExportCard(props: { plan: VacationPlanView; partnerName: string }) {
  const { t } = useTranslation();
  const paid = usePaid();
  const couple = useCouple();
  // Exports, printing and sharing need paid Plus, not the trial (M11, Entscheidung des Auftraggebers).
  if (!paid) {
    return (
      <Card title={t("vacation.exportTitle")} icon="📤" chip={t("share.chip")}>
        <p>{couple.active ? t("vacation.exportPlus") : t("vacation.exportPlusSolo")}</p>
        {couple.active && (
          <div className="actions">
            <LinkButton href="/plus" label={t("share.toPlus")} secondary />
          </div>
        )}
      </Card>
    );
  }
  return <ExportActions {...props} />;
}

function ExportActions(props: { plan: VacationPlanView; partnerName: string }) {
  const { t } = useTranslation();
  const f = useFmt();
  const { plan } = props;
  const shared = plan.matches.length > 0;
  const list = shared ? plan.matches : plan.me.wishes;
  const title = shared ? t("vacation.icsShared") : t("vacation.icsMine");
  const titleOf = useIdeaTitles();
  // The agreed kind is the event title (F-91), e.g. "Date Night", with the agreed idea (F-97).
  const events = shared
    ? kindRanges(list, plan.kinds, titleOf).map((r) => ({ from: r.from, to: r.to, title: r.kind ? `${t(`vacation.kind.${r.kind}`)}${r.idea ? `: ${r.idea}` : ""}` : title }))
    : ranges(list).map((r) => ({ ...r, title }));
  const ics = () => toIcs(events);
  const fileName = `urlaub-${plan.from}-${plan.to}.ics`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([ics()], { type: "text/calendar" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };
  const file = () => new File([ics()], fileName, { type: "text/calendar" });
  const canShare = typeof navigator.canShare === "function" && list.length > 0 && navigator.canShare({ files: [file()] });
  return (
    <Card title={t("vacation.exportTitle")} icon="📤">
      <p>{shared ? t("vacation.exportShared") : t("vacation.exportMine")}</p>
      <div className="print-only">
        <h3>{t("vacation.planTitle", { range: f.monthRange(plan.from, plan.to) })}</h3>
        <ul>
          {events.map((r) => (
            <li key={r.from}>
              {f.range(r.from, r.to)} · {r.title}
            </li>
          ))}
        </ul>
      </div>
      <div className="actions no-print">
        <button type="button" className="button-secondary" disabled={list.length === 0} onClick={download}>
          {t("vacation.ics")}
        </button>
        <button type="button" className="button-secondary" onClick={() => window.print()}>
          {t("vacation.print")}
        </button>
        {canShare && (
          <button type="button" className="button-secondary" onClick={() => void navigator.share({ files: [file()], title }).catch(() => undefined)}>
            {t("vacation.share")}
          </button>
        )}
      </div>
    </Card>
  );
}

function DeleteCard(props: { v: VacationBackend; plan: VacationPlanView; back: () => void }) {
  const { t } = useTranslation();
  const { mode } = props.v;
  const [ask, setAsk] = useState(false);
  const couple = useCouple();
  return (
    <div className="no-print">
      {ask ? (
        <div className="confirm-box" role="group" aria-label={t("vacation.deleteTitle")}>
          <p>{mode === "couple" && couple.active ? t("vacation.deleteBodyCouple") : t("vacation.deleteBody")}</p>
          <div className="actions">
            <button
              type="button"
              className="button-danger"
              autoFocus
              onClick={() => void props.v.remove(props.plan.id).then(props.back)}
            >
              {t("vacation.deleteConfirm")}
            </button>
            <button type="button" className="button-text" onClick={() => setAsk(false)}>
              {t("plus.keep")}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="button-text" onClick={() => setAsk(true)}>
          {t("vacation.delete")}
        </button>
      )}
    </div>
  );
}
