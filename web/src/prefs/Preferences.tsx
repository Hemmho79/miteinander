// Preferences card in the couple profile and the mini question after the reveal (F-92, M16).
// Own consent first (N-01); every question can be skipped (F-81). The other person sees only
// what both like; a "no" stays secret, and the card says so.
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { COUNTRIES, SUBDIVISIONS, isRegion } from "../../../server/src/shared/holidays";
import { CORE_IDS, MAX_TIMES, PREF_ANSWERS, PREF_AREAS, PREF_ITEMS, TRAVEL_MODES, type PrefAnswer, type PrefAnswers, type Travel, type TravelMode } from "../../../server/src/shared/preferences";
import { loadPack, type Town } from "../ideas/places";
import { Card } from "../components/ui";
import { useNames } from "../config/useConfig";
import { usePreferences, type PreferencesBackend } from "./usePreferences";

const ICON: Record<PrefAnswer, string> = { like: "👍", neutral: "🤷", no: "👎" };

/** One question as three radio buttons; nothing chosen means "not answered". */
function PrefQuestion(props: { id: string; value: PrefAnswer | undefined; onChange: (a: PrefAnswer | null) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  const name = useId();
  return (
    <fieldset className="pref-q" disabled={props.disabled}>
      <legend className="pref-q-label">{t(`prefs.item.${props.id}`)}</legend>
      <div className="pref-options">
        {PREF_ANSWERS.map((a) => (
          <label key={a} className={`pref-option${props.value === a ? " is-checked" : ""}`}>
            <input type="radio" name={name} value={a} checked={props.value === a} onChange={() => props.onChange(a)} />
            <span aria-hidden="true">{ICON[a]}</span> {t(`prefs.answer.${a}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function answered(mine: PrefAnswers) {
  return PREF_ITEMS.filter((i) => mine[i.id] !== undefined).length;
}

export function PreferencesCard() {
  const p = usePreferences();
  const { t } = useTranslation();
  const names = useNames();
  const partner = names.partner || t("solo.partnerDefault");
  const [checked, setChecked] = useState(false);
  const [askWithdraw, setAskWithdraw] = useState(false);
  const [all, setAll] = useState(false);
  const v = p.view;
  if (!v) return null;
  const set = (id: string) => (a: PrefAnswer | null) => void p.answer(id, a);
  return (
    <Card title={t("prefs.title")} icon="🧭" chip={t("prefs.chip")}>
      <p>{t("prefs.intro")}</p>
      <p className="muted">{t("prefs.secret", { name: partner })}</p>
      {p.error && (
        <p className="field-error" role="alert">
          {t("plus.error")}
        </p>
      )}
      {!v.consent ? (
        <>
          <div className="consent">
            <p className="consent-purpose">
              <span aria-hidden="true">ℹ️ </span>
              {t("prefs.purpose")}
            </p>
            <label className="check">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              <span>{t("prefs.consentLabel")}</span>
            </label>
          </div>
          <div className="actions">
            <button type="button" className="button-primary" disabled={!checked} onClick={() => void p.consent()}>
              {t("prefs.start")}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted" role="status">
            {t("prefs.progress", { n: answered(v.mine), total: PREF_ITEMS.length })}
          </p>
          <h3 className="sub-title">{t("prefs.coreTitle")}</h3>
          <div className="pref-list">
            {CORE_IDS.map((id) => (
              <PrefQuestion key={id} id={id} value={v.mine[id]} onChange={set(id)} />
            ))}
          </div>
          {all ? (
            PREF_AREAS.map((area) => (
              <section key={area} className="pref-area">
                <h3 className="sub-title">{t(`prefs.area.${area}`)}</h3>
                <div className="pref-list">
                  {PREF_ITEMS.filter((i) => i.area === area && !i.core).map((i) => (
                    <PrefQuestion key={i.id} id={i.id} value={v.mine[i.id]} onChange={set(i.id)} />
                  ))}
                </div>
              </section>
            ))
          ) : (
            <div className="actions">
              <button type="button" className="button-secondary" onClick={() => setAll(true)}>
                {t("prefs.showAll")}
              </button>
            </div>
          )}
          <Together p={p} partner={partner} />
          <TravelField p={p} partner={partner} />
          <RegionField p={p} />
          <HomeField p={p} />
          <div className="no-print">
            {askWithdraw ? (
              <div className="confirm-box" role="group" aria-label={t("prefs.withdraw")}>
                <p>{t("prefs.withdrawBody")}</p>
                <div className="actions">
                  <button type="button" className="button-danger" autoFocus onClick={() => void p.withdraw().then(() => setAskWithdraw(false))}>
                    {t("prefs.withdrawConfirm")}
                  </button>
                  <button type="button" className="button-text" onClick={() => setAskWithdraw(false)}>
                    {t("plus.keep")}
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="button-text" onClick={() => setAskWithdraw(true)}>
                {t("prefs.withdraw")}
              </button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

function Together(props: { p: PreferencesBackend; partner: string }) {
  const { t } = useTranslation();
  const v = props.p.view!;
  return (
    <section className="pref-together" aria-labelledby="pref-together-title">
      <h3 id="pref-together-title" className="sub-title">
        {t("prefs.togetherTitle")}
      </h3>
      {!v.partnerIn ? (
        <p>{t("prefs.partnerNotYet", { name: props.partner })}</p>
      ) : v.together.length === 0 ? (
        <p>{t("prefs.togetherEmpty")}</p>
      ) : (
        <ul className="pref-chips">
          {v.together.map((id) => (
            <li key={id}>
              <span aria-hidden="true">💞 </span>
              {t(`prefs.item.${id}`)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Region for ideas: optional, only on this device, never sent (F-92). */
function RegionField(props: { p: PreferencesBackend }) {
  const { t } = useTranslation();
  const id = useId();
  const { region } = props.p;
  if (region === undefined) return null;
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {t("prefs.regionLabel")}
      </label>
      <p className="muted small">{t("prefs.regionHint")}</p>
      <select id={id} className="input" value={region ?? ""} onChange={(e) => void props.p.setRegion(isRegion(e.target.value) ? e.target.value : null)}>
        <option value="">{t("prefs.regionNone")}</option>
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
  );
}

/** Travel modes and the longest trip (F-92, M17a): own choice, the other person sees only shared modes. */
function TravelField(props: { p: PreferencesBackend; partner: string }) {
  const { t } = useTranslation();
  const id = useId();
  const v = props.p.view!;
  const travel = v.travel ?? { modes: [], maxTime: null };
  const set = (next: Travel) => void props.p.setTravel(next.modes.length || next.maxTime !== null ? next : null);
  const toggle = (m: TravelMode, on: boolean) =>
    set({ ...travel, modes: TRAVEL_MODES.filter((x) => (x === m ? on : travel.modes.includes(x))) });
  const both = v.travelTogether;
  return (
    <section className="pref-travel" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="sub-title">
        {t("prefs.travel.title")}
      </h3>
      <fieldset className="pref-q">
        <legend className="pref-q-label">{t("prefs.travel.modes")}</legend>
        <div className="pref-options">
          {TRAVEL_MODES.map((m) => (
            <label key={m} className={`pref-option${travel.modes.includes(m) ? " is-checked" : ""}`}>
              <input type="checkbox" checked={travel.modes.includes(m)} onChange={(e) => toggle(m, e.target.checked)} />
              <span aria-hidden="true">{TRAVEL_ICON[m]}</span> {t(`prefs.travel.mode.${m}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-max`}>
          {t("prefs.travel.maxTime")}
        </label>
        <select
          id={`${id}-max`}
          className="input"
          value={travel.maxTime === null ? "" : String(travel.maxTime)}
          onChange={(e) => set({ ...travel, maxTime: e.target.value ? (Number(e.target.value) as Travel["maxTime"]) : null })}
        >
          <option value="">{t("prefs.travel.noLimit")}</option>
          {MAX_TIMES.map((m) => (
            <option key={m} value={m}>
              {t(`prefs.travel.upTo${m}`)}
            </option>
          ))}
        </select>
      </div>
      <p className="muted small" role="status">
        {!both
          ? t("prefs.travel.notBoth", { name: props.partner })
          : both.modes.length === 0
            ? t("prefs.travel.noShared")
            : t("prefs.travel.shared", { list: both.modes.map((m) => t(`prefs.travel.mode.${m}`)).join(", ") })}
      </p>
    </section>
  );
}

const TRAVEL_ICON: Record<TravelMode, string> = { transit: "🚆", car: "🚗", bike: "🚲", walk: "🚶" };

/** Home town for travel times: picked from the region's towns, only on this device (F-92, M17a). */
function HomeField(props: { p: PreferencesBackend }) {
  const { t } = useTranslation();
  const id = useId();
  const { region, home } = props.p;
  const [towns, setTowns] = useState<Town[] | null>(null);
  const [text, setText] = useState(home?.name ?? "");
  useEffect(() => setText(home?.name ?? ""), [home]);
  useEffect(() => {
    let alive = true;
    if (region && region.includes("-")) void loadPack(region).then((p) => alive && setTowns(p?.towns ?? []));
    else setTowns(null);
    return () => {
      alive = false;
    };
  }, [region]);
  if (home === undefined || !towns?.length) return null;
  const pick = (name: string) => {
    setText(name);
    const town = towns.find((x) => x.name === name);
    if (town) void props.p.setHome({ name: town.name, lat: town.lat, lon: town.lon });
  };
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {t("prefs.homeLabel")}
      </label>
      <p className="muted small" id={`${id}-hint`}>
        {t("prefs.homeHint")}
      </p>
      <input id={id} className="input" list={`${id}-list`} value={text} autoComplete="off" aria-describedby={`${id}-hint`} onChange={(e) => pick(e.target.value)} />
      <datalist id={`${id}-list`}>
        {towns.map((x) => (
          <option key={`${x.name}-${x.lat}`} value={x.name} />
        ))}
      </datalist>
      {home && (
        <div className="actions">
          <button type="button" className="button-text" onClick={() => void props.p.setHome(null)}>
            {t("prefs.homeClear")}
          </button>
        </div>
      )}
    </div>
  );
}

const MINI_KEY = "mt.prefMini";

/**
 * After the reveal: at most one open question a day, only with consent (F-92). "Not now" hides it
 * for the day. Without consent nothing shows: no nagging.
 */
export function PrefMiniQuestion(props: { date: string; revealed: boolean }) {
  const p = usePreferences();
  const { t } = useTranslation();
  const [hidden, setHidden] = useState(() => localStorage.getItem(MINI_KEY) === props.date);
  const [asked, setAsked] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const v = p.view;
  const open = v?.consent ? (PREF_ITEMS.find((i) => i.core && v.mine[i.id] === undefined) ?? PREF_ITEMS.find((i) => v.mine[i.id] === undefined)) : undefined;
  // Keep the same question while it is answered, so the card does not jump to the next one.
  useEffect(() => {
    if (open && asked === null) setAsked(open.id);
  }, [open, asked]);
  if (!props.revealed || hidden || !v?.consent || (!open && !done) || !asked) return null;
  const close = () => {
    localStorage.setItem(MINI_KEY, props.date);
    setHidden(true);
  };
  return (
    <Card title={t("prefs.miniTitle")} icon="🧭">
      {done ? (
        <p role="status">{t("prefs.miniThanks")}</p>
      ) : (
        <PrefQuestion
          id={asked}
          value={v.mine[asked]}
          onChange={(a) => {
            void p.answer(asked, a);
            localStorage.setItem(MINI_KEY, props.date);
            setDone(true);
          }}
        />
      )}
      <div className="actions">
        <button type="button" className="button-text" onClick={close}>
          {done ? t("prefs.miniClose") : t("prefs.miniLater")}
        </button>
      </div>
    </Card>
  );
}
