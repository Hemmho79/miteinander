// Daily reminder (M9, F-12, E-07, N-11). Off until the person turns it on. The time is in the
// person's own time zone. Pushes carry no content; the text below is written into the device's
// cache for the service worker. Where push does not work, "Heute" shows the hint instead.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import { TextField } from "../config/fields";
import { LinkButton } from "../components/ui";
import { api, type ReminderView } from "./api";
import { useCouple } from "./CoupleContext";
import { useErrorText } from "./Pairing";
import { appName, isDisguised } from "../safety/disguise";

const zone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Berlin";
  } catch {
    return "Europe/Berlin";
  }
};

type DeviceState = "unsupported" | "denied" | "off" | "on";

function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64url.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** The notification text, in the app's language, for the service worker (no content from the server). */
async function storeText(title: string, body: string, silent: boolean, icon: string) {
  try {
    const cache = await caches.open("mt-push");
    await cache.put("/push-text", new Response(JSON.stringify({ title, body, silent, icon }), { headers: { "Content-Type": "application/json" } }));
  } catch {
    /* no cache storage: the worker falls back to the app name */
  }
}

function useReminder() {
  const [view, setView] = useState<ReminderView | null>(null);
  const { t, i18n } = useTranslation();
  useEffect(() => {
    let alive = true;
    void api.reminder().then(
      (v) => alive && setView(v),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    // With the neutral look (F-46) the notification gives nothing away either.
    if (view) void storeText(isDisguised() ? appName() : t("reminder.pushTitle"), isDisguised() ? t("disguise.pushBody") : t("reminder.pushBody"), view.quiet, isDisguised() ? "/icons/neutral-192.png" : "/icons/icon-192.png");
  }, [view, t, i18n.language]);
  return [view, setView] as const;
}

/** "Mehr": time, quiet mode, and whether this device gets notifications. */
export function ReminderCard() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [view, setView] = useReminder();
  const memorial = useCouple().me?.memorial ?? false;
  const [enabled, setEnabled] = useState(false);
  const [time, setTime] = useState("19:00");
  const [quiet, setQuiet] = useState(false);
  const [device, setDevice] = useState<DeviceState>("off");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!view) return;
    setEnabled(view.enabled);
    setTime(view.time);
    setQuiet(view.quiet);
    if (!view.push.available || !pushSupported()) setDevice("unsupported");
    else if (Notification.permission === "denied") setDevice("denied");
    else setDevice(view.thisDevice ? "on" : "off");
  }, [view]);

  if (!view) return null;

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      setView(await api.setReminder({ enabled, time, timeZone: zone(), quiet }));
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function deviceOn() {
    setBusy(true);
    setError(null);
    try {
      if ((await Notification.requestPermission()) !== "granted") {
        setDevice("denied");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(view!.push.publicKey!) });
      setView(await api.pushSubscribe(sub.endpoint));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function deviceOff() {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      await (await reg.pushManager.getSubscription())?.unsubscribe();
      setView(await api.pushUnsubscribe());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("reminder.title")} icon="⏰" chip={view.enabled ? view.time : undefined}>
      <p>{t("reminder.body")}</p>
      {memorial && <p className="muted">{t("memorial.reminderPaused")}</p>}
      <label className="check">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        <span>{t("reminder.enabled")}</span>
      </label>
      {enabled && (
        <>
          <TextField label={t("reminder.time")} hint={t("reminder.timeHint", { zone: zone() })} type="time" value={time} onChange={setTime} />
          <label className="check">
            <input type="checkbox" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} />
            <span>{t("reminder.quiet")}</span>
          </label>
        </>
      )}
      <div className="actions">
        <button type="button" className="button-primary" disabled={busy || !/^\d\d:\d\d$/.test(time)} aria-busy={busy || undefined} onClick={() => void save()}>
          {t("reminder.save")}
        </button>
      </div>
      {saved && <p role="status">{t("reminder.saved")}</p>}

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {/* Which devices notify matters only once the reminder is on (design review M9). */}
      {view.enabled && (
        <>
          <h3 className="sub-title">{t("reminder.deviceTitle")}</h3>
          <p>{t(`reminder.device.${device}`)}</p>
          {(device === "off" || device === "on") && <p className="muted">{t("reminder.pushNotice")}</p>}
        </>
      )}
      {view.enabled && device === "off" && (
        <div className="actions">
          <button type="button" className="button-secondary" disabled={busy} onClick={() => void deviceOn()}>
            {t("reminder.deviceOn")}
          </button>
        </div>
      )}
      {view.enabled && device === "on" && (
        <div className="actions">
          <button type="button" className="button-secondary" disabled={busy} onClick={() => void deviceOff()}>
            {t("reminder.deviceOff")}
          </button>
        </div>
      )}
    </Card>
  );
}

function minutesIn(tz: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const get = (k: string) => Number(parts.find((p) => p.type === k)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

/** "Heute": the reminder inside the app, for when no push arrives (N-11). */
export function ReminderHint() {
  const { t } = useTranslation();
  const { today } = useCouple();
  const [view] = useReminder();
  if (!view?.enabled || !today || today.mine) return null;
  const [h, m] = view.time.split(":").map(Number) as [number, number];
  let due = false;
  try {
    due = minutesIn(view.timeZone) >= h * 60 + m;
  } catch {
    due = false;
  }
  if (!due) return null;
  return (
    <div className="separation-notice">
      <Card title={t("reminder.hintTitle")} icon="⏰">
        <p>{t("reminder.hintBody")}</p>
        <div className="actions">
          <LinkButton href="/question" label={t("solo.answerNow")} secondary />
        </div>
      </Card>
    </div>
  );
}
