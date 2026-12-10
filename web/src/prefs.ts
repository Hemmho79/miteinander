// User preferences stored on this device only. Keys must match web/public/theme-init.js.
export type ThemePref = "system" | "light" | "dark";
export type Lang = "de" | "en" | "fr";

const THEME_KEY = "mt.theme";
const LANG_KEY = "mt.lang";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // storage unavailable (private mode): preference lasts for this page only
  }
}

export function getThemePref(): ThemePref {
  const v = read(THEME_KEY);
  return v === "light" || v === "dark" ? v : "system";
}

export function applyTheme(pref: ThemePref): void {
  write(THEME_KEY, pref === "system" ? null : pref);
  if (pref === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", pref);
}

export function getLang(): Lang {
  const v = read(LANG_KEY);
  if (v === "de" || v === "en" || v === "fr") return v;
  const nav = navigator.language.toLowerCase();
  return nav.startsWith("de") ? "de" : nav.startsWith("fr") ? "fr" : "en";
}

export function storeLang(lang: Lang): void {
  write(LANG_KEY, lang);
  document.documentElement.lang = lang;
}
