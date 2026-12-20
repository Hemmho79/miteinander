// Push handler, imported by the generated service worker (M9, F-12). Pushes carry no payload:
// the text comes from the device (written by the app in its language), never from the server.
const PUSH_CACHE = "mt-push";

async function pushText() {
  try {
    const res = await (await caches.open(PUSH_CACHE)).match("/push-text");
    if (res) return await res.json();
  } catch {
    /* no text stored yet */
  }
  return { title: "miteinander", body: "", silent: false };
}

/** M27: an important day due today on this device (a week before, the day before, on the day). */
async function dayText() {
  try {
    const res = await (await caches.open(PUSH_CACHE)).match("/push-days");
    if (!res) return null;
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    return (await res.json()).find((e) => e.on === today) || null;
  } catch {
    return null;
  }
}

self.addEventListener("push", (event) => {
  event.waitUntil(
    Promise.all([pushText(), dayText()]).then(([t, day]) =>
      day
        ? self.registration.showNotification(day.title, {
            body: day.body,
            silent: Boolean(t.silent),
            tag: "special-day",
            icon: t.icon || "/icons/icon-192.png",
            badge: t.icon || "/icons/icon-192.png",
            data: { url: "/tage" },
          })
        : self.registration.showNotification(t.title, {
        body: t.body,
        silent: Boolean(t.silent),
        tag: "daily-reminder",
        icon: t.icon || "/icons/icon-192.png",
        badge: t.icon || "/icons/icon-192.png",
        data: { url: "/question" },
      }),
    ),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url === "/tage" ? "/tage" : "/question";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) {
          c.navigate(url);
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
