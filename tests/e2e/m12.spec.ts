// M12: topic packs as a shared choice (F-20, F-82), drafts labelled in test operation (A-12).
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, onboard, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

const packs = (p: Page) => p.locator(".card", { has: p.getByRole("heading", { name: "Themenpakete" }) });

test("packs count only after both agreed; the other person can decline (F-20, F-82)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/profile");
  const card = packs(a);
  await expect(card.getByText("Plus", { exact: true })).toBeVisible();
  // Nothing can be chosen before the consent of this step (N-01).
  await expect(card.getByRole("checkbox", { name: /Auf Distanz/ })).toBeDisabled();
  await card.getByRole("checkbox", { name: /Ich willige ein/ }).check();
  await card.getByRole("checkbox", { name: /Auf Distanz/ }).check();
  await card.getByRole("checkbox", { name: /Lange zusammen/ }).check();
  await card.getByRole("button", { name: "Vorschlagen" }).click();
  await expect(card.getByText("Dein Vorschlag „Auf Distanz, Lange zusammen“ wartet auf die Zustimmung von Sam.")).toBeVisible();
  await axe(a);

  // B sees the proposal live and agrees; B's consent box comes first.
  await b.goto("/profile");
  const cardB = packs(b);
  await expect(cardB.getByText("Alex schlägt vor: „Auf Distanz, Lange zusammen“. Es gilt erst, wenn du auch zustimmst.")).toBeVisible();
  await cardB.getByRole("checkbox", { name: /Ich willige ein/ }).check();
  await cardB.getByRole("button", { name: "Zustimmen" }).click();
  await expect(cardB.getByText("Gilt für euch beide")).toBeVisible();
  await expect(card.getByText("Gilt für euch beide")).toBeVisible();

  // Either can remove it again at once.
  await card.getByRole("button", { name: "Entfernen" }).click();
  await expect(cardB.getByText("Gilt für euch beide")).toHaveCount(0);
});

test("the solo mode has no packs and shows drafts as drafts (A-12)", async ({ page }) => {
  await onboard(page);
  await page.goto("/question");
  await expect(page.getByText("Entwurf · fachlich noch nicht geprüft")).toBeVisible();
  await answerToday(page, "Ein Spaziergang am Fluss");
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Themenpakete" })).toHaveCount(0);
});
