// Planning calendar (F-88.8): months as grids, one tab stop, arrow keys move by day and week
// (WCAG 2.2 AA). Holidays, school holidays and selections are shown by marks and in the
// accessible name, never by colour alone.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { addDays, parse, weekday } from "../../../server/src/shared/holidays";
import { days, monthEnd, monthStart } from "./calc";

export interface DayInfo {
  /** Holiday names for this day (own region and, after the reveal, the other person's). */
  holidays: string[];
  school: boolean;
  mine: boolean;
  partner: boolean;
  /** In the proposal or the confirmed plan. */
  shared: boolean;
  workday: boolean;
}

export function Calendar(props: {
  from: string; // YYYY-MM
  to: string;
  info: (day: string) => DayInfo;
  /** What a tap toggles; null makes the calendar read-only. */
  onToggle: ((day: string) => void) | null;
  /** Which mark the toggle sets, for the pressed state. */
  pressed: (day: string) => boolean;
  partnerName: string;
  label: string;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith("en") ? "en" : "de";
  const first = monthStart(props.from);
  const last = monthEnd(props.to);
  const [focus, setFocus] = useState(() => first);
  const ref = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  const months = useMemo(() => {
    const out: string[] = [];
    for (let m = props.from; m <= props.to; m = addDays(monthEnd(m), 1).slice(0, 7)) out.push(m);
    return out;
  }, [props.from, props.to]);

  const fmtMonth = useMemo(() => new Intl.DateTimeFormat(lang, { month: "long", year: "numeric", timeZone: "UTC" }), [lang]);
  const fmtDay = useMemo(() => new Intl.DateTimeFormat(lang, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }), [lang]);
  const fmtWd = useMemo(() => new Intl.DateTimeFormat(lang, { weekday: "short", timeZone: "UTC" }), [lang]);
  // Monday first: 2024-01-01 was a Monday.
  const weekdays = useMemo(() => days("2024-01-01", "2024-01-07").map((d) => fmtWd.format(parse(d))), [fmtWd]);

  useEffect(() => {
    if (focus < first || focus > last) setFocus(first);
  }, [first, last, focus]);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    ref.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus]);

  function onKeyDown(e: KeyboardEvent) {
    const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 };
    let next: string | null = null;
    if (e.key in steps) next = addDays(focus, steps[e.key]!);
    else if (e.key === "Home") next = addDays(focus, -((weekday(focus) + 6) % 7));
    else if (e.key === "End") next = addDays(focus, 6 - ((weekday(focus) + 6) % 7));
    else if (e.key === "PageDown") next = addDays(focus, 28);
    else if (e.key === "PageUp") next = addDays(focus, -28);
    if (next === null) return;
    e.preventDefault();
    if (next < first) next = first;
    if (next > last) next = last;
    moved.current = true;
    setFocus(next);
  }

  const label = (d: string, info: DayInfo) => {
    const parts = [fmtDay.format(parse(d))];
    for (const h of info.holidays) parts.push(t("vacation.cal.holiday", { name: h }));
    if (info.school) parts.push(t("vacation.cal.school"));
    if (!info.workday && info.holidays.length === 0) parts.push(t("vacation.cal.dayOff"));
    if (info.mine) parts.push(t("vacation.cal.mine"));
    if (info.partner) parts.push(t("vacation.cal.partner", { name: props.partnerName }));
    if (info.shared) parts.push(t("vacation.cal.shared"));
    return parts.join(", ");
  };

  return (
    <div className="cal" ref={ref} onKeyDown={onKeyDown} role="group" aria-label={props.label}>
      {months.map((m) => {
        const start = monthStart(m);
        const lead = (weekday(start) + 6) % 7;
        return (
          <section key={m} className="cal-month" aria-label={fmtMonth.format(parse(start))}>
            <h3 className="cal-title" aria-hidden="true">
              {fmtMonth.format(parse(start))}
            </h3>
            <div className="cal-grid">
              {weekdays.map((w, i) => (
                <span key={i} className="cal-wd" aria-hidden="true">
                  {w}
                </span>
              ))}
              {Array.from({ length: lead }, (_, i) => (
                <span key={`pad${i}`} aria-hidden="true" />
              ))}
              {days(start, monthEnd(m)).map((d) => {
                const info = props.info(d);
                const cls = [
                  "cal-day",
                  info.workday ? "" : "is-off",
                  info.holidays.length ? "is-holiday" : "",
                  info.school ? "is-school" : "",
                  info.mine ? "is-mine" : "",
                  info.partner ? "is-partner" : "",
                  info.shared ? "is-shared" : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                const common = { "data-day": d, className: cls, "aria-label": label(d, info) };
                return props.onToggle ? (
                  <button
                    key={d}
                    type="button"
                    {...common}
                    aria-pressed={props.pressed(d)}
                    tabIndex={d === focus ? 0 : -1}
                    onFocus={() => setFocus(d)}
                    onClick={() => {
                      setFocus(d);
                      props.onToggle?.(d);
                    }}
                  >
                    <DayInner d={d} info={info} />
                  </button>
                ) : (
                  <span key={d} {...common} role="img">
                    <DayInner d={d} info={info} />
                  </span>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function DayInner(props: { d: string; info: DayInfo }) {
  return (
    <>
      <span className="cal-num">{Number(props.d.slice(8))}</span>
      <span className="cal-marks" aria-hidden="true">
        {props.info.mine && <span className="mark mark-mine" />}
        {props.info.partner && <span className="mark mark-partner" />}
      </span>
    </>
  );
}

/** The legend explains every mark in words. */
export function Legend(props: { partnerName: string; revealed: boolean; shared: boolean }) {
  const { t } = useTranslation();
  return (
    <ul className="cal-legend">
      <li>
        <span className="cal-day is-mine legend-swatch" aria-hidden="true">
          <span className="cal-marks">
            <span className="mark mark-mine" />
          </span>
        </span>
        {t("vacation.legend.mine")}
      </li>
      {props.revealed && (
        <li>
          <span className="cal-day is-partner legend-swatch" aria-hidden="true">
            <span className="cal-marks">
              <span className="mark mark-partner" />
            </span>
          </span>
          {t("vacation.legend.partner", { name: props.partnerName })}
        </li>
      )}
      {props.shared && (
        <li>
          <span className="cal-day is-shared legend-swatch" aria-hidden="true" />
          {t("vacation.legend.shared")}
        </li>
      )}
      <li>
        <span className="cal-day is-holiday legend-swatch" aria-hidden="true" />
        {t("vacation.legend.holiday")}
      </li>
      <li>
        <span className="cal-day is-school legend-swatch" aria-hidden="true" />
        {t("vacation.legend.school")}
      </li>
      <li>
        <span className="cal-day is-off legend-swatch" aria-hidden="true" />
        {t("vacation.legend.off")}
      </li>
    </ul>
  );
}
