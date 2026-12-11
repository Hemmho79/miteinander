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

/** Pages outside the tab bar; they belong to the "Mehr" tab. */
export const EXTRA_PAGES = {
  "/setup": "setup",
  "/ritual": "ritual",
  "/profile": "profile",
  "/shared": "shared",
  "/export": "export",
  "/help": "help",
  "/unpair": "unpair",
  "/delete": "delete",
  "/plus": "plus",
  "/privacy": "privacy",
  "/sources": "sources",
  "/brueckentage": "bridges",
  "/quiz": "quiz",
  "/schenken": "gift",
  "/idee": "idea",
  "/fragen": "own",
  "/checkin": "checkin",
  "/haushalt": "house",
  "/tage": "days",
  "/wuensche": "wishes",
  "/geschichte": "story",
  "/paarzeit": "coupletime",
} as const;
export type ExtraPage = (typeof EXTRA_PAGES)[keyof typeof EXTRA_PAGES];

export function extraForPath(path: string): ExtraPage | null {
  // One idea per address (M18c): /idee/<id>.
  if (/^\/idee\/[^/]+\/?$/.test(path)) return "idea";
  const clean = (path.replace(/\/+$/, "") || "/") as keyof typeof EXTRA_PAGES;
  return EXTRA_PAGES[clean] ?? null;
}

/** Pages that work before onboarding and without an account (M10, M18a). */
export const PUBLIC_PATHS = { privacy: "/privacy", bridges: "/brueckentage", quiz: "/quiz", gift: "/schenken", idea: "/idee" } as const;
export function isPublicPage(page: ExtraPage | null): page is keyof typeof PUBLIC_PATHS {
  return page === "privacy" || page === "bridges" || page === "quiz" || page === "gift" || page === "idea";
}
