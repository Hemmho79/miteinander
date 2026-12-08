// Support contact (M10, F-62): the operator's address from the server's configuration, read from
// /api/health (also allowed in the solo mode, which otherwise sends nothing to the server).
import { useEffect, useState } from "react";
import { rememberContentMode } from "../solo/questions";

type Health = { support: string | null; full: boolean };
let cached: Promise<Health> | null = null;

function health(): Promise<Health> {
  cached ??= fetch("/api/health")
    .then((r) => (r.ok ? (r.json() as Promise<{ support?: string | null; content?: string; full?: boolean }>) : Promise.reject(new Error(String(r.status)))))
    .then((d) => {
      rememberContentMode(d.content);
      return { support: d.support ?? null, full: d.full === true };
    })
    .catch(() => {
      cached = null;
      return { support: null, full: false };
    });
  return cached;
}

/** Reads /api/health once; also remembers which questions the server serves (A-12) for the solo mode. */
export function loadHealth(): Promise<string | null> {
  return health().then((h) => h.support);
}

/** M14: whether the beta has no seat left for a new couple. The solo mode is always open. */
export function useBetaFull(): boolean {
  const [full, setFull] = useState(false);
  useEffect(() => {
    let alive = true;
    void health().then((h) => alive && setFull(h.full));
    return () => {
      alive = false;
    };
  }, []);
  return full;
}

/** undefined while loading, null when no address is configured. */
export function useSupportEmail(): string | null | undefined {
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void loadHealth().then((e) => alive && setEmail(e));
    return () => {
      alive = false;
    };
  }, []);
  return email;
}
