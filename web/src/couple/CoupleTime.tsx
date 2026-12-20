// Couple time planner (M29, F-22): own free times of a usual week (optionally alternating weeks
// A and B); of the other person only the times both are free. Only times, never who or why.
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton, Skeleton } from "../components/ui";
import { TextField } from "../config/fields";
import { api, ApiFailure, type CouplePattern, type CoupleTimeView } from "./api";
import { useCouple } from "./CoupleContext";
import { useCouplePartnerName } from "./ui";
import { useErrorText } from "./Pairing";

const PARTS = ["morning", "afternoon", "evening"] as const;
const empty = () => Array.from({ length: 21 }, () => false);

function thisMonday(): string {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function useWeekdays(): string[] {
  const { i18n } = useTranslation();
  // 2026-12-07 is a Monday.
  return Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(i18n.language, { weekday: "long" }).format(new Date(2026, 11, 7 + i, 12)));
}

export function CoupleTimeEntry() {
  const { t } = useTranslation();
  const { me } = useCouple();
  if (me?.status !== "paired") return null;
  return (
    <Card title={t("coupletime.title")} icon="🕰️">
      <p>{t("coupletime.intro")}</p>
      <div className="actions">
        <LinkButton href="/paarzeit" label={t("coupletime.open")} />
      </div>
    </Card>
  );
}

function WeekGrid(props: { idPrefix: string; value: boolean[]; onChange: (v: boolean[]) => void }) {
  const { t } = useTranslation();
  const days = useWeekdays();
  return (
    <div className="week-grid">
      {days.map((day, w) => (
        <fieldset key={day} className="week-day">
          <legend>{day}</legend>
          {PARTS.map((part, i) => {
            const k = w * 3 + i;
            return (
              <label key={part} className="check">
                <input
                  type="checkbox"
                  id={`${props.idPrefix}-${k}`}
                  checked={props.value[k]}
                  onChange={(e) => props.onChange(props.value.map((x, j) => (j === k ? e.target.checked : x)))}
                />
                <span>{t(`coupletime.part.${part}`)}</span>
              </label>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}

export function CoupleTimePage() {
  const { t, i18n } = useTranslation();
  const couple = useCouple();
  const partner = useCouplePartnerName();
  const errorText = useErrorText();
  const paired = couple.me?.status === "paired";
  const [view, setView] = useState<CoupleTimeView | null>(null);
  const [a, setA] = useState<boolean[]>(empty);
  const [b, setB] = useState<boolean[]>(empty);
  const [alternating, setAlternating] = useState(false);
  const [anchor, setAnchor] = useState(thisMonday);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!paired) return;
    let alive = true;
    void api.coupleTime().then(
      (v) => alive && setView(v),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [paired, couple.coupleTimeTick]);

  const mineJson = JSON.stringify(view?.mine ?? null);
  useEffect(() => {
    const m = JSON.parse(mineJson) as CouplePattern | null;
    setA(m?.a ?? empty());
    setB(m?.b ?? empty());
    setAlternating(Boolean(m?.b));
    if (m?.anchor) setAnchor(m.anchor);
  }, [mineJson]);

  const send = async (pattern: CouplePattern | null) => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      setView(await api.coupleTimeSet(pattern));
      setSaved(pattern !== null);
    } catch (e) {
      setError(e instanceof ApiFailure && e.code === "plus_required" ? t("coupletime.plus") : errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void send(alternating ? { a, b, anchor } : { a });
  };

  if (!paired) {
    return (
      <Card title={t("coupletime.title")} icon="🕰️">
        <p>{t("coupletime.notPaired")}</p>
      </Card>
    );
  }
  if (!view) {
    return (
      <Card title={t("coupletime.title")} icon="🕰️">
        <Skeleton lines={3} label={t("common.loading")} />
      </Card>
    );
  }
  const dayName = (date: string) => new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long" }).format(Date.parse(`${date}T12:00:00`));
  return (
    <div className="grid">
      <Card title={t("coupletime.togetherTitle")} icon="💞">
        {!view.mine ? (
          <p>{t("coupletime.waitMine")}</p>
        ) : !view.partnerSet ? (
          <p>{t("coupletime.waitPartner", { name: partner })}</p>
        ) : view.together.length ? (
          <>
            <p className="muted">{t("coupletime.togetherHint")}</p>
            <ul className="link-list" aria-label={t("coupletime.togetherTitle")}>
              {view.together.map((d) => (
                <li key={d.date}>
                  <strong>{dayName(d.date)}</strong> <span>{d.parts.map((p) => t(`coupletime.part.${p}`)).join(", ")}</span>
                </li>
              ))}
            </ul>
            <div className="actions">
              <LinkButton href="/plan" label={t("coupletime.toPlan")} secondary />
            </div>
          </>
        ) : (
          <p>{t("coupletime.none")}</p>
        )}
      </Card>

      <Card title={t("coupletime.mineTitle")} icon="🕰️">
        <p>{t("coupletime.intro")}</p>
        <p className="muted">{t("coupletime.onlyTimes")}</p>
        <form className="answer-form" noValidate onSubmit={save}>
          {alternating && <h3 className="sub-title">{t("coupletime.weekA")}</h3>}
          <WeekGrid idPrefix="ct-a" value={a} onChange={setA} />
          <label className="check">
            <input type="checkbox" checked={alternating} onChange={(e) => setAlternating(e.target.checked)} />
            <span>{t("coupletime.alternating")}</span>
          </label>
          {alternating && (
            <>
              <TextField label={t("coupletime.anchor")} type="date" value={anchor} onChange={setAnchor} />
              <h3 className="sub-title">{t("coupletime.weekB")}</h3>
              <WeekGrid idPrefix="ct-b" value={b} onChange={setB} />
            </>
          )}
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="button-primary" disabled={busy}>
              {t("coupletime.save")}
            </button>
            {view.mine && (
              <button type="button" className="button-text" disabled={busy} onClick={() => void send(null)}>
                {t("coupletime.clear")}
              </button>
            )}
          </div>
          {saved && <p role="status">{t("coupletime.saved")}</p>}
        </form>
      </Card>
    </div>
  );
}
