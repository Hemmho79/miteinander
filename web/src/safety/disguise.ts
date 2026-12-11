// Neutral app icon and name (M23, F-46, E-03, E-04). Only this device: the choice lives in
// localStorage and swaps the manifest, the icons and the window title. A home-screen icon that
// already exists keeps its look on some systems until the app is added again.
import i18n from "../i18n";

const KEY = "mt.disguise";

export function isDisguised(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function link(rel: string): HTMLLinkElement {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement("link");
    el.rel = rel;
    document.head.appendChild(el);
  }
  return el;
}

function meta(name: string): HTMLMetaElement {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.name = name;
    document.head.appendChild(el);
  }
  return el;
}

/** The name shown for the app on this device: the neutral one when chosen. */
export function appName(): string {
  return isDisguised() ? i18n.t("disguise.name") : i18n.t("app.name");
}

/** Points manifest, icons and the iOS title at the chosen look. Runs at start and on every change. */
export function applyDisguise(): void {
  const on = isDisguised();
  const lang = i18n.language === "en" || i18n.language === "fr" ? i18n.language : "de";
  link("manifest").href = on ? `/neutral-${lang}.webmanifest` : "/manifest.webmanifest";
  const icon = link("icon");
  icon.href = on ? "/icons/neutral.svg" : "/icons/icon.svg";
  icon.type = "image/svg+xml";
  link("apple-touch-icon").href = on ? "/icons/neutral-apple-touch-icon.png" : "/icons/apple-touch-icon.png";
  meta("apple-mobile-web-app-title").content = appName();
}

export function setDisguised(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: applies for this visit only */
  }
  applyDisguise();
  void restylePushText();
}

/** Rewrites the stored notification text (see couple/Reminder.tsx) for the chosen look. */
export async function restylePushText(): Promise<void> {
  try {
    const cache = await caches.open("mt-push");
    // Day reminders (M27) name people and days: none in the disguised look.
    if (isDisguised()) await cache.delete("/push-days");
    const old = await cache.match("/push-text");
    if (!old) return;
    const prev = (await old.json()) as { silent?: boolean };
    const on = isDisguised();
    const next = {
      title: on ? appName() : i18n.t("reminder.pushTitle"),
      body: on ? i18n.t("disguise.pushBody") : i18n.t("reminder.pushBody"),
      silent: Boolean(prev.silent),
      icon: on ? "/icons/neutral-192.png" : "/icons/icon-192.png",
    };
    await cache.put("/push-text", new Response(JSON.stringify(next), { headers: { "Content-Type": "application/json" } }));
  } catch {
    /* no cache storage */
  }
}
