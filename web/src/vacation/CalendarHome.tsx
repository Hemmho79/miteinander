// M20 (F-101): the plan as a calendar. After a short setup (region, work days, quota, bridge
// days), "Plan" opens a month calendar. A tap on a day opens its sheet: propose a date night,
// an outing or a vacation, agree to what the other person proposed, take the own day off whole
// or half. An event applies once both agreed (F-82). The own quota stays private; the other
// person sees only "has the day off" on event days. The bridge-day tool stays one tap away.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DayIdeas } from "../ideas/DayIdeas";
import { DayReview, localToday } from "../ideas/DayReview";
import { addDays, holidaysBetween, weekday } from "../../../server/src/shared/holidays";
import { DAY_KINDS, MAX_EVENT_DAYS, addMonths, type DayKind, type DayKindView, type LeaveChoice, type VacationPlanView, type WorkSettingsData } from "../../../server/src/shared/vacation";
import { Card, Segmented } from "../components/ui";
import { useNames } from "../config/useConfig";
import { costOf, monthEnd, monthStart, plannedLeave } from "./calc";
import { Calendar, KIND_ICON, Legend, type DayInfo } from "./Calendar";
import { schoolDays, type SchoolDays } from "./school";
import { traditionDays, type Tradition } from "./traditions";
import type { VacationBackend } from "./useVacation";
import { useFmt } from "./format";
import { MatchShare } from "./Vacation";

/** The current month on this device. */
function thisMonth(): string {
  return localToday().slice(0, 7);
}

/** The days of the event block a day belongs to: the same kind, state and proposer, day by day. */
function blockOf(day: string, kinds: Map<string, DayKindView>): string[] {
  const k = kinds.get(day);
  if (!k?.direct) return [day];
  const same = (d: string) => {
    const x = kinds.get(d);
    return Boolean(x && x.direct && x.kind === k.kind && x.agreed === k.agreed && x.byMe === k.byMe);
  };
  let a = day;
  while (same(addDays(a, -1))) a = addDays(a, -1);
  let b = day;
  while (same(addDays(b, 1))) b = addDays(b, 1);
  return [a, b];
}

export function CalendarHome(props: {
  v: VacationBackend;
  plan: VacationPlanView;
  settings: WorkSettingsData;
  traditions: Tradition[];
  onTool: () => void;
}) {
  const { v, plan, settings } = props;
  const { t } = useTranslation();
  const f = useFmt();
  const names = useNames();
  const partnerName = names.partner || t("solo.partnerDefault");
  const clamp = (m: string) => (m < plan.from ? plan.from : m > plan.to ? plan.to : m);
  const [month, setMonth] = useState(() => clamp(thisMonth()));
  const [selected, setSelected] = useState<string | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const from = monthStart(month);
  const to = monthEnd(month);
  const readOnly = v.locked;

  const ownHol = useMemo(() => holidaysBetween([settings.region], from, to), [settings.region, from, to]);
  const feasts = useMemo(() => traditionDays(props.traditions, from, to), [props.traditions, from, to]);
  const [school, setSchool] = useState<SchoolDays | null>(null);
  useEffect(() => {
    let alive = true;
    void schoolDays([settings.region], from, to).then((s) => alive && setSchool(s));
    return () => {
      alive = false;
    };
  }, [settings.region, from, to]);

  const wishes = useMemo(() => new Set(plan.me.wishes), [plan.me.wishes]);
  const halves = useMemo(() => new Set(plan.me.halves), [plan.me.halves]);
  const partnerFree = useMemo(() => new Set([...(plan.partner.wishes ?? []), ...plan.partner.free]), [plan.partner]);
  const matches = useMemo(() => new Set(plan.matches), [plan.matches]);
  const kinds = useMemo(() => new Map(plan.kinds.map((k) => [k.day, k])), [plan.kinds]);
  const planned = plannedLeave(plan.me.wishes, plan.me.halves, plan.kinds, settings, plan.me.comp);
  const q = plan.me.quota;

  const info = (d: string): DayInfo => {
    const k = kinds.get(d);
    return {
      holidays: (ownHol.get(d) ?? []).map((h) => t(`vacation.holiday.${h.id}`)),
      traditions: (feasts.get(d) ?? []).map((id) => t(`vacation.tradition.${id}`)),
      school: Boolean(school?.days.has(d)),
      mine: false,
      partner: false,
      off: wishes.has(d) ? "full" : halves.has(d) ? "half" : undefined,
      partnerFree: partnerFree.has(d),
      heart: matches.has(d) ? "planned" : null,
      kind: k ? { kind: k.kind, agreed: k.agreed, ...(k.time ? { time: k.time } : {}) } : null,
      workday: settings.workdays.includes(weekday(d)) && !ownHol.has(d),
    };
  };

  return (
    <div className="stack">
      <Card title={t("vacation.home.title")} icon="📅" chip={q ? t("vacation.private") : undefined}>
        <p>{readOnly ? t("vacation.home.bodyLocked") : t("vacation.home.body")}</p>
        <p className="quota-line">
          {q
            ? t("vacation.home.quota", { total: f.num(q.total - q.used), planned: f.num(planned), left: f.num(q.total - q.used - planned) })
            : t("vacation.home.quotaNone")}
        </p>
        <div className="actions">
          <button type="button" className="button-secondary" onClick={props.onTool}>
            {t("vacation.home.tool")}
          </button>
        </div>
      </Card>
      <Card title={f.monthRange(month, month)} icon="🗓️">
        <div className="month-nav">
          <button type="button" className="button-secondary" aria-label={t("vacation.home.prev")} disabled={month <= plan.from} onClick={() => setMonth(clamp(addMonths(month, -1)))}>
            <span aria-hidden="true">‹</span>
          </button>
          <button type="button" className="button-text" disabled={month === clamp(thisMonth())} onClick={() => setMonth(clamp(thisMonth()))}>
            {t("vacation.home.today")}
          </button>
          <button type="button" className="button-secondary" aria-label={t("vacation.home.next")} disabled={month >= plan.to} onClick={() => setMonth(clamp(addMonths(month, 1)))}>
            <span aria-hidden="true">›</span>
          </button>
        </div>
        <Legend partnerName={partnerName} revealed proposed={false} planned={plan.matches.length > 0} kinds={plan.kinds.length > 0} traditions={props.traditions.length > 0} calendar />
        <div
          className="cal-swipe"
          onTouchStart={(e) => {
            const p = e.touches[0];
            swipe.current = p ? { x: p.clientX, y: p.clientY } : null;
          }}
          onTouchEnd={(e) => {
            const s = swipe.current;
            const p = e.changedTouches[0];
            swipe.current = null;
            if (!s || !p) return;
            const dx = p.clientX - s.x;
            const dy = p.clientY - s.y;
            // A clear sideways swipe only; taps and scrolling stay as they are.
            if (Math.abs(dx) < 60 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
            const next = clamp(addMonths(month, dx < 0 ? 1 : -1));
            if (next !== month) {
              setMonth(next);
              setSelected(null);
            }
          }}
        >
          <Calendar from={month} to={month} info={info} onToggle={setSelected} partnerName={partnerName} label={t("vacation.home.calLabel")} />
        </div>
        {selected && selected >= from && selected <= to && (
          <DaySheet
            key={selected}
            v={v}
            plan={plan}
            day={selected}
            settings={settings}
            kinds={kinds}
            info={info(selected)}
            partnerName={partnerName}
            planned={planned}
            readOnly={readOnly}
            onClose={() => setSelected(null)}
          />
        )}
      </Card>
      <Upcoming
        plan={plan}
        partnerName={partnerName}
        onOpen={(d) => {
          setMonth(clamp(d.slice(0, 7)));
          setSelected(d);
        }}
      />
    </div>
  );
}

/** "Coming up": the next events from today, as blocks, each opening its day in the calendar. */
function Upcoming(props: { plan: VacationPlanView; partnerName: string; onOpen: (day: string) => void }) {
  const { t } = useTranslation();
  const f = useFmt();
  const today = localToday();
  const kinds = useMemo(() => new Map(props.plan.kinds.map((k) => [k.day, k])), [props.plan.kinds]);
  const blocks = useMemo(() => {
    const out: { from: string; to: string; k: DayKindView }[] = [];
    for (const k of props.plan.kinds) {
      if (k.day < today) continue;
      if (out.some((b) => k.day >= b.from && k.day <= b.to)) continue;
      const [a, b] = blockOf(k.day, kinds) as [string, string?];
      const first = kinds.get(a) ?? k;
      if ((b ?? a) < today) continue;
      out.push({ from: a, to: b ?? a, k: first });
      if (out.length === 5) break;
    }
    return out;
  }, [props.plan.kinds, kinds, today]);
  return (
    <Card title={t("vacation.home.upcoming")} icon="⏭️">
      {blocks.length === 0 ? (
        <p className="muted">{t("vacation.home.upcomingEmpty")}</p>
      ) : (
        <ul className="upcoming">
          {blocks.map(({ from, to, k }) => (
            <li key={from}>
              <button type="button" className="upcoming-item" onClick={() => props.onOpen(from)}>
                <span className="upcoming-icon" aria-hidden="true">
                  {KIND_ICON[k.kind]}
                </span>
                <span className="upcoming-text">
                  <strong>{t(`vacation.kind.${k.kind}`)}</strong>
                  <span>
                    {from === to ? f.weekdayDate(from) : f.range(from, to)}
                    {k.time ? ` · ${t("vacation.sheet.at", { time: k.time })}` : ""}
                  </span>
                  {!k.agreed && (
                    <span className="muted small">
                      {k.byMe ? t("vacation.home.upcomingPendingMine", { name: props.partnerName }) : t("vacation.home.upcomingPendingPartner", { name: props.partnerName })}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DaySheet(props: {
  v: VacationBackend;
  plan: VacationPlanView;
  day: string;
  settings: WorkSettingsData;
  kinds: Map<string, DayKindView>;
  info: DayInfo;
  partnerName: string;
  planned: number;
  readOnly: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const f = useFmt();
  const { v, plan, day, settings, info } = props;
  const name = props.partnerName;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  const k = props.kinds.get(day) ?? null;
  const [a, b] = blockOf(day, props.kinds) as [string, string?];
  const block = { from: a, to: b ?? a };
  const label = (kind: DayKind) => t(`vacation.kind.${kind}`);

  // Leave costs, counted for the own work days only; the quota stays private.
  const hol = useMemo(() => new Set(holidaysBetween([settings.region], addDays(day, -1), addDays(day, MAX_EVENT_DAYS + 1)).keys()), [settings.region, day]);
  const cost = (x: string, y: string, leave: LeaveChoice) => {
    if (leave === "none") return 0;
    let n = 0;
    for (let d = x; d <= y; d = addDays(d, 1)) n += costOf(d, settings, hol) * (leave === "half" ? 0.5 : 1);
    return n;
  };
  const workdaysIn = (x: string, y: string) => cost(x, y, "full") > 0;
  const q = plan.me.quota;
  const costLine = (x: string, y: string, leave: LeaveChoice, comp = false) => {
    const n = cost(x, y, leave);
    if (n === 0) return null;
    if (comp) return t("vacation.sheet.costComp");
    return q ? t("vacation.sheet.cost", { count: n, n: f.num(n), left: f.num(q.total - q.used - props.planned - n) }) : t("vacation.sheet.costNoQuota", { count: n, n: f.num(n) });
  };
  const ownLeave = (): LeaveChoice => (plan.me.wishes.includes(day) ? "full" : plan.me.halves.includes(day) ? "half" : "none");
  const ownComp = plan.me.comp.includes(day);

  const facts: string[] = [...info.holidays.map((h) => t("vacation.cal.holiday", { name: h })), ...(info.traditions ?? []).map((h) => t("vacation.cal.tradition", { name: h }))];
  if (info.school) facts.push(t("vacation.cal.school"));
  facts.push(info.workday ? t("vacation.sheet.workday") : t("vacation.sheet.free"));
  if (info.partnerFree) facts.push(t("vacation.cal.partnerFree", { name }));

  let status: string | null = null;
  if (k?.agreed) status = t("vacation.day.agreed", { kind: label(k.kind) });
  else if (k?.byMe) status = t("vacation.day.pendingMine", { kind: label(k.kind), name });
  else if (k) status = t("vacation.day.pendingPartner", { kind: label(k.kind), name });

  return (
    <section className="day-card" ref={ref} tabIndex={-1} aria-labelledby="day-sheet-title">
      <h3 id="day-sheet-title" className="day-card-title">
        {k && <span aria-hidden="true">{KIND_ICON[k.kind]} </span>}
        {f.weekdayDate(day)}
      </h3>
      <ul className="sheet-facts">
        {facts.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      {k && (
        <>
          <p role="status">
            {status}
            {block.to !== block.from && ` ${t("vacation.sheet.span", { range: f.range(block.from, block.to) })}`}
            {props.kinds.get(block.from)?.time && ` ${t("vacation.sheet.at", { time: props.kinds.get(block.from)!.time! })}`}
          </p>
          {!props.readOnly && !k.agreed && !k.byMe && (
            <AgreeForm
              leaveNeeded={workdaysIn(block.from, block.to)}
              kind={k.kind}
              costLine={(l, c) => costLine(block.from, block.to, l, c)}
              onAgree={(leave, comp) => v.event(plan.id, { ...block, kind: k.kind, leave, comp })}
              onDecline={() => (k.direct ? v.event(plan.id, { ...block, kind: null, leave: null }) : v.setKind(plan.id, day, null))}
            />
          )}
          {!props.readOnly && (k.agreed || k.byMe) && workdaysIn(block.from, block.to) && (
            <LeaveField
              kind={k.kind}
              value={ownLeave()}
              comp={ownComp}
              costLine={(l, c) => costLine(block.from, block.to, l, c)}
              onChange={(leave, comp) => void v.event(plan.id, { ...block, kind: k.kind, leave, comp })}
            />
          )}
          {!props.readOnly && (
            <fieldset className="kind-choice">
              <legend>{t("vacation.day.change")}</legend>
              <div className="kind-options">
                {DAY_KINDS.filter((x) => x !== k.kind).map((kind) => (
                  <button key={kind} type="button" className="kind-option" onClick={() => void (k.direct ? v.event(plan.id, { ...block, kind, leave: null }) : v.setKind(plan.id, day, kind))}>
                    <span aria-hidden="true">{KIND_ICON[kind]}</span> {label(kind)}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {k.agreed && day < localToday() && <DayReview v={v} plan={plan} day={day} partnerName={name} />}
          {k.agreed && <DayIdeas v={v} plan={plan} day={day} partnerName={name} />}
          {k.agreed && <MatchShare plan={plan} day={day} kind={k.kind} idea={k.idea?.agreed ? k.idea.id : null} partnerName={name} />}
        </>
      )}
      {!k && (info.off ?? null) && (
        <p>
          {ownComp ? t("vacation.sheet.offComp") : info.off === "full" ? t("vacation.sheet.offFull") : t("vacation.sheet.offHalf")}{" "}
          {!props.readOnly && (
            <button type="button" className="button-text" onClick={() => void v.setMine(plan.id, { wishes: plan.me.wishes.filter((d) => d !== day), halves: plan.me.halves.filter((d) => d !== day) })}>
              {t("vacation.sheet.giveBack")}
            </button>
          )}
        </p>
      )}
      {!k && !props.readOnly && <EventForm plan={plan} day={day} cost={costLine} leaveNeeded={workdaysIn} onPropose={(e) => v.event(plan.id, e)} />}
      <div className="actions">
        {!props.readOnly && k && (k.agreed || k.byMe) && (
          <button
            type="button"
            className="button-text"
            onClick={() => void (k.direct ? v.event(plan.id, { ...block, kind: null, leave: k.agreed ? "none" : null }) : v.setKind(plan.id, day, null))}
          >
            {k.agreed ? t("vacation.sheet.cancel") : t("vacation.day.withdrawKind")}
          </button>
        )}
        <button type="button" className="button-text" onClick={props.onClose}>
          {t("vacation.day.close")}
        </button>
      </div>
      {k?.agreed && k.direct && <p className="muted small">{t("vacation.sheet.cancelNote")}</p>}
    </section>
  );
}

function leaveOptions(kind: DayKind): LeaveChoice[] {
  // A date night is an evening: at most half a day off.
  return kind === "date" ? ["none", "half"] : ["full", "half", "none"];
}

function defaultLeave(kind: DayKind): LeaveChoice {
  return kind === "date" ? "none" : "full";
}

type CostLine = (l: LeaveChoice, comp: boolean) => string | null;

/** Own time off for an event: whole, half or none, and optionally without leave (overtime, flexitime). */
function LeaveField(props: { kind: DayKind; value: LeaveChoice; comp: boolean; costLine: CostLine; onChange: (l: LeaveChoice, comp: boolean) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const opts = leaveOptions(props.kind);
  const value = opts.includes(props.value) ? props.value : opts[0]!;
  const comp = props.comp && value !== "none";
  const line = props.costLine(value, comp);
  return (
    <div className="field">
      <span className="field-label">{t("vacation.sheet.leaveLabel")}</span>
      <Segmented
        label={t("vacation.sheet.leaveLabel")}
        value={value}
        options={opts.map((o) => ({ value: o, label: t(`vacation.sheet.leave.${o}`) }))}
        onChange={(l) => props.onChange(l, props.comp)}
      />
      {value !== "none" && (
        <label className="check" htmlFor={id}>
          <input id={id} type="checkbox" checked={comp} onChange={(e) => props.onChange(value, e.target.checked)} />
          <span>{t("vacation.sheet.comp")}</span>
        </label>
      )}
      {line && <p className="muted small">{line}</p>}
    </div>
  );
}

function AgreeForm(props: {
  leaveNeeded: boolean;
  kind: DayKind;
  costLine: CostLine;
  onAgree: (leave: LeaveChoice | null, comp: boolean) => Promise<void>;
  onDecline: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [leave, setLeave] = useState<LeaveChoice>(defaultLeave(props.kind));
  const [comp, setComp] = useState(false);
  return (
    <>
      {props.leaveNeeded && (
        <LeaveField
          kind={props.kind}
          value={leave}
          comp={comp}
          costLine={props.costLine}
          onChange={(l, c) => {
            setLeave(l);
            setComp(c);
          }}
        />
      )}
      <div className="actions">
        <button type="button" className="button-primary" onClick={() => void props.onAgree(props.leaveNeeded ? leave : null, comp && leave !== "none")}>
          {t("vacation.day.agree")}
        </button>
        <button type="button" className="button-secondary" onClick={() => void props.onDecline()}>
          {t("vacation.day.decline")}
        </button>
      </div>
    </>
  );
}

function EventForm(props: {
  plan: VacationPlanView;
  day: string;
  cost: (a: string, b: string, l: LeaveChoice, comp: boolean) => string | null;
  leaveNeeded: (a: string, b: string) => boolean;
  onPropose: (e: { from: string; to: string; kind: DayKind; leave: LeaveChoice | null; comp: boolean; time?: string }) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<DayKind>("date");
  const [until, setUntil] = useState(props.day);
  const [leave, setLeave] = useState<LeaveChoice>(defaultLeave("date"));
  const [comp, setComp] = useState(false);
  const [time, setTime] = useState("");
  const [error, setError] = useState<string | null>(null);
  const max = useMemo(() => {
    const last = addDays(props.day, MAX_EVENT_DAYS - 1);
    const end = monthEnd(props.plan.to);
    return last < end ? last : end;
  }, [props.day, props.plan.to]);
  const to = kind === "date" ? props.day : until;
  const needed = to >= props.day && to <= max && props.leaveNeeded(props.day, to);
  return (
    <form
      className="answer-form event-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (to < props.day || to > max) return setError(t("vacation.sheet.untilInvalid"));
        setError(null);
        void props.onPropose({ from: props.day, to, kind, leave: needed ? leave : null, comp: needed && comp && leave !== "none", ...(time ? { time } : {}) });
      }}
    >
      <div className="field">
        <span className="field-label">{t("vacation.sheet.what")}</span>
        <Segmented
          label={t("vacation.sheet.what")}
          value={kind}
          options={DAY_KINDS.map((k) => ({ value: k, label: `${KIND_ICON[k]} ${t(`vacation.kind.${k}`)}` }))}
          onChange={(k) => {
            setKind(k);
            setLeave(defaultLeave(k));
          }}
        />
      </div>
      {kind !== "date" && (
        <div className="field">
          <label className="field-label" htmlFor="event-until">
            {t("vacation.sheet.until")}
          </label>
          <input id="event-until" className="input" type="date" min={props.day} max={max} value={until} onChange={(e) => setUntil(e.target.value)} />
        </div>
      )}
      <div className="field">
        <label className="field-label" htmlFor="event-time">
          {t("vacation.sheet.time")}
        </label>
        <input id="event-time" className="input input-time" type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      {needed && (
        <LeaveField
          kind={kind}
          value={leave}
          comp={comp}
          costLine={(l, c) => props.cost(props.day, to, l, c)}
          onChange={(l, c) => {
            setLeave(l);
            setComp(c);
          }}
        />
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="button-primary">
          {t("vacation.sheet.propose")}
        </button>
      </div>
    </form>
  );
}
