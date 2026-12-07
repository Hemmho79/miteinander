// Random id of this person's device (F-53). It lets the server recognise the payer, and for a
// while the other person, in a later couple. The server stores only a keyed hash of it. It is
// removed with all other data when the account is deleted (F-43).
const KEY = "mt.claim";

export function deviceClaim(): string | null {
  try {
    let c = localStorage.getItem(KEY);
    if (!c) {
      const b = crypto.getRandomValues(new Uint8Array(32));
      c = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      localStorage.setItem(KEY, c);
    }
    return c;
  } catch {
    return null;
  }
}
