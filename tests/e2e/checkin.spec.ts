// M25: weekly check-in (F-102). Answers of the other person only after both (A-02); the weekday
// is a proposal that applies once both agreed (F-82).
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

test("check-in: both answer, revealed only after both; the weekday applies once both agree", async ({ browser }, info) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/");
  await expect(a.getByRole("heading", { name: "Wochen-Check-in" })).toBeVisible();
  await a.getByRole("link", { name: "Check-in beginnen" }).click();
  await a.getByRole("button", { name: "Antworten abschicken" }).click();
  await expect(a.getByRole("alert")).toHaveText("Bitte beantworte mindestens eine Frage.");
  await a.getByLabel("Was war diese Woche schön mit uns?").fill("Schoen-A-geheim");
  await a.getByRole("button", { name: "Antworten abschicken" }).click();
  await expect(a.getByRole("status").first()).toContainText("Sobald Sam auch antwortet");

  await b.goto("/checkin");
  await expect(b.getByText("Alex hat schon geantwortet", { exact: false })).toBeVisible();
  await expect(b.getByText("Schoen-A-geheim")).toHaveCount(0);
  if (info.project.name === "phone" || info.project.name === "desktop") await axe(b);
  await b.getByLabel("Gibt es etwas, das wir klären sollten?").fill("Klaeren-B-geheim");
  await b.getByRole("button", { name: "Antworten abschicken" }).click();
  await expect(b.getByText("Schoen-A-geheim")).toBeVisible();
  await expect(a.getByText("Klaeren-B-geheim")).toBeVisible();
  expect(await b.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Weekday: Alex proposes Wednesday; it applies only after Sam agrees.
  await a.getByLabel("Wochentag").selectOption({ label: "Mittwoch" });
  await a.getByRole("button", { name: "Tag vorschlagen" }).click();
  await expect(a.getByText("am Sonntag", { exact: false }).first()).toBeVisible();
  await b.reload();
  const day = b.locator(".card", { has: b.getByRole("heading", { name: "Tag für den Check-in" }) });
  await day.getByRole("button", { name: /Zustimmen|Annehmen/ }).click();
  await expect(day.getByText("am Mittwoch", { exact: false }).first()).toBeVisible();
});
