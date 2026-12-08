// M14: beta limit and feedback contact.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { confirmAge, onboard } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

test("a full beta says so before and after creating; the solo mode stays open", async ({ page }) => {
  // The server's limit is tested in server/src/security.test.ts; here the app's side of it.
  await page.route("**/api/health", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), full: true } });
  });
  await page.route("**/api/pair/create", (route) => route.fulfill({ status: 409, json: { error: "beta_full" } }));
  await page.goto("/");
  await confirmAge(page);
  await page.getByRole("button", { name: /Zu zweit beginnen/ }).click();
  await page.getByRole("button", { name: /Paar anlegen/ }).click();
  await expect(page.getByText(/Die Beta ist gerade voll: Neue Paare/)).toBeVisible();
  await axe(page);
  await page.getByLabel("Dein Name").fill("Alex");
  await page.getByRole("button", { name: "Einladung erstellen" }).click();
  await expect(page.getByRole("alert")).toHaveText("Die Beta ist gerade voll. Probier die App allein aus, bis ein Platz frei wird.");
});

test("the help page offers feedback by email without content", async ({ page }) => {
  await onboard(page, "/help");
  const card = page.locator(".card", { has: page.getByRole("heading", { name: /Support|Kontakt/ }) });
  const link = card.getByRole("link", { name: "Rückmeldung zur App schreiben" });
  await expect(link).toHaveAttribute("href", "mailto:hallo@example.org?subject=R%C3%BCckmeldung%20zu%20miteinander");
  await axe(page);
});
