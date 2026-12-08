// Public bridge day calculator (F-94, M18a): open to everyone, without an account. Everything is
// computed on the device; nothing is stored or sent. The settings live only in this page's state.
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { COUNTRIES, SUBDIVISIONS, holidaysBetween, type Region } from "../../../server/src/shared/holidays";
import { Card, LinkButton, Segmented } from "../components/ui";
import { FIVE_DAYS, SIX_DAYS, bridges, type WorkSettings } from "./calc";
import { BridgesShare } from "./BridgesShare";
import { regionLabel, useFmt } from "./format";

export function PublicBridgesPage(props: { onboarded: boolean }) {
  const { t } = useTranslation();
  const f = useFmt();
  const now = new Date();
  const thisYear = now.getFullYear();
  const today = `${thisYear}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const [region, setRegion] = useState<Region>("DE");
  // In December the coming year is what people plan.
  const [year, setYear] = useState(String(now.getMonth() === 11 ? thisYear + 1 : thisYear));
  const [week, setWeek] = useState<"five" | "six">("five");
  const settings: WorkSettings = useMemo(() => ({ region, workdays: week === "five" ? FIVE_DAYS : SIX_DAYS, halfDays: false }), [region, week]);
  // Only what still lies ahead.
  const from = year === String(thisYear) ? today : `${year}-01-01`;
  const to = `${year}-12-31`;
  const list = useMemo(() => bridges(settings, from, to), [settings, from, to]);
  const hol = useMemo(() => holidaysBetween([region], `${Number(year) - 1}-12-01`, `${Number(year) + 1}-01-31`), [region, year]);
  const names = (a: string, b: string) => {
    const ids = [...hol.entries()].filter(([d]) => d >= a && d <= b).flatMap(([, h]) => h.map((x) => x.id));
    return [...new Set(ids)].map((id) => t(`vacation.holiday.${id}`)).join(", ");
  };

  return (
    <div className="grid grid-single">
      <Card title={t("bridgesPublic.settingsTitle")} icon="🌉">
        <p>{t("bridgesPublic.intro")}</p>
        <div className="answer-form">
          <div className="field">
            <label className="field-label" htmlFor="pub-region">
              {t("vacation.regionLabel")}
            </label>
            <select id="pub-region" className="input" value={region} onChange={(e) => setRegion(e.target.value)}>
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
            <span className="field-label">{t("bridgesPublic.year")}</span>
            <Segmented
              label={t("bridgesPublic.year")}
              value={year}
              options={[thisYear, thisYear + 1].map((y) => ({ value: String(y), label: String(y) }))}
              onChange={setYear}
            />
          </div>
          <div className="field">
            <span className="field-label">{t("vacation.workdaysLabel")}</span>
            <Segmented
              label={t("vacation.workdaysLabel")}
              value={week}
              options={[
                { value: "five", label: t("vacation.five") },
                { value: "six", label: t("vacation.six") },
              ]}
              onChange={setWeek}
            />
          </div>
        </div>
      </Card>

      <Card title={t("bridgesPublic.resultTitle", { year, region: regionLabel(t, region) })} icon="📅">
        <p role="status" className="bridges-sum">
          {list.length === 0 ? t("vacation.bridgesNone") : t("bridgesPublic.sum", { count: list.length })}
        </p>
        {list.length > 0 && (
          <ul className="bridge-list">
            {list.map((b) => (
              <li key={b.leave.join()} className="bridge">
                <div>
                  <p className="bridge-main">{t("vacation.bridgeMain", { leave: f.num(b.cost), free: b.free })}</p>
                  <p className="muted">
                    {t("vacation.bridgeDays", { days: b.leave.map(f.weekdayDate).join(", "), range: f.range(b.from, b.to) })}
                  </p>
                  <p className="muted small">{names(b.from, b.to)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="muted small">{t("bridgesPublic.note")}</p>
        <BridgesShare list={list} title={t("bridgesPublic.resultTitle", { year, region: regionLabel(t, region) })} fileName={`brueckentage-${year}-${region}.png`} />
      </Card>

      <Card title={t("bridgesPublic.appTitle")} icon="💞">
        <p>{t("bridgesPublic.appBody")}</p>
        <div className="actions">
          <LinkButton href={props.onboarded ? "/plan" : "/"} label={t(props.onboarded ? "bridgesPublic.appOpen" : "bridgesPublic.appTry")} />
        </div>
      </Card>
    </div>
  );
}
