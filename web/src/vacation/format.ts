// Date and region formatting shared by the planner and the public bridge day page (M18a).
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { parse, type Region } from "../../../server/src/shared/holidays";

export function useFmt() {
  const { i18n } = useTranslation();
  const lang = i18n.language.startsWith("en") ? "en" : "de";
  return useMemo(() => {
    const day = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const wd = new Intl.DateTimeFormat(lang, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    const month = new Intl.DateTimeFormat(lang, { month: "long", year: "numeric", timeZone: "UTC" });
    const num = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
    return {
      range: (a: string, b: string) => (a === b ? day.format(parse(a)) : day.formatRange(parse(a), parse(b))),
      weekdayDate: (d: string) => wd.format(parse(d)),
      monthRange: (a: string, b: string) => (a === b ? month.format(parse(`${a}-01`)) : month.formatRange(parse(`${a}-01`), parse(`${b}-01`))),
      num: (n: number) => num.format(n),
      date: (ms: number) => new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", year: "numeric" }).format(ms),
    };
  }, [lang]);
}

export function regionLabel(t: (k: string) => string, r: Region) {
  const [c, s] = r.split("-");
  return s ? t(`vacation.region.${c}-${s}`) : t(`vacation.region.${c}`);
}
