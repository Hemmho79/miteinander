// Weekly check-in (M25, F-102): a few fixed questions once a week, each person answers alone,
// revealed once both have answered (A-02). Skipping a week has no effect: no streaks, no counters,
// no hint about the other person's missing answer. The weekday is shared (F-82): one proposes,
// it applies once the other agrees; Sunday until then.
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton, Skeleton } from "../components/ui";
import { TextField, useBusy, weekdayName } from "../config/fields";
import { proposeIfChanged, Shared } from "../config/Steps";
import { useConfig } from "../config/useConfig";
import { api, ApiFailure, type CheckinView, type CheckinWeek } from "./api";
import { useCouple } from "./CoupleContext";
import { useCouplePartnerName } from "./ui";
import { useErrorText } from "./Pairing";

const QUESTIONS = ["good", "need", "clear", "plan"] as const;
const ANSWER_MAX = 1000;

function useCheckin() {
  const { checkinTick, config, me } = useCouple();
  const [view, setView] = useState<CheckinView | null>(null);
  const paired = me?.status === "paired";
  useEffect(() => {
    if (!paired) return;
    let alive = true;
    void api.checkin().then(
      (v) => alive && setView(v),
      () => undefined,
    );
    return () => {
      alive = false;
    };
    // The agreed weekday comes with the configuration.
  }, [checkinTick, config?.shared.checkin?.day, paired]);
  return [view, setView] as const;
}

function useDate() {
  const { i18n } = useTranslation();
  return (d: string) => new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
}

/** On "Heute": only while this week's check-in waits for this person, or its result is new. */
export function CheckinToday() {
  const { t } = useTranslation();
  const [view] = useCheckin();
  if (!view) return null;
  const w = view.current;
  if (w.mine && !w.partner) return null;
  return (
    <Card title={t("checkin.title")} icon="🫶">
      <p>{w.partner ? t("checkin.todayRevealed") : t("checkin.todayOpen")}</p>
      <div className="actions">
        <LinkButton href="/checkin" label={w.partner ? t("checkin.toResult") : t("checkin.start")} />
      </div>
    </Card>
  );
}

/** In "Mehr": the way in, also to the look back. */
export function CheckinEntry() {
  const { t } = useTranslation();
  const { me } = useCouple();
  if (me?.status !== "paired") return null;
  return (
    <Card title={t("checkin.title")} icon="🫶">
      <p>{t("checkin.intro")}</p>
      <div className="actions">
        <LinkButton href="/checkin" label={t("checkin.open")} />
      </div>
    </Card>
  );
}

export function CheckinPage() {
  const { t } = useTranslation();
  const couple = useCouple();
  const partner = useCouplePartnerName();
  const [view, setView] = useCheckin();
  const date = useDate();
  if (couple.me?.status !== "paired") {
    return (
      <Card title={t("checkin.title")} icon="🫶">
        <p>{t("checkin.notPaired")}</p>
      </Card>
    );
  }
  if (!view) {
    return (
      <Card title={t("checkin.title")} icon="🫶">
        <Skeleton lines={3} label={t("common.loading")} />
      </Card>
    );
  }
  const w = view.current;
  return (
    <div className="grid">
      {w.mine === null ? (
        <CheckinForm partner={partner} partnerDone={w.partnerDone} period={date(view.period)} onDone={setView} />
      ) : w.partner === null ? (
        <Card title={t("checkin.weekOf", { date: date(view.period) })} icon="⏳">
          <p role="status">{t("checkin.waiting", { name: partner })}</p>
          <Answers week={w} partner={partner} />
        </Card>
      ) : (
        <Card title={t("checkin.weekOf", { date: date(view.period) })} icon="🫶">
          <Answers week={w} partner={partner} />
        </Card>
      )}
      <p className="muted">{t("checkin.next", { date: date(view.next) })}</p>
      <DayCard />
      {view.history.length > 0 && (
        <Card title={t("checkin.historyTitle")} icon="📖">
          {view.history.map((h) => (
            <details key={h.period} className="checkin-week">
              <summary>{t("checkin.weekOf", { date: date(h.period) })}</summary>
              <Answers week={h} partner={partner} />
            </details>
          ))}
        </Card>
      )}
    </div>
  );
}

function CheckinForm(props: { partner: string; partnerDone: boolean; period: string; onDone: (v: CheckinView) => void }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [values, setValues] = useState<string[]>(["", "", "", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (values.every((v) => !v.trim())) return setError(t("checkin.empty"));
    setBusy(true);
    setError(null);
    try {
      props.onDone(await api.checkinAnswer(values.map((v) => v.trim())));
    } catch (err) {
      setError(err instanceof ApiFailure && err.code === "plus_required" ? t("checkin.plus") : errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t("checkin.weekOf", { date: props.period })} icon="🫶">
      <p>{t("checkin.formIntro")}</p>
      {props.partnerDone && <p>{t("checkin.partnerDone", { name: props.partner })}</p>}
      <form className="answer-form" noValidate onSubmit={(e) => void submit(e)}>
        {QUESTIONS.map((q, i) => (
          <TextField
            key={q}
            label={t(`checkin.q.${q}`)}
            value={values[i]!}
            onChange={(v) => setValues((vs) => vs.map((x, j) => (j === i ? v : x)))}
            max={ANSWER_MAX}
            multiline
          />
        ))}
        <p className="muted small">{t("checkin.formNote", { name: props.partner })}</p>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy} aria-busy={busy || undefined}>
            {t("checkin.send")}
          </button>
        </div>
      </form>
    </Card>
  );
}

function Answers(props: { week: CheckinWeek; partner: string }) {
  const { t } = useTranslation();
  const { week } = props;
  return (
    <dl className="checkin-answers">
      {QUESTIONS.map((q, i) => {
        const mine = week.mine?.[i] ?? "";
        const theirs = week.partner?.[i] ?? "";
        if (!mine && !theirs) return null;
        return (
          <div key={q}>
            <dt>{t(`checkin.q.${q}`)}</dt>
            {mine && (
              <dd>
                <span className="muted small">{t("checkin.you")}</span>
                <p className="answer-text">{mine}</p>
              </dd>
            )}
            {theirs && (
              <dd>
                <span className="muted small">{props.partner}</span>
                <p className="answer-text">{theirs}</p>
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}

/** The shared weekday: a proposal that applies once both agreed. */
function DayCard() {
  const { t, i18n } = useTranslation();
  const cfg = useConfig();
  const view = cfg.view;
  const agreed = view?.shared.checkin?.day ?? 0;
  const [day, setDay] = useState(agreed);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useBusy();
  if (!view || cfg.mode !== "couple" || !view.partner) return null;
  return (
    <Card title={t("checkin.dayTitle")} icon="🗓️">
      <form
        className="answer-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          void run(() => proposeIfChanged(cfg, "checkin", { day })).then((ok) => ok && setSaved(true));
        }}
      >
        <p>{t("checkin.dayIntro", { day: weekdayName(i18n.language, agreed) })}</p>
        <label className="field-label" htmlFor="checkin-day">
          {t("checkin.dayLabel")}
        </label>
        <select id="checkin-day" className="input" value={day} onChange={(e) => setDay(Number(e.target.value))} disabled={busy}>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <option key={d} value={d}>
              {weekdayName(i18n.language, d)}
            </option>
          ))}
        </select>
        <Shared field="checkin" />
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-secondary" disabled={busy} aria-busy={busy || undefined}>
            {t("checkin.dayPropose")}
          </button>
        </div>
        <p className="muted" role="status">
          {saved ? t("config.saved") : ""}
        </p>
      </form>
    </Card>
  );
}
