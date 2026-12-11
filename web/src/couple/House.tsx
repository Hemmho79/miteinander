// Household estimate (M26, F-103): each person estimates alone who takes on which task, visible
// and invisible ones, and how it feels. Revealed once both are done (A-02), then a few prompts to
// talk about the biggest differences. No points, no tally, no done-log. A round stays after the
// next one only if both keep it.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton, Skeleton } from "../components/ui";
import { TextField } from "../config/fields";
import { HOUSE_FEEL, HOUSE_WHO, OWN_TASK_MAX, talkAbout, type HouseAssessment, type HouseFeel, type HouseWho } from "../../../server/src/shared/house";
import { api, ApiFailure, type HouseRound, type HouseView } from "./api";
import { useCouple } from "./CoupleContext";
import { useCouplePartnerName } from "./ui";
import { useErrorText } from "./Pairing";

function useHouse() {
  const { houseTick, me } = useCouple();
  const [view, setView] = useState<HouseView | null>(null);
  const paired = me?.status === "paired";
  useEffect(() => {
    if (!paired) return;
    let alive = true;
    void api.house().then(
      (v) => alive && setView(v),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [houseTick, paired]);
  return [view, setView] as const;
}

function useTaskName() {
  const { t } = useTranslation();
  return (task: HouseRound["tasks"][number]) => (task.key ? t(`house.task.${task.key}`) : (task.text ?? ""));
}

/** On "Heute": only while an open round waits for this person's estimate. */
export function HouseToday() {
  const { t } = useTranslation();
  const [view] = useHouse();
  if (!view?.round || view.round.mine) return null;
  return (
    <Card title={t("house.title")} icon="🧺">
      <p>{t("house.todayOpen")}</p>
      <div className="actions">
        <LinkButton href="/haushalt" label={t("house.toRound")} />
      </div>
    </Card>
  );
}

export function HouseEntry() {
  const { t } = useTranslation();
  const { me } = useCouple();
  if (me?.status !== "paired") return null;
  return (
    <Card title={t("house.title")} icon="🧺">
      <p>{t("house.intro")}</p>
      <div className="actions">
        <LinkButton href="/haushalt" label={t("house.open")} />
      </div>
    </Card>
  );
}

export function HousePage() {
  const { t } = useTranslation();
  const couple = useCouple();
  const partner = useCouplePartnerName();
  const errorText = useErrorText();
  const [view, setView] = useHouse();
  const { i18n } = useTranslation();
  const fmtDate = (ms: number) => new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long", year: "numeric" }).format(ms);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (call: () => Promise<HouseView>) => {
    setBusy(true);
    setError(null);
    try {
      setView(await call());
      return true;
    } catch (e) {
      setError(e instanceof ApiFailure && e.code === "plus_required" ? t("house.plus") : e instanceof ApiFailure && e.code === "too_many" ? t("house.tooManyTasks") : errorText(e));
      void api.house().then(setView, () => undefined);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (couple.me?.status !== "paired") {
    return (
      <Card title={t("house.title")} icon="🧺">
        <p>{t("house.notPaired")}</p>
      </Card>
    );
  }
  if (!view) {
    return (
      <Card title={t("house.title")} icon="🧺">
        <Skeleton lines={3} label={t("common.loading")} />
      </Card>
    );
  }
  const r = view.round;
  const errorLine = error && (
    <p className="field-error" role="alert">
      {error}
    </p>
  );
  return (
    <div className="grid">
      {!r ? (
        <Card title={t("house.title")} icon="🧺">
          <p>{t("house.intro")}</p>
          <p className="muted">{t("house.noPoints")}</p>
          {errorLine}
          <div className="actions">
            <button type="button" className="button-primary" disabled={busy} onClick={() => void run(() => api.houseStart())}>
              {t("house.start")}
            </button>
          </div>
        </Card>
      ) : r.mine === null ? (
        <>
          {!r.partnerDone && <OwnTasks round={r} busy={busy} onAdd={(text) => run(() => api.houseAddTask(text))} onRemove={(id) => void run(() => api.houseRemoveTask(id))} />}
          <EstimateForm round={r} partner={partner} busy={busy} error={errorLine} onSend={(a) => run(() => api.houseEstimate(a))} />
        </>
      ) : r.partner === null ? (
        <Card title={t("house.title")} icon="⏳">
          <p role="status">{t("house.waiting", { name: partner })}</p>
          {errorLine}
          <div className="actions">
            <button type="button" className="button-text" disabled={busy} onClick={() => void run(() => api.houseDelete(r.id))}>
              {t("house.end")}
            </button>
          </div>
        </Card>
      ) : (
        <Revealed round={r} partner={partner} busy={busy} error={errorLine} run={run} />
      )}
      {view.kept.length > 0 && (
        <Card title={t("house.keptTitle")} icon="📖">
          {view.kept.map((k) => (
            <details key={k.id} className="checkin-week">
              <summary>{t("house.roundOf", { date: fmtDate(k.startedAt) })}</summary>
              <Comparison round={k} partner={partner} />
              <div className="actions">
                <button type="button" className="button-text" disabled={busy} onClick={() => void run(() => api.houseDelete(k.id))}>
                  {t("house.deleteKept")}
                </button>
              </div>
            </details>
          ))}
        </Card>
      )}
    </div>
  );
}

function OwnTasks(props: { round: HouseRound; busy: boolean; onAdd: (text: string) => Promise<boolean>; onRemove: (id: string) => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const own = props.round.tasks.filter((x) => x.key === null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (await props.onAdd(text.trim())) setText("");
  };
  return (
    <Card title={t("house.ownTitle")} icon="➕">
      <p>{t("house.ownIntro")}</p>
      {own.length > 0 && (
        <ul className="link-list">
          {own.map((x) => (
            <li key={x.id}>
              <span>{x.text}</span>{" "}
              <button type="button" className="button-text" disabled={props.busy} onClick={() => props.onRemove(x.id)} aria-label={t("house.removeTask", { task: x.text })}>
                {t("house.remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="answer-form" noValidate onSubmit={(e) => void submit(e)}>
        <TextField label={t("house.ownLabel")} value={text} onChange={setText} max={OWN_TASK_MAX} />
        <div className="actions">
          <button type="submit" className="button-secondary" disabled={props.busy}>
            {t("house.add")}
          </button>
        </div>
      </form>
    </Card>
  );
}

function useWhoLabel(partner: string, meName: string, form: boolean) {
  const { t } = useTranslation();
  // In the form: from my view ("Ich"); in the comparison: with names, so both columns read the same.
  return (w: HouseWho) => (form ? t(`house.whoForm.${w}`, { name: partner }) : t(`house.who.${w}`, { me: meName, name: partner }));
}

function EstimateForm(props: { round: HouseRound; partner: string; busy: boolean; error: ReactNode; onSend: (a: HouseAssessment[]) => Promise<boolean> }) {
  const { t } = useTranslation();
  const name = useTaskName();
  const label = useWhoLabel(props.partner, "", true);
  const n = props.round.tasks.length;
  const [who, setWho] = useState<(HouseWho | "")[]>(() => Array(n).fill(""));
  const [feel, setFeel] = useState<(HouseFeel | "")[]>(() => Array(n).fill(""));
  const [missing, setMissing] = useState(0);
  useEffect(() => {
    setWho((w) => (w.length === n ? w : [...w.slice(0, n), ...Array(Math.max(0, n - w.length)).fill("")]));
    setFeel((f) => (f.length === n ? f : [...f.slice(0, n), ...Array(Math.max(0, n - f.length)).fill("")]));
  }, [n]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const open = who.filter((w) => w === "").length;
    setMissing(open);
    if (open > 0) return;
    void props.onSend(who.map((w, i) => ({ who: w as HouseWho, feel: (feel[i] || null) as HouseFeel | null })));
  };
  return (
    <Card title={t("house.estimateTitle")} icon="🧺">
      <p>{t("house.estimateIntro", { name: props.partner })}</p>
      {props.round.partnerDone && <p>{t("house.partnerDone", { name: props.partner })}</p>}
      <form className="answer-form house-form" noValidate onSubmit={submit}>
        {props.round.tasks.map((task, i) => (
          <fieldset key={task.id} className="house-task">
            <legend>{name(task)}</legend>
            {task.key && <p className="muted small">{t(`house.hint.${task.key}`)}</p>}
            <label className="field-label" htmlFor={`who-${task.id}`}>
              {t("house.whoLabel")}
            </label>
            <select
              id={`who-${task.id}`}
              className="input"
              value={who[i] ?? ""}
              aria-invalid={missing > 0 && !who[i] ? true : undefined}
              onChange={(e) => setWho((w) => w.map((x, j) => (j === i ? (e.target.value as HouseWho) : x)))}
            >
              <option value="">{t("house.choose")}</option>
              {HOUSE_WHO.map((w) => (
                <option key={w} value={w}>
                  {label(w)}
                </option>
              ))}
            </select>
            <label className="field-label" htmlFor={`feel-${task.id}`}>
              {t("house.feelLabel")}
            </label>
            <select id={`feel-${task.id}`} className="input" value={feel[i] ?? ""} onChange={(e) => setFeel((f) => f.map((x, j) => (j === i ? (e.target.value as HouseFeel) : x)))}>
              <option value="">{t("house.feelNone")}</option>
              {HOUSE_FEEL.map((f) => (
                <option key={f} value={f}>
                  {t(`house.feel.${f}`)}
                </option>
              ))}
            </select>
          </fieldset>
        ))}
        <p className="muted small">{t("house.sendNote", { name: props.partner })}</p>
        {missing > 0 && (
          <p className="field-error" role="alert">
            {t("house.missing", { count: missing })}
          </p>
        )}
        {props.error}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={props.busy} aria-busy={props.busy || undefined}>
            {t("house.send")}
          </button>
        </div>
      </form>
    </Card>
  );
}

function Revealed(props: { round: HouseRound; partner: string; busy: boolean; error: ReactNode; run: (call: () => Promise<HouseView>) => Promise<boolean> }) {
  const { t } = useTranslation();
  const name = useTaskName();
  const r = props.round;
  const talk = talkAbout(r.mine!, r.partner!);
  return (
    <>
      <Card title={t("house.talkTitle")} icon="💬">
        {talk.length === 0 ? (
          <p>{t("house.talkNone")}</p>
        ) : (
          <ul className="house-talk">
            {talk.map((i) => {
              const heavy = r.mine![i]!.feel === "heavy" || r.partner![i]!.feel === "heavy";
              return <li key={i}>{t(heavy ? "house.talkHeavy" : "house.talkGap", { task: name(r.tasks[i]!) })}</li>;
            })}
          </ul>
        )}
        <p className="muted small">{t("house.talkNote")}</p>
      </Card>
      <Card title={t("house.compareTitle")} icon="🧺">
        <Comparison round={r} partner={props.partner} />
      </Card>
      <Card title={t("house.afterTitle")} icon="🗂️">
        <label className="check">
          <input type="checkbox" checked={r.keepMine} disabled={props.busy} onChange={(e) => void props.run(() => api.houseKeep(e.target.checked))} />
          <span>{t("house.keep")}</span>
        </label>
        <p className="muted small">{r.keepPartner ? t("house.keepPartnerYes", { name: props.partner }) : t("house.keepNote", { name: props.partner })}</p>
        {props.error}
        <div className="actions">
          <button type="button" className="button-secondary" disabled={props.busy} onClick={() => void props.run(() => api.houseStart())}>
            {t("house.again")}
          </button>
          <button type="button" className="button-text" disabled={props.busy} onClick={() => void props.run(() => api.houseDelete(r.id))}>
            {t("house.end")}
          </button>
        </div>
      </Card>
    </>
  );
}

function Comparison(props: { round: HouseRound; partner: string }) {
  const { t } = useTranslation();
  const couple = useCouple();
  const meName = couple.config?.me.name || t("house.meFallback");
  const name = useTaskName();
  const label = useWhoLabel(props.partner, meName, false);
  const r = props.round;
  if (!r.mine || !r.partner) return null;
  return (
    <dl className="checkin-answers">
      {r.tasks.map((task, i) => {
        const m = r.mine![i]!;
        const p = r.partner![i]!;
        return (
          <div key={task.id}>
            <dt>{name(task)}</dt>
            <dd>
              {t("house.yourView", { who: label(m.who) })}
              {m.feel ? ` · ${t(`house.feel.${m.feel}`)}` : ""}
            </dd>
            <dd>
              {t("house.partnerView", { name: props.partner, who: label(p.who) })}
              {p.feel ? ` · ${t(`house.feel.${p.feel}`)}` : ""}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
