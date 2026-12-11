// Important days (M27, F-104): own birthday (each person sets only their own), the anniversary
// from the shared rituals, and own days of the couple. A proposed day applies once the other
// person agrees (F-82); either person removes it for both. The server sends a push without any
// payload a week before, the day before and on the day; the text comes from this device, written
// here into the push cache (never in the disguised look, where the neutral text stays).
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton, Skeleton } from "../components/ui";
import { TextField } from "../config/fields";
import { useConfig } from "../config/useConfig";
import { daysUntil, nextOccurrence, yearsSince } from "../../../server/src/shared/days";
import { addDays } from "../../../server/src/shared/logic";
import { isDisguised } from "../safety/disguise";
import { api, ApiFailure, type SpecialDay } from "./api";
import { useCouple } from "./CoupleContext";
import { useCouplePartnerName } from "./ui";
import { useErrorText } from "./Pairing";

const TITLE_MAX = 60;
const SOON_DAYS = 14;

function today(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function useDays() {
  const { daysTick, me } = useCouple();
  const [days, setDays] = useState<SpecialDay[] | null>(null);
  const paired = me?.status === "paired";
  useEffect(() => {
    if (!paired) return;
    let alive = true;
    void api.days().then(
      (v) => alive && setDays(v.days),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [daysTick, paired]);
  return [days, setDays] as const;
}

interface Upcoming {
  key: string;
  label: string;
  date: string;
  next: string;
  in: number;
  years: number | null;
}

/** All agreed days with their next date, soonest first. */
function useUpcoming(days: SpecialDay[] | null): Upcoming[] {
  const { t } = useTranslation();
  const cfg = useConfig();
  const partner = useCouplePartnerName();
  const view = cfg.view;
  const now = today();
  const items: Omit<Upcoming, "next" | "in" | "years">[] = [];
  if (view?.me.profile.birthday) items.push({ key: "me", label: t("days.myBirthday"), date: view.me.profile.birthday });
  if (view?.partner?.profile.birthday) items.push({ key: "partner", label: t("days.birthdayOf", { name: partner }), date: view.partner.profile.birthday });
  const since = (view?.shared.rituals as { since?: string } | undefined)?.since;
  if (since) items.push({ key: "since", label: t("days.anniversary"), date: since });
  for (const d of days ?? []) if (d.agreed) items.push({ key: d.id, label: d.title, date: d.date });
  return items
    .map((x) => {
      const next = nextOccurrence(x.date, now);
      return { ...x, next, in: daysUntil(now, next), years: yearsSince(x.date, next) };
    })
    .sort((a, b) => a.in - b.in);
}

const REMIND_BEFORE = [7, 1, 0];

/** Notification texts for the coming days, by device date; read by push-sw.js. */
function usePushDays(upcoming: Upcoming[]) {
  const { t } = useTranslation();
  const entries = upcoming
    .filter((u) => u.key !== "me")
    .flatMap((u) =>
      REMIND_BEFORE.filter((n) => n <= u.in).map((n) => ({
        on: addDays(u.next, -n),
        title: u.label,
        body: n === 0 ? t("days.pushToday") : n === 1 ? t("days.pushTomorrow") : t("days.pushInWeek"),
      })),
    );
  const json = JSON.stringify(entries);
  useEffect(() => {
    void (async () => {
      try {
        const cache = await caches.open("mt-push");
        if (isDisguised()) await cache.delete("/push-days");
        else await cache.put("/push-days", new Response(json, { headers: { "Content-Type": "application/json" } }));
      } catch {
        /* no cache storage */
      }
    })();
  }, [json]);
}

function useWhen() {
  const { t, i18n } = useTranslation();
  return (u: Upcoming) => {
    const date = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long" }).format(Date.parse(`${u.next}T12:00:00`));
    const when = u.in === 0 ? t("days.today") : u.in === 1 ? t("days.tomorrow") : t("days.inDays", { count: u.in });
    const years = u.years && u.years > 0 ? ` · ${t("days.years", { count: u.years })}` : "";
    return `${date} · ${when}${years}`;
  };
}

/** On "Heute": days within two weeks, and a day the other person proposed. */
export function DaysToday() {
  const { t } = useTranslation();
  const [days] = useDays();
  const all = useUpcoming(days);
  usePushDays(days ? all : []);
  const upcoming = all.filter((u) => u.in <= SOON_DAYS);
  const when = useWhen();
  const waiting = (days ?? []).filter((d) => !d.agreed && !d.proposedByMe).length;
  if (!upcoming.length && !waiting) return null;
  return (
    <Card title={t("days.title")} icon="🎂">
      {upcoming.length > 0 && (
        <ul className="link-list">
          {upcoming.map((u) => (
            <li key={u.key}>
              <strong>{u.label}</strong> <span className="muted">{when(u)}</span>
            </li>
          ))}
        </ul>
      )}
      {waiting > 0 && <p>{t("days.todayProposed", { count: waiting })}</p>}
      <div className="actions">
        <LinkButton href="/tage" label={t("days.open")} secondary={!waiting} />
      </div>
    </Card>
  );
}

export function DaysEntry() {
  const { t } = useTranslation();
  const { me } = useCouple();
  if (me?.status !== "paired") return null;
  return (
    <Card title={t("days.title")} icon="🎂">
      <p>{t("days.intro")}</p>
      <div className="actions">
        <LinkButton href="/tage" label={t("days.open")} />
      </div>
    </Card>
  );
}

/** A date field with "every year, without the year": stores "MM-DD" or "YYYY-MM-DD". */
function DayField(props: { label: string; value: string; noYear: boolean; onChange: (v: string) => void; onNoYear: (v: boolean) => void; id: string }) {
  const { t } = useTranslation();
  return (
    <>
      <TextField label={props.label} type="date" value={props.value} onChange={props.onChange} />
      <label className="check">
        <input id={props.id} type="checkbox" checked={props.noYear} onChange={(e) => props.onNoYear(e.target.checked)} />
        <span>{t("days.noYear")}</span>
      </label>
    </>
  );
}

const toStored = (date: string, noYear: boolean) => (noYear ? date.slice(5) : date);
/** For the date field: a stored "MM-DD" gets a placeholder leap year so 29 February stays possible. */
const toField = (stored: string | undefined) => (!stored ? "" : stored.length === 5 ? `2000-${stored}` : stored);

export function DaysPage() {
  const { t } = useTranslation();
  const couple = useCouple();
  const cfg = useConfig();
  const partner = useCouplePartnerName();
  const errorText = useErrorText();
  const [days, setDays] = useDays();
  const upcoming = useUpcoming(days);
  usePushDays(days ? upcoming : []);
  const when = useWhen();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const stored = cfg.view?.me.profile.birthday;
  const [birthday, setBirthday] = useState(toField(stored));
  const [birthdayNoYear, setBirthdayNoYear] = useState(stored?.length === 5);
  useEffect(() => {
    setBirthday(toField(stored));
    setBirthdayNoYear(stored?.length === 5);
  }, [stored]);

  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [noYear, setNoYear] = useState(false);

  const run = async (call: () => Promise<{ days: SpecialDay[] }>) => {
    setBusy(true);
    setError(null);
    try {
      setDays((await call()).days);
      return true;
    } catch (e) {
      setError(e instanceof ApiFailure && e.code === "too_many" ? t("days.tooMany") : errorText(e));
      void api.days().then((v) => setDays(v.days), () => undefined);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveBirthday = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await cfg.setProfile({ birthday: birthday ? toStored(birthday, birthdayNoYear) : null });
      setSaved(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const propose = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !date) {
      setError(t("days.missing"));
      return;
    }
    if (await run(() => api.dayPropose(title.trim(), toStored(date, noYear)))) {
      setTitle("");
      setDate("");
      setNoYear(false);
    }
  };

  if (couple.me?.status !== "paired") {
    return (
      <Card title={t("days.title")} icon="🎂">
        <p>{t("days.notPaired")}</p>
      </Card>
    );
  }
  if (!days || !cfg.view) {
    return (
      <Card title={t("days.title")} icon="🎂">
        <Skeleton lines={3} label={t("common.loading")} />
      </Card>
    );
  }
  const errorLine = error && (
    <p className="field-error" role="alert">
      {error}
    </p>
  );
  const pending = days.filter((d) => !d.agreed);
  const own = days.filter((d) => d.agreed);
  return (
    <div className="grid">
      <Card title={t("days.title")} icon="🎂">
        <p>{t("days.intro")}</p>
        {upcoming.length ? (
          <ul className="link-list" aria-label={t("days.upcoming")}>
            {upcoming.map((u) => (
              <li key={u.key}>
                <strong>{u.label}</strong> <span className="muted">{when(u)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t("days.none")}</p>
        )}
        {!(cfg.view.shared.rituals as { since?: string } | undefined)?.since && <p className="muted">{t("days.anniversaryHint")}</p>}
        <p className="muted">{t("days.pushHint")}</p>
      </Card>

      <Card title={t("days.myBirthday")} icon="🎈">
        <p className="muted">{t("days.birthdayHint", { name: partner })}</p>
        <form className="answer-form" noValidate onSubmit={(e) => void saveBirthday(e)}>
          <DayField id="birthday-noyear" label={t("days.birthdayLabel")} value={birthday} noYear={birthdayNoYear} onChange={setBirthday} onNoYear={setBirthdayNoYear} />
          <div className="actions">
            <button type="submit" className="button-secondary" disabled={busy}>
              {t("days.saveBirthday")}
            </button>
            {stored && (
              <button type="button" className="button-text" disabled={busy} onClick={() => { setBirthday(""); void cfg.setProfile({ birthday: null }); }}>
                {t("days.removeBirthday")}
              </button>
            )}
          </div>
          {saved && <p role="status">{t("days.birthdaySaved")}</p>}
        </form>
      </Card>

      {pending.length > 0 && (
        <Card title={t("days.pendingTitle")} icon="🤝">
          <ul className="link-list">
            {pending.map((d) => (
              <li key={d.id}>
                <strong>{d.title}</strong> <span className="muted">{d.proposedByMe ? t("days.waitingFor", { name: partner }) : t("days.proposedBy", { name: partner })}</span>
                <div className="actions">
                  {!d.proposedByMe && (
                    <button type="button" className="button-primary" disabled={busy} onClick={() => void run(() => api.dayAgree(d.id))} aria-label={t("days.agreeTo", { title: d.title })}>
                      {t("days.agree")}
                    </button>
                  )}
                  <button type="button" className="button-text" disabled={busy} onClick={() => void run(() => api.dayRemove(d.id))} aria-label={t(d.proposedByMe ? "days.withdrawThis" : "days.declineThis", { title: d.title })}>
                    {d.proposedByMe ? t("days.withdraw") : t("days.decline")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title={t("days.proposeTitle")} icon="➕">
        <p className="muted">{t("days.proposeHint", { name: partner })}</p>
        <form className="answer-form" noValidate onSubmit={(e) => void propose(e)}>
          <TextField label={t("days.titleLabel")} value={title} onChange={setTitle} max={TITLE_MAX} />
          <DayField id="day-noyear" label={t("days.dateLabel")} value={date} noYear={noYear} onChange={setDate} onNoYear={setNoYear} />
          {errorLine}
          <div className="actions">
            <button type="submit" className="button-primary" disabled={busy}>
              {t("days.propose")}
            </button>
          </div>
        </form>
      </Card>

      {own.length > 0 && (
        <Card title={t("days.ownTitle")} icon="📅">
          <ul className="link-list">
            {own.map((d) => (
              <li key={d.id}>
                <span>{d.title}</span>{" "}
                <button type="button" className="button-text" disabled={busy} onClick={() => void run(() => api.dayRemove(d.id))} aria-label={t("days.removeThis", { title: d.title })}>
                  {t("days.remove")}
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
