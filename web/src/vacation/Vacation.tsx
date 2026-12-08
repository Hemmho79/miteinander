// Shared vacation planning under "Plan" (F-88.8, A-25). Each person marks wishes privately,
// both are revealed at the same time, the matches become a proposal that applies only after
// both confirmed it. The own leave quota stays private.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { COUNTRIES, SUBDIVISIONS, holidaysBetween, parse, weekday, type Region } from "../../../server/src/shared/holidays";
import type { Quota, VacationPlanView, WorkSettingsData } from "../../../server/src/shared/vacation";
import { Card, LinkButton, Segmented, Skeleton } from "../components/ui";
import { useNames } from "../config/useConfig";
import { useCouple } from "../couple/CoupleContext";
import { FIVE_DAYS, SIX_DAYS, bridges, leaveDays, monthEnd, monthStart, ranges, type Bridge } from "./calc";
import { Calendar, Legend, type DayInfo, type Heart } from "./Calendar";
import { toIcs } from "./ics";
import { usePaid } from "../plus/paid";
import { schoolDays, type SchoolDays } from "./school";
import { useVacation, type VacationBackend } from "./useVacation";

const DEFAULT_SETTINGS: WorkSettingsData = { region: "DE", workdays: FIVE_DAYS, halfDays: false };

function useFmt() {
  const { i18n } = useTranslation();
  const lang = i18n.language.startsWith("en") ? "en" : "de";
  return useMemo(() => {
    const day = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const wd = new Intl.DateTimeFormat(lang, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    const month = new Intl.DateTimeFormat(lang, { month: "long", year: "numeric", timeZone: "UTC" });
    const num = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
    return {
      range: (a: string, b: string) => (a === b ? day.format(parse(a)) : day.formatRange(parse(a), parse(b))),
      weekdayDate: (d: string) => wd.format(parse(d)),
      monthRange: (a: string, b: string) => (a === b ? month.format(parse(`${a}-01`)) : month.formatRange(parse(`${a}-01`), parse(`${b}-01`))),
      num: (n: number) => num.format(n),
      date: (ms: number) => new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", year: "numeric" }).format(ms),
    };
  }, [lang]);
}

export function VacationPage() {
  const v = useVacation();
  const { t } = useTranslation();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = v.plans?.find((p) => p.id === openId) ?? null;

  if (v.plans === null) return <Skeleton lines={4} label={t("common.loading")} />;
  if (open) return <PlanView v={v} plan={open} back={() => setOpenId(null)} />;
  return (
    <div className="grid">
      <Intro v={v} />
      {v.plans.map((p) => (
        <PlanCard key={p.id} plan={p} onOpen={() => setOpenId(p.id)} />
      ))}
      {!v.locked && <NewPlan v={v} onCreated={setOpenId} />}
      <Disclaimer />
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

/** Both confirmed the current proposal: the round is settled (F-82, F-91). */
function settled(p: VacationPlanView): boolean {
  return p.phase === "revealed" && p.proposalVersion > 0 && p.me.acked && p.partner.acked;
}

function phaseOf(p: VacationPlanView): "marking" | "revealed" | "confirmed" {
  return settled(p) ? "confirmed" : p.phase;
}

function PlanCard(props: { plan: VacationPlanView; onOpen: () => void }) {
  const { t } = useTranslation();
  const f = useFmt();
  const p = props.plan;
  const phase = phaseOf(p);
  return (
    <Card title={t("vacation.planTitle", { range: f.monthRange(p.from, p.to) })} icon="🗓️" chip={t(`vacation.phase.${phase}`)}>
      <p>{t(`vacation.phaseBody.${phase}`)}</p>
      {p.round > 1 && <p className="muted">{t("vacation.round", { n: p.round })}</p>}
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

function PlanView(props: { v: VacationBackend; plan: VacationPlanView; back: () => void }) {
  const { v, plan } = props;
  const { t } = useTranslation();
  const f = useFmt();
  const names = useNames();
  const partnerName = names.partner || t("solo.partnerDefault");
  const mine = plan.me.settings ?? DEFAULT_SETTINGS;
  const partner = plan.partner.settings;
  const revealed = plan.phase === "revealed";
  const phase = phaseOf(plan);
  const from = monthStart(plan.from);
  const to = monthEnd(plan.to);
  const [editProposal, setEditProposal] = useState<Set<string> | null>(null);
  const readOnly = v.locked;

  const ownHol = useMemo(() => holidaysBetween([mine.region], from, to), [mine.region, from, to]);
  const otherHol = useMemo(() => (partner ? holidaysBetween([partner.region], from, to) : new Map()), [partner, from, to]);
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
  const proposed = useMemo(() => new Set(editProposal ?? plan.proposal ?? []), [editProposal, plan.proposal]);
  const planned = useMemo(() => new Set(plan.confirmed ?? []), [plan.confirmed]);
  const earlier = useMemo(() => new Set(plan.earlier), [plan.earlier]);
  // F-91: hearts, not squares. While the proposal is edited only earlier rounds are fixed.
  const heart = (d: string): Heart => {
    if (editProposal) return earlier.has(d) ? "planned" : proposed.has(d) ? "proposed" : null;
    if (planned.has(d)) return "planned";
    return revealed && proposed.has(d) ? "proposed" : null;
  };
  const holidayName = (id: string) => t(`vacation.holiday.${id}`);

  const info = (d: string): DayInfo => {
    const own = (ownHol.get(d) ?? []).map((h) => holidayName(h.id));
    const other = revealed ? (otherHol.get(d) ?? []).map((h: { id: string }) => holidayName(h.id)).filter((n: string) => !own.includes(n)) : [];
    return {
      holidays: [...own, ...other.map((n: string) => t("vacation.cal.onlyPartner", { name: n, partner: partnerName }))],
      school: Boolean(school?.days.has(d)),
      mine: wishes.has(d),
      partner: revealed && partnerWishes.has(d),
      heart: heart(d),
      workday: mine.workdays.includes(weekday(d)) && !ownHol.has(d),
    };
  };

  const toggleWish = (d: string) => {
    const next = new Set(wishes);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    void v.setMine(plan.id, { wishes: [...next] });
  };
  const toggleShared = (d: string) => {
    const next = new Set(editProposal ?? []);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    setEditProposal(next);
  };
  const marking = !revealed && !readOnly;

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
        <StatusCard v={v} plan={plan} partnerName={partnerName} phase={phase} />
        <SettingsCard v={v} plan={plan} />
        <QuotaCard plan={plan} settings={mine} />
        {!revealed && plan.confirmed && <ConfirmedCard plan={plan} partnerName={partnerName} mine={plan.me.settings ?? DEFAULT_SETTINGS} />}
        {revealed && (
          <ProposalCard
            v={v}
            plan={plan}
            partnerName={partnerName}
            mine={mine}
            editing={editProposal}
            onEdit={() => setEditProposal(new Set(plan.proposal ?? []))}
            onCancel={() => setEditProposal(null)}
            onSave={async () => {
              if (editProposal) await v.propose(plan.id, [...editProposal]);
              setEditProposal(null);
            }}
          />
        )}
      </div>

      <Card title={revealed ? (editProposal ? t("vacation.calEditTitle") : t("vacation.calSharedTitle")) : t("vacation.calTitle")} icon="📅">
        <p>{marking ? (plan.round > 1 ? t("vacation.calBodyRound") : t("vacation.calBodyMarking", { name: partnerName })) : editProposal ? t("vacation.calBodyEdit") : revealed ? t("vacation.calBodyRevealed") : ""}</p>
        {school && school.missingYears.length > 0 && <p className="muted">{t("vacation.schoolMissing", { years: school.missingYears.join(", ") })}</p>}
        <Legend partnerName={partnerName} revealed={revealed} proposed={revealed} planned={planned.size > 0 || earlier.size > 0} />
        <Calendar
          from={plan.from}
          to={plan.to}
          info={info}
          onToggle={marking ? toggleWish : editProposal && !readOnly ? toggleShared : null}
          pressed={(d) => (editProposal ? editProposal.has(d) : wishes.has(d))}
          partnerName={partnerName}
          label={t("vacation.calLabel")}
        />
        {marking && <RangeAdder plan={plan} onAdd={(days, add) => v.setMine(plan.id, { wishes: add ? [...new Set([...wishes, ...days])] : [...wishes].filter((d) => !days.includes(d)) })} />}
      </Card>

      <div className="grid">
        {marking && <BridgesCard settings={mine} from={from} to={to} wishes={wishes} onTake={(b) => v.setMine(plan.id, { wishes: [...new Set([...wishes, ...b.leave])] })} />}
        <ExportCard plan={plan} partnerName={partnerName} />
      </div>
      <DeleteCard v={v} plan={plan} back={props.back} />
      <Disclaimer />
    </div>
  );
}

function StatusCard(props: { v: VacationBackend; plan: VacationPlanView; partnerName: string; phase: "marking" | "revealed" | "confirmed" }) {
  const { t } = useTranslation();
  const { plan, v } = props;
  const name = props.partnerName;
  if (props.phase !== "marking")
    return (
      <Card title={t(`vacation.phase.${props.phase}`)} icon={props.phase === "confirmed" ? "💞" : "🎉"} chip={plan.round > 1 ? t("vacation.round", { n: plan.round }) : undefined}>
        <p>{t(`vacation.phaseBody.${props.phase}`)}</p>
      </Card>
    );
  return (
    <Card title={plan.round > 1 ? t("vacation.statusTitleRound") : t("vacation.statusTitle")} icon="🤫" chip={plan.partner.done ? t("vacation.partnerDone", { name }) : t("vacation.partnerMarking", { name })}>
      <p>{plan.me.done ? t("vacation.youDone", { name }) : t("vacation.statusBody", { name })}</p>
      {!v.locked && (
        <div className="actions">
          {plan.me.done ? (
            <button type="button" className="button-secondary" onClick={() => void v.setDone(plan.id, false)}>
              {t("vacation.undoDone")}
            </button>
          ) : (
            <button type="button" className="button-primary" onClick={() => void v.setDone(plan.id, true)}>
              {t("vacation.done")}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}

function regionLabel(t: (k: string) => string, r: Region) {
  const [c, s] = r.split("-");
  return s ? t(`vacation.region.${c}-${s}`) : t(`vacation.region.${c}`);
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
  const planned = leaveDays(props.plan.confirmed ?? props.plan.me.wishes, props.settings);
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
          <dt>{props.plan.confirmed ? t("vacation.plannedShared") : t("vacation.planned")}</dt>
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
    </Card>
  );
}

function DayList(props: { days: string[] }) {
  const { t } = useTranslation();
  const f = useFmt();
  return props.days.length === 0 ? (
    <p>{t("vacation.noDays")}</p>
  ) : (
    <ul className="range-list">
      {ranges(props.days).map((r) => (
        <li key={r.from}>{f.range(r.from, r.to)}</li>
      ))}
    </ul>
  );
}

/** The shared plan over all rounds (F-82, F-91); actions only when the current round is settled. */
function ConfirmedCard(props: { plan: VacationPlanView; partnerName: string; mine: WorkSettingsData; children?: ReactNode }) {
  const { t } = useTranslation();
  const f = useFmt();
  const { plan } = props;
  const confirmed = plan.confirmed ?? [];
  const partnerSettings = plan.partner.settings;
  return (
    <Card title={t("vacation.confirmedTitle")} icon="💞" chip={t("vacation.phase.confirmed")}>
      <DayList days={confirmed} />
      <p>
        {t("vacation.youNeed", { n: f.num(leaveDays(confirmed, props.mine)) })}
        {partnerSettings ? ` ${t("vacation.partnerNeeds", { name: props.partnerName, n: f.num(leaveDays(confirmed, partnerSettings)) })}` : ""}
      </p>
      {props.children}
    </Card>
  );
}

function ProposalCard(props: {
  v: VacationBackend;
  plan: VacationPlanView;
  partnerName: string;
  mine: WorkSettingsData;
  editing: Set<string> | null;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const { plan, v } = props;
  const name = props.partnerName;
  const proposal = plan.proposal ?? [];
  const current = settled(plan);
  const later = plan.round > 1;
  return (
    <>
      {plan.confirmed && (
        <ConfirmedCard plan={plan} partnerName={name} mine={props.mine}>
          {current && !v.locked && !props.editing && (
            <>
              <p className="muted">{t("vacation.moreDaysBody")}</p>
              <div className="actions">
                <button type="button" className="button-primary" onClick={() => void v.nextRound(plan.id, plan.round)}>
                  {t("vacation.moreDays")}
                </button>
                <button type="button" className="button-secondary" onClick={props.onEdit}>
                  {t("vacation.proposalChange")}
                </button>
              </div>
            </>
          )}
        </ConfirmedCard>
      )}
      {(!current || props.editing) && (
        <Card
          title={t("vacation.proposalTitle")}
          icon="🤝"
          chip={plan.me.acked ? t("vacation.waitingFor", { name }) : later ? t("vacation.round", { n: plan.round }) : undefined}
        >
          <p>{proposal.length ? t(later ? "vacation.proposalBodyRound" : "vacation.proposalBody") : t(later ? "vacation.proposalEmptyRound" : "vacation.proposalEmpty")}</p>
          {props.editing ? (
            <>
              <DayList days={[...props.editing].sort()} />
              <div className="actions">
                <button type="button" className="button-primary" onClick={() => void props.onSave()}>
                  {t("vacation.proposalSave")}
                </button>
                <button type="button" className="button-text" onClick={props.onCancel}>
                  {t("plus.keep")}
                </button>
              </div>
            </>
          ) : (
            <>
              <DayList days={proposal} />
              {plan.partner.acked && !plan.me.acked && <p>{t("vacation.partnerAgreed", { name })}</p>}
              {!v.locked && (
                <div className="actions">
                  {!plan.me.acked && proposal.length > 0 && (
                    <button type="button" className="button-primary" onClick={() => void v.accept(plan.id, plan.proposalVersion)}>
                      {t("vacation.accept")}
                    </button>
                  )}
                  <button type="button" className="button-secondary" onClick={props.onEdit}>
                    {t("vacation.proposalChange")}
                  </button>
                </div>
              )}
            </>
          )}
        </Card>
      )}
    </>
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
  const list = plan.confirmed ?? plan.me.wishes;
  const title = plan.confirmed ? t("vacation.icsShared") : t("vacation.icsMine");
  const ics = () => toIcs(ranges(list).map((r) => ({ ...r, title })));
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
      <p>{plan.confirmed ? t("vacation.exportShared") : t("vacation.exportMine")}</p>
      <div className="print-only">
        <h3>{t("vacation.planTitle", { range: f.monthRange(plan.from, plan.to) })}</h3>
        <ul>
          {ranges(list).map((r) => (
            <li key={r.from}>{f.range(r.from, r.to)}</li>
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
