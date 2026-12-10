// Planning calendar (F-88.8): months as grids, one tab stop, arrow keys move by day and week
// (WCAG 2.2 AA). Holidays, school holidays and selections are shown by marks and in the
// accessible name, never by colour alone.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { addDays, parse, weekday } from "../../../server/src/shared/holidays";
import { days, monthEnd, monthStart } from "./calc";
import { localToday } from "../ideas/DayReview";
import type { DayKind } from "../../../server/src/shared/vacation";

export interface DayInfo {
  /** Holiday names for this day (own region and, after the reveal, the other person's). */
  holidays: string[];
  /** F-95: feast days of further traditions this person shows; only on this device. */
  traditions?: string[];
  school: boolean;
  mine: boolean;
  partner: boolean;
  /** M20 (F-101), calendar: the own day off, whole or half. */
  off?: "full" | "half";
  /** M20, calendar: the other person has the day off. */
  partnerFree?: boolean;
  /**
   * F-91: a shared day is a heart, not a square. "planned": confirmed by both (filled);
   * "proposed": in the current proposal (outlined).
   */
  heart: Heart;
  /** F-91: what a shared day becomes; "agreed" once both agreed. */
  kind: { kind: DayKind; agreed: boolean; time?: string } | null;
  workday: boolean;
}

/** Decorative marks for the kinds; the accessible name says the kind in words. */
export const KIND_ICON: Record<DayKind, string> = { trip: "🏖️", outing: "🥾", date: "🌙" };

export type Heart = "planned" | "proposed" | null;

export function Calendar(props: {
  from: string; // YYYY-MM
  to: string;
  info: (day: string) => DayInfo;
  /** What a tap toggles; null makes the calendar read-only. */
  onToggle: ((day: string) => void) | null;
  /** Which mark the toggle sets, for the pressed state; none when a tap opens the day (M20). */
  pressed?: (day: string) => boolean;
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

  const today = localToday();
  const label = (d: string, info: DayInfo) => {
    const parts = [fmtDay.format(parse(d))];
    if (d === today) parts.unshift(t("vacation.cal.today"));
    for (const h of info.holidays) parts.push(t("vacation.cal.holiday", { name: h }));
    for (const h of info.traditions ?? []) parts.push(t("vacation.cal.tradition", { name: h }));
    if (info.school) parts.push(t("vacation.cal.school"));
    if (!info.workday && info.holidays.length === 0) parts.push(t("vacation.cal.dayOff"));
    if (info.mine) parts.push(t("vacation.cal.mine"));
    if (info.partner) parts.push(t("vacation.cal.partner", { name: props.partnerName }));
    if (info.off) parts.push(t(info.off === "full" ? "vacation.cal.offFull" : "vacation.cal.offHalf"));
    if (info.partnerFree) parts.push(t("vacation.cal.partnerFree", { name: props.partnerName }));
    if (info.heart === "planned") parts.push(t("vacation.cal.planned"));
    else if (info.heart === "proposed") parts.push(t("vacation.cal.shared"));
    if (info.kind) {
      const kind = t(`vacation.kind.${info.kind.kind}`);
      parts.push(info.kind.agreed ? kind : t("vacation.cal.kindPending", { kind }));
      if (info.kind.time) parts.push(t("vacation.cal.at", { time: info.kind.time }));
    }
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
                  d === today ? "is-today" : "",
                  info.workday ? "" : "is-off",
                  info.holidays.length ? "is-holiday" : "",
                  info.school ? "is-school" : "",
                  info.mine || info.off === "full" ? "is-mine" : "",
                  info.off === "half" ? "is-half" : "",
                  info.partner || info.partnerFree ? "is-partner" : "",
                  info.heart ? `has-heart is-${info.heart}` : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                const common = { "data-day": d, className: cls, "aria-label": label(d, info), "aria-current": d === today ? ("date" as const) : undefined };
                return props.onToggle ? (
                  <button
                    key={d}
                    type="button"
                    {...common}
                    aria-pressed={props.pressed?.(d)}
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
      {props.info.heart && <HeartShape />}
      {props.info.kind && (
        <span className={`cal-kind${props.info.kind.agreed ? "" : " is-pending"}`} aria-hidden="true">
          {KIND_ICON[props.info.kind.kind]}
        </span>
      )}
      {props.info.traditions?.length ? (
        <span className="cal-feast" aria-hidden="true">
          ✦
        </span>
      ) : null}
      <span className="cal-num">{Number(props.d.slice(8))}</span>
      <span className="cal-marks" aria-hidden="true">
        {(props.info.mine || props.info.off) && <span className="mark mark-mine" />}
        {(props.info.partner || props.info.partnerFree) && <span className="mark mark-partner" />}
      </span>
    </>
  );
}

/** The heart behind the day number (decorative: the accessible name says it in words). */
function HeartShape() {
  return (
    <svg className="cal-heart" viewBox="0 0 24 22" aria-hidden="true" focusable="false">
      <path d="M12 20.5 3.1 12.1A5.6 5.6 0 0 1 12 4.6a5.6 5.6 0 0 1 8.9 7.5Z" />
    </svg>
  );
}

/** The legend explains every mark in words. */
export function Legend(props: { partnerName: string; revealed: boolean; proposed: boolean; planned: boolean; kinds?: boolean; traditions?: boolean; calendar?: boolean }) {
  const { t } = useTranslation();
  return (
    <ul className="cal-legend">
      <li>
        <span className="cal-day is-mine legend-swatch" aria-hidden="true">
          <span className="cal-marks">
            <span className="mark mark-mine" />
          </span>
        </span>
        {props.calendar ? t("vacation.legend.mineOff") : t("vacation.legend.mine")}
      </li>
      {props.calendar && (
        <li>
          <span className="cal-day is-half legend-swatch" aria-hidden="true">
            <span className="cal-marks">
              <span className="mark mark-mine" />
            </span>
          </span>
          {t("vacation.legend.half")}
        </li>
      )}
      {props.revealed && (
        <li>
          <span className="cal-day is-partner legend-swatch" aria-hidden="true">
            <span className="cal-marks">
              <span className="mark mark-partner" />
            </span>
          </span>
          {props.calendar ? t("vacation.legend.partnerFree", { name: props.partnerName }) : t("vacation.legend.partner", { name: props.partnerName })}
        </li>
      )}
      {props.proposed && (
        <li>
          <span className="cal-day has-heart is-proposed legend-swatch" aria-hidden="true">
            <HeartShape />
          </span>
          {t("vacation.legend.shared")}
        </li>
      )}
      {props.planned && (
        <li>
          <span className="cal-day has-heart is-planned legend-swatch" aria-hidden="true">
            <HeartShape />
          </span>
          {t("vacation.legend.planned")}
        </li>
      )}
      {props.kinds && (
        <li>
          <span className="cal-day legend-swatch legend-kinds" aria-hidden="true" />
          {t("vacation.legend.kinds")}
        </li>
      )}
      <li>
        <span className="cal-day is-holiday legend-swatch" aria-hidden="true" />
        {t("vacation.legend.holiday")}
      </li>
      {props.traditions && (
        <li>
          <span className="cal-day legend-swatch" aria-hidden="true">
            <span className="cal-feast">✦</span>
          </span>
          {t("vacation.legend.tradition")}
        </li>
      )}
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
