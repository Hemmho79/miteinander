import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import de from "./locales/de.json";
import en from "./locales/en.json";
import fr from "./locales/fr.json";
import { getLang, storeLang, type Lang } from "./prefs";

const lang = getLang();
document.documentElement.lang = lang;

void i18n.use(initReactI18next).init({
  resources: { de: { translation: de }, en: { translation: en }, fr: { translation: fr } },
  lng: lang,
  fallbackLng: false, // a missing key must show up, not silently fall back (A-07)
  interpolation: { escapeValue: false }, // React escapes
  returnNull: false,
});

export function setLang(next: Lang): void {
  storeLang(next);
  void i18n.changeLanguage(next);
}

export default i18n;
