import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { onboard } from "./helpers";

const TABS = [
  { path: "/", de: "Heute", en: "Today" },
  { path: "/review", de: "Rückblick", en: "Look back" },
  { path: "/question", de: "Frage", en: "Question" },
  { path: "/plan", de: "Plan", en: "Plan" },
  { path: "/more", de: "Mehr", en: "More" },
];

test.use({ locale: "de-DE" });

test("tabs navigate and mark the current page", async ({ page }) => {
  await onboard(page);
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  for (const tab of TABS) {
    await nav.getByRole("link", { name: tab.de }).click();
    await expect(page).toHaveURL(tab.path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(tab.de);
    await expect(nav.getByRole("link", { name: tab.de })).toHaveAttribute("aria-current", "page");
  }
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plan");
});

test("deep link and unknown path", async ({ page }) => {
  await onboard(page, "/plan");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plan");
  await page.goto("/does-not-exist");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Seite nicht gefunden");
});

test("language switch changes texts and lang attribute and persists", async ({ page }) => {
  await onboard(page, "/more");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await page.getByRole("radio", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("More");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("More");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("French: switch, persist, note that content stays English for now (M22)", async ({ page }) => {
  await onboard(page, "/more");
  await page.getByRole("radio", { name: "Français" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Plus");
  await expect(page.locator("#main").getByText(/pas encore disponibles en français/)).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  // No horizontal overflow with the longer French texts.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("theme switch: dark, light, system; persists", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await onboard(page, "/more");
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await bg()).toBe("rgb(255, 248, 245)");
  await page.getByRole("radio", { name: "Dunkel" }).click();
  expect(await bg()).toBe("rgb(20, 11, 22)");
  await page.reload();
  expect(await bg()).toBe("rgb(20, 11, 22)");
  await page.getByRole("radio", { name: "System" }).click();
  expect(await bg()).toBe("rgb(255, 248, 245)");
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await bg()).toBe("rgb(20, 11, 22)");
});

test("segmented control works with arrow keys", async ({ page }) => {
  await onboard(page, "/more");
  await page.getByRole("radio", { name: "System" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Hell" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radio", { name: "Hell" })).toBeFocused();
});

test("menu dialog opens, offers settings and closes with Escape", async ({ page }) => {
  await onboard(page);
  await page.getByRole("button", { name: "Menü öffnen" }).click();
  const dialog = page.getByRole("dialog", { name: "Menü" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("radiogroup", { name: "Sprache" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("PWA: manifest, icons and service worker", async ({ page, request }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBeTruthy();
  const manifest = await (await request.get(href!)).json();
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBe("/");
  for (const icon of manifest.icons) {
    expect((await request.get(icon.src)).status(), icon.src).toBe(200);
  }
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
  const registered = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return Boolean(reg.active);
  });
  expect(registered).toBe(true);
});

test("no requests to third parties", async ({ page }) => {
  const foreign: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.hostname !== "127.0.0.1") foreign.push(r.url());
  });
  await onboard(page);
  for (const tab of TABS) await page.goto(tab.path);
  expect(foreign).toEqual([]);
});

test("security headers incl. CSP; API is not cached", async ({ request }) => {
  const res = await request.get("/");
  expect(res.headers()["content-security-policy"]).toContain("default-src 'self'");
  const api = await request.get("/api/health");
  expect(api.headers()["cache-control"]).toBe("no-store");
});

test("no CSP violations or console errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await onboard(page);
  for (const tab of TABS) await page.goto(tab.path);
  await page.getByRole("button", { name: "Menü öffnen" }).click();
  expect(errors).toEqual([]);
});

for (const scheme of ["light", "dark"] as const) {
  test(`accessibility (axe, WCAG 2.2 AA) in ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await onboard(page);
    for (const tab of TABS) {
      await page.goto(tab.path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(tab.de);
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(result.violations.map((v) => `${tab.path}: ${v.id} ${v.nodes.map((n) => n.target).join(" ")}`)).toEqual([]);
    }
    await page.getByRole("button", { name: "Menü öffnen" }).click();
    const dialogResult = await new AxeBuilder({ page }).include("dialog").withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
    expect(dialogResult.violations.map((v) => v.id)).toEqual([]);
  });

  test(`no horizontal overflow, targets at least 24px (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await onboard(page);
    for (const tab of TABS) {
      await page.goto(tab.path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, tab.path).toBeLessThanOrEqual(0);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("a, button, [role=radio]")]
          .filter((el) => el.offsetParent !== null && !el.classList.contains("skip-link"))
          .map((el) => ({ el: el.textContent?.trim() || el.getAttribute("aria-label"), r: el.getBoundingClientRect() }))
          .filter((x) => x.r.width < 24 || x.r.height < 24)
          .map((x) => x.el),
      );
      expect(small, tab.path).toEqual([]);
    }
  });
}
