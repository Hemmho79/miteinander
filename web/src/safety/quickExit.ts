// Quick exit (F-45, E-03): leaves the app at once for a neutral weather page, without a
// message and without deleting anything. The tab remembers it (sessionStorage only), so
// "Back" does not lead into the app again: the app forwards to the weather page at once.
// A new tab or a fresh start opens the app normally.

export const QUICK_EXIT_URL = "https://www.windy.com/";
const FLAG = "mt.exit";

export function quickExit(): void {
  try {
    sessionStorage.setItem(FLAG, "1");
  } catch {
    /* storage unavailable: leaving still works */
  }
  location.replace(QUICK_EXIT_URL);
}

function exited(): boolean {
  try {
    return sessionStorage.getItem(FLAG) === "1";
  } catch {
    return false;
  }
}

/** Call before rendering. True means: do not render, the page is leaving. */
export function guardQuickExit(): boolean {
  // Pages restored from the back/forward cache do not run scripts again.
  window.addEventListener("pageshow", () => {
    if (exited()) location.replace(QUICK_EXIT_URL);
  });
  if (exited()) {
    location.replace(QUICK_EXIT_URL);
    return true;
  }
  // Escape three times within 1.5 seconds also leaves, from any page.
  let presses: number[] = [];
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const now = Date.now();
    presses = [...presses.filter((t) => now - t < 1500), now];
    if (presses.length >= 3) quickExit();
  });
  return false;
}
