// After an update the new service worker takes over at once (autoUpdate), but an open or installed
// app keeps running the old code until it is reloaded. Reload when the new worker takes control,
// unless the person is typing: then on the next time the app goes to the background.
const editing = () => {
  const el = document.activeElement;
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit"].includes(el.type)) || (el as HTMLElement | null)?.isContentEditable === true;
};

export function reloadOnUpdate(): void {
  if (!("serviceWorker" in navigator)) return;
  // The first install also changes the controller; only an update replaces one that was there.
  if (!navigator.serviceWorker.controller) return;
  let done = false;
  const reload = () => {
    if (done) return;
    done = true;
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!editing()) return reload();
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && reload());
  });
}
