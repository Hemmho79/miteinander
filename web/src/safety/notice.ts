// One-time notices after a separation, kept in memory only (nothing stays on the device).
import { useSyncExternalStore } from "react";

export type Notice = "unpaired" | "ended" | null;
let current: Notice = null;
const listeners = new Set<() => void>();

export function setNotice(n: Notice): void {
  current = n;
  for (const l of listeners) l();
}

export function useNotice(): Notice {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
