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

self.addEventListener("push", (event) => {
  event.waitUntil(
    pushText().then((t) =>
      self.registration.showNotification(t.title, {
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
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) {
          c.navigate("/question");
          return c.focus();
        }
      }
      return self.clients.openWindow("/question");
    }),
  );
});
