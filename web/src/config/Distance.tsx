// Distance mode (M13, F-21): free for every couple. Own time zone and reachable hours are set by
// each person alone; the next meeting and the rough distance are shared values that count only once
// both agreed (F-82). There is no location anywhere: the distance is a range the couple picks.
import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { DISTANCE_RANGES, countdown, dateIn, hourDifference, sharedWindows, timeIn, type DistanceRange } from "../../../server/src/shared/distance";
import { partnerLabel, type SharedValues } from "../../../server/src/shared/config";
import { TextField, useBusy } from "./fields";
import { proposeIfChanged, Shared } from "./Steps";
import { useConfig } from "./useConfig";

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function zones(): string[] {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return [deviceTimeZone()];
  }
}

/** The current minute, refreshed once a minute (clocks and countdown). */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** Settings under "Profil": own hours, the next meeting, the rough distance. */
export function DistanceCard() {
  const { t } = useTranslation();
  const cfg = useConfig();
  const view = cfg.view;
  const own = view?.me.profile;
  const [tz, setTz] = useState(own?.timeZone ?? deviceTimeZone());
  const [from, setFrom] = useState(own?.reachableFrom ?? "");
  const [to, setTo] = useState(own?.reachableTo ?? "");
  const curMeeting = (view?.proposals.meeting?.byMe ? view.proposals.meeting.value : view?.shared.meeting) as SharedValues["meeting"] | undefined;
  const [date, setDate] = useState(curMeeting?.date ?? "");
  const [time, setTime] = useState(curMeeting?.time ?? "");
  const curRange = (view?.proposals.distance?.byMe ? view.proposals.distance.value : view?.shared.distance) as SharedValues["distance"] | undefined;
  const [range, setRange] = useState<DistanceRange | "">(curRange?.range ?? "");
  const [ownError, setOwnError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const own$ = useBusy();
  const meet$ = useBusy();
  const dist$ = useBusy();
  const tzId = useId();
  const allZones = useMemo(zones, []);
  if (!view || cfg.mode !== "couple" || !view.partner) return null;

  const status = (text: string) => setSaved(text);

  return (
    <Card title={t("distance.title")} icon="🧭" chip={t("distance.chip")}>
      <p>{t("distance.intro")}</p>
      <p className="muted">{t("distance.noLocation")}</p>

      <form
        className="answer-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(null);
          if (Boolean(from) !== Boolean(to)) return setOwnError(t("distance.bothTimes"));
          setOwnError(null);
          void own$
            .run(() => cfg.setProfile({ timeZone: tz, reachableFrom: from || null, reachableTo: to || null }))
            .then((ok) => ok && status(t("config.saved")));
        }}
      >
        <h3 className="sub-title">{t("distance.ownTitle")}</h3>
        <p className="muted">{t("distance.ownHint")}</p>
        <div className="field">
          <label className="field-label" htmlFor={tzId}>
            {t("distance.timeZone")}
          </label>
          <select id={tzId} className="input" value={tz} onChange={(e) => setTz(e.target.value)}>
            {(allZones.includes(tz) ? allZones : [tz, ...allZones]).map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </div>
        <div className="field-row">
          <TextField label={t("distance.from")} type="time" value={from} onChange={setFrom} />
          <TextField label={t("distance.to")} type="time" value={to} onChange={setTo} />
        </div>
        {(ownError ?? own$.error) && (
          <p className="field-error" role="alert">
            {ownError ?? own$.error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-secondary" disabled={own$.busy} aria-busy={own$.busy || undefined}>
            {t("distance.saveOwn")}
          </button>
        </div>
      </form>

      <form
        className="answer-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(null);
          if (!date) return;
          void meet$
            .run(() => proposeIfChanged(cfg, "meeting", { date, ...(time ? { time } : {}), tz: own?.timeZone ?? tz }))
            .then((ok) => ok && status(t("config.saved")));
        }}
      >
        <h3 className="sub-title">{t("distance.meetingTitle")}</h3>
        <div className="field-row">
          <TextField label={t("distance.date")} type="date" value={date} onChange={setDate} />
          <TextField label={t("distance.time")} type="time" value={time} onChange={setTime} />
        </div>
        <Shared field="meeting" />
        {meet$.error && (
          <p className="field-error" role="alert">
            {meet$.error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-secondary" disabled={meet$.busy || !date} aria-busy={meet$.busy || undefined}>
            {t("distance.propose")}
          </button>
        </div>
      </form>

      <form
        className="answer-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(null);
          if (!range) return;
          void dist$.run(() => proposeIfChanged(cfg, "distance", { range })).then((ok) => ok && status(t("config.saved")));
        }}
      >
        <fieldset className="options">
          <legend className="sub-title">{t("distance.rangeTitle")}</legend>
          <p className="muted">{t("distance.rangeHint")}</p>
          <div className="option-wrap">
            {DISTANCE_RANGES.map((r) => (
              <label key={r} className="option">
                <input type="radio" name="distance-range" value={r} checked={range === r} onChange={() => setRange(r)} />
                <span>{t(`distance.range.${r}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Shared field="distance" />
        {dist$.error && (
          <p className="field-error" role="alert">
            {dist$.error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-secondary" disabled={dist$.busy || !range} aria-busy={dist$.busy || undefined}>
            {t("distance.propose")}
          </button>
        </div>
      </form>
      <p className="muted" role="status">
        {saved ?? ""}
      </p>
    </Card>
  );
}

/** "Heute": what the distance mode shows once something is set. */
export function DistanceToday() {
  const { t, i18n } = useTranslation();
  const cfg = useConfig();
  const now = useNow();
  const view = cfg.view;
  if (!view || cfg.mode !== "couple" || !view.partner) return null;
  const partner = partnerLabel(view.partner.name, view.partner.profile, view.me.profile);
  const mine = view.me.profile;
  const theirs = view.partner.profile;
  const meeting = view.shared.meeting;
  const distance = view.shared.distance;
  const myTz = mine.timeZone ?? deviceTimeZone();
  const theirTz = theirs.timeZone;
  const zonesDiffer = Boolean(theirTz) && hourDifference(myTz, theirTz!, now) !== 0;
  const canMatch = Boolean(mine.reachableFrom && mine.reachableTo && theirs.reachableFrom && theirs.reachableTo && theirTz);
  if (!meeting && !distance && !zonesDiffer && !canMatch) return null;

  const timeFmt = (tz: string, at: number) =>
    new Intl.DateTimeFormat(i18n.language, { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(at));
  const dayFmt = (tz: string, at: number) =>
    dateIn(tz, at) === dateIn(myTz, now) ? t("distance.todayShort") : new Intl.DateTimeFormat(i18n.language, { timeZone: tz, weekday: "short" }).format(new Date(at));
  const windows = canMatch
    ? sharedWindows(
        { tz: myTz, from: mine.reachableFrom!, to: mine.reachableTo! },
        { tz: theirTz!, from: theirs.reachableFrom!, to: theirs.reachableTo! },
        now,
      ).slice(0, 3)
    : [];
  const cd = meeting ? countdown(meeting, now) : null;
  const diff = theirTz ? hourDifference(myTz, theirTz, now) : 0;

  return (
    <Card title={t("distance.todayTitle")} icon="🧭">
      {meeting && cd && (
        <p className="countdown" role="status">
          {cd.past
            ? t("distance.meetingPast")
            : cd.today
              ? t("distance.meetingToday")
              : cd.days === 1
                ? t("distance.countdownOne")
                : t("distance.countdown", { days: cd.days })}
        </p>
      )}
      {(zonesDiffer || theirTz) && (
        <dl className="clock-list">
          <div>
            <dt>{t("distance.you")}</dt>
            <dd>
              {timeFmt(myTz, now)} <span className="muted">· {myTz.replace(/_/g, " ")}</span>
            </dd>
          </div>
          {theirTz && (
            <div>
              <dt>{partner}</dt>
              <dd>
                {timeFmt(theirTz, now)} <span className="muted">· {theirTz.replace(/_/g, " ")}</span>
              </dd>
            </div>
          )}
        </dl>
      )}
      {zonesDiffer && <p className="muted">{t(diff > 0 ? "distance.ahead" : "distance.behind", { name: partner, hours: new Intl.NumberFormat(i18n.language).format(Math.abs(diff)) })}</p>}
      {canMatch && (
        <>
          <h3 className="sub-title">{t("distance.windowsTitle")}</h3>
          {windows.length ? (
            <ul className="window-list">
              {windows.map((w) => (
                <li key={w.start}>
                  {t("distance.windowYou", { day: dayFmt(myTz, w.start), from: timeFmt(myTz, w.start), to: timeFmt(myTz, w.end) })}
                  <span className="muted">
                    {" · "}
                    {t("distance.windowThem", { name: partner, from: timeIn(theirTz!, w.start), to: timeIn(theirTz!, w.end) })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t("distance.noWindow")}</p>
          )}
        </>
      )}
      {distance && <p className="muted">{t("distance.rangeShown", { range: t(`distance.range.${distance.range}`) })}</p>}
    </Card>
  );
}
