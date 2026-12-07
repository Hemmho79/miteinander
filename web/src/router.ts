import { useEffect, useState } from "react";

export type TabId = "today" | "review" | "question" | "plan" | "more";

export const TABS: { id: TabId; path: string; icon: string }[] = [
  { id: "today", path: "/", icon: "☀️" },
  { id: "review", path: "/review", icon: "📖" },
  { id: "question", path: "/question", icon: "💬" },
  { id: "plan", path: "/plan", icon: "🗓️" },
  { id: "more", path: "/more", icon: "✨" },
];

export function tabForPath(path: string): TabId | null {
  const clean = path.replace(/\/+$/, "") || "/";
  return TABS.find((t) => t.path === clean)?.id ?? null;
}

export function navigate(path: string): void {
  if (path === location.pathname) return;
  history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function usePath(): string {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return path;
}
