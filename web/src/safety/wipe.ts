// Removes everything this app stores on this device (F-43): solo data, session, PIN, settings.
import { deleteAll } from "../solo/db";

export async function wipeDevice(): Promise<void> {
  await deleteAll();
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("mt.")) localStorage.removeItem(k);
    for (const k of Object.keys(sessionStorage)) if (k.startsWith("mt.")) sessionStorage.removeItem(k);
  } catch {
    /* storage unavailable */
  }
  if ("caches" in window) for (const k of await caches.keys()) await caches.delete(k);
}
