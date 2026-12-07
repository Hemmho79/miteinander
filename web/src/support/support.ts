// Support contact (M10, F-62): the operator's address from the server's configuration, read from
// /api/health (also allowed in the solo mode, which otherwise sends nothing to the server).
import { useEffect, useState } from "react";

let cached: Promise<string | null> | null = null;

function load(): Promise<string | null> {
  cached ??= fetch("/api/health")
    .then((r) => (r.ok ? (r.json() as Promise<{ support?: string | null }>) : Promise.reject(new Error(String(r.status)))))
    .then((d) => d.support ?? null)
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
    void load().then((e) => alive && setEmail(e));
    return () => {
      alive = false;
    };
  }, []);
  return email;
}
