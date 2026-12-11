// M27: timeline "Unsere Geschichte" (F-24). Only what both share: the pairing day, the first
// question revealed together, agreed days with a year. No answer content.
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });

test("story: pairing day, first revealed question, agreed day with a year", async ({ browser }, info) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/question");
  await answerToday(a, "GEHEIMA");
  await a.goto("/geschichte");
  const list = a.getByRole("list", { name: "Zeitleiste" });
  await expect(list.getByText("Wir haben uns in miteinander gekoppelt")).toBeVisible();
  await expect(list.getByText("Unsere erste gemeinsam aufgedeckte Frage")).toHaveCount(0);

  await b.goto("/question");
  await answerToday(b, "GEHEIMB");
  await b.goto("/tage");
  const propose = b.locator(".card", { has: b.getByRole("heading", { name: "Tag vorschlagen" }) });
  await propose.getByLabel("Wofür steht der Tag?").fill("Erste Wohnung");
  await propose.getByLabel("Datum").fill("2021-04-01");
  await propose.getByRole("button", { name: "Vorschlagen" }).click();
  await a.goto("/tage");
  await a.getByRole("button", { name: "„Erste Wohnung“ zustimmen" }).click();
  await expect(a.getByText("Erste Wohnung").first()).toBeVisible();

  await a.goto("/more");
  await a.getByRole("link", { name: "Geschichte ansehen" }).click();
  const items = list.getByRole("listitem");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toContainText("1. April 2021");
  await expect(items.nth(0)).toContainText("Erste Wohnung");
  await expect(items.nth(1)).toContainText("Wir haben uns in miteinander gekoppelt");
  await expect(items.nth(2)).toContainText("Unsere erste gemeinsam aufgedeckte Frage");
  await expect(a.getByText("Bisher 1 gemeinsam aufgedeckte Frage.")).toBeVisible();
  await expect(a.locator("#main")).not.toContainText("GEHEIM");
  if (info.project.name === "phone" || info.project.name === "desktop") {
    const r = await new AxeBuilder({ page: a }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
  }
  expect(await a.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
