// M17c: budget per plan (F-99) and "Wie war's?". The other amount stays hidden until both tick
// "shared"; the other answer stays hidden until both answered (A-02 rule). Solo: the same on the
// device with the test partner.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { onboard, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};
const day = (p: Page, d: string) => p.locator(`[data-day="${d}"]`);
// Days in the past, so that "Wie war's?" can be answered.
const today = new Date();
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const past = (n: number) => iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - n));
const DAYS = [past(3), past(2)];
const month = (d: string) => d.slice(0, 7);

async function planAndSubmit(p: Page, first: boolean) {
  await p.goto("/plan");
  if (first) {
    await p.getByLabel("Von (Monat)").fill(month(DAYS[0]!));
    await p.getByLabel("Bis (Monat)").fill(month(DAYS[1]!));
    await p.getByRole("button", { name: "Planung starten" }).click();
  } else {
    await p.getByRole("button", { name: "Öffnen", exact: true }).click();
  }
  await expect(p.getByRole("heading", { name: "Deine Wunschtage" })).toBeVisible();
  for (const d of DAYS) await day(p, d).click();
  await expect(day(p, DAYS[1]!)).toHaveAttribute("aria-pressed", "true");
  await p.getByRole("button", { name: "Übermitteln" }).click();
}

const budgetCard = (p: Page) => p.locator("section.card").filter({ has: p.getByRole("heading", { name: "Budget für diesen Plan" }) });

test("couple: budget private until both share; Wie war's revealed after both answered (F-99, A-02)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await planAndSubmit(a, true);
  await planAndSubmit(b, false);
  await day(a, DAYS[0]!).click();
  await a.getByRole("button", { name: "Date Night" }).click();
  await day(b, DAYS[0]!).click();
  await b.getByRole("button", { name: "Zustimmen" }).click();

  // A: 300 € and "shared"; B sees nothing of it.
  await budgetCard(a).getByLabel("Dein Betrag für den ganzen Plan").fill("300");
  await budgetCard(a).getByLabel("Gemeinsames Budget").check();
  await budgetCard(a).getByRole("button", { name: "Budget speichern" }).click();
  await expect(budgetCard(a).getByText(/^Dein Betrag: 300\s€\. Er gilt für die Vorschläge\.$/)).toBeVisible();
  await expect(budgetCard(b).getByText("Noch kein Budget von dir.")).toBeVisible();
  await expect(budgetCard(b)).not.toContainText("300");
  await axe(a);
  // B: 500 € without ticking: the lower amount applies for both.
  await budgetCard(b).getByLabel("Dein Betrag für den ganzen Plan").fill("500");
  await budgetCard(b).getByRole("button", { name: "Budget speichern" }).click();
  for (const p of [a, b]) await expect(budgetCard(p).getByText(/Für die Vorschläge gilt: bis 300\s€/)).toBeVisible();
  await expect(budgetCard(a)).not.toContainText("500");
  // B ticks too: one pot with both shares.
  await budgetCard(b).getByLabel("Gemeinsames Budget").check();
  await budgetCard(b).getByRole("button", { name: "Budget speichern" }).click();
  await expect(budgetCard(a).getByText(/^Euer gemeinsamer Topf: 800\s€ \(du 300\s€, Sam 500\s€\)\.$/)).toBeVisible();
  // A takes it back alone.
  await budgetCard(a).getByRole("button", { name: "Nicht mehr gemeinsam" }).click();
  await expect(budgetCard(b).getByText(/Für die Vorschläge gilt: bis 300\s€/)).toBeVisible();
  await expect(budgetCard(b).getByText("Übersicht")).toBeVisible();

  // Wie war's: A answers first; B sees that, not what.
  const review = (p: Page) => p.locator(".day-review");
  await review(a).getByLabel("Lieber nicht wieder").check();
  await review(a).getByLabel("Ein Satz dazu (freiwillig)").fill("Zu laut für uns");
  await review(a).getByRole("button", { name: "Antwort speichern" }).click();
  await expect(review(a).getByText("Du hast geantwortet. Aufgedeckt wird, wenn Sam auch geantwortet hat.")).toBeVisible();
  await expect(review(b).getByText(/Alex hat schon geantwortet/)).toBeVisible();
  await expect(b.locator("body")).not.toContainText("Zu laut");
  const raw = await b.evaluate(async () => (await fetch("/api/vacation", { headers: { Authorization: `Bearer ${localStorage.getItem("mt.session")}` } })).text());
  expect(raw).not.toMatch(/notAgain|Zu laut/);
  await axe(b);
  await review(b).getByLabel("Schön").check();
  await review(b).getByRole("button", { name: "Antwort speichern" }).click();
  for (const p of [a, b]) await expect(review(p).getByText("Zu laut für uns")).toBeVisible();
  await expect(review(a).getByText(/die Idee für euch beide ausgeblendet/)).toBeVisible();
  // Your days in the review.
  await a.goto("/review");
  await expect(a.getByRole("heading", { name: "Eure Tage" })).toBeVisible();
  await expect(a.locator(".our-days")).toContainText("Zu laut für uns");
  await axe(a);
});

test("solo: budget with the test partner's share, Wie war's answered at once (F-99)", async ({ page }) => {
  await onboard(page, "/plan");
  await page.getByLabel("Von (Monat)").fill(month(DAYS[0]!));
  await page.getByLabel("Bis (Monat)").fill(month(DAYS[1]!));
  await page.getByRole("button", { name: "Planung starten" }).click();
  for (const d of [past(5), past(4), ...DAYS]) await day(page, d).click();
  await page.getByRole("button", { name: "Übermitteln" }).click();
  await page.locator("[data-day].is-planned").first().click();
  await page.getByRole("button", { name: "Ausflug" }).click();
  await budgetCard(page).getByLabel("Dein Betrag für den ganzen Plan").fill("150");
  await budgetCard(page).getByLabel("Gemeinsames Budget").check();
  await budgetCard(page).getByRole("button", { name: "Budget speichern" }).click();
  await expect(budgetCard(page).getByText(/Euer gemeinsamer Topf: .* \(du 150\s€, Testperson .*\)\./)).toBeVisible();
  await expect(budgetCard(page).getByText(/Übrig für den offenen Tag/)).toBeVisible();
  await page.locator(".day-review").getByLabel("Schön").check();
  await page.locator(".day-review").getByRole("button", { name: "Antwort speichern" }).click();
  await expect(page.locator(".day-review .review-both")).toContainText("Testperson");
  await axe(page);
});
