// Support contact (M10, F-62): the operator's address from the server's configuration, read from
// /api/health (also allowed in the solo mode, which otherwise sends nothing to the server).
import { useEffect, useState } from "react";
import { rememberContentMode } from "../solo/questions";

let cached: Promise<string | null> | null = null;

/** Reads /api/health once; also remembers which questions the server serves (A-12) for the solo mode. */
export function loadHealth(): Promise<string | null> {
  cached ??= fetch("/api/health")
    .then((r) => (r.ok ? (r.json() as Promise<{ support?: string | null; content?: string }>) : Promise.reject(new Error(String(r.status)))))
    .then((d) => {
      rememberContentMode(d.content);
      return d.support ?? null;
    })
    .catch(() => {
      cached = null;
      return null;
    });
  return cached;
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
