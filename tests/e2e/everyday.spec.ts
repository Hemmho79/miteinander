// M23: protection in everyday life. Neutral icon and name on this device (F-46), memorial mode
// for one person alone (F-47).
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { onboard, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

test("neutral icon and name: manifest, icons and title change on this device and stay after a reload (F-46)", async ({ page }) => {
  await onboard(page, "/more");
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "Unauffälliges App-Symbol" }) });
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await card.getByRole("button", { name: "Unauffällig anzeigen" }).click();
  await expect(card.getByRole("status")).toHaveText("Die App heißt auf diesem Gerät jetzt „Notizen“.");
  await page.reload();
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/neutral-de.webmanifest");
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", "/icons/neutral-apple-touch-icon.png");
  await expect(page).toHaveTitle("Notizen");
  const m = await (await page.request.get("/neutral-de.webmanifest")).json();
  expect(m).toMatchObject({ id: "/", name: "Notizen", start_url: "/" });
  expect(JSON.stringify(m)).not.toContain("miteinander");
  await axe(page);
  await page.getByRole("button", { name: "Normales Symbol verwenden" }).click();
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");
  await page.goto("/");
  await expect(page).toHaveTitle(/miteinander/);
});

test("memorial mode: one person turns it on with a confirmation, gets a quiet Heute, the other sees nothing; ending restores (F-47)", async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes");
  const { a, b } = await pairedCouple(browser);
  await a.goto("/more");
  const card = a.locator(".card", { has: a.getByRole("heading", { name: "Gedenkmodus" }) });
  await card.getByRole("button", { name: "Gedenkmodus einschalten" }).click();
  await expect(card.getByText("Gedenkmodus jetzt einschalten?")).toBeVisible();
  await card.getByRole("button", { name: "Ja, einschalten" }).click();
  await expect(card.getByText("Der Gedenkmodus ist an.", { exact: false })).toBeVisible();
  await a.goto("/");
  await expect(a.getByText("Hier ist es still.", { exact: false })).toBeVisible();
  await expect(a.getByRole("heading", { name: "Die Frage des Tages" })).toHaveCount(0);
  await a.goto("/question");
  await expect(a.getByText("Hier ist es still.", { exact: false })).toBeVisible();
  await axe(a);
  // The other person: nothing changed, no trace of it.
  await b.goto("/");
  await expect(b.getByRole("heading", { name: "Die Frage des Tages" })).toBeVisible();
  await expect(b.getByText("Hier ist es still.", { exact: false })).toHaveCount(0);
  await b.goto("/more");
  await expect(b.locator(".card", { has: b.getByRole("heading", { name: "Gedenkmodus" }) }).getByText("Der Gedenkmodus ist an.", { exact: false })).toHaveCount(0);
  // A stays on after a reload, then ends it alone.
  await a.reload();
  await a.goto("/more");
  await card.getByRole("button", { name: "Gedenkmodus beenden" }).click();
  await a.goto("/");
  await expect(a.getByRole("heading", { name: "Die Frage des Tages" })).toBeVisible();
  await expect(a.getByText("Hier ist es still.", { exact: false })).toHaveCount(0);
});
