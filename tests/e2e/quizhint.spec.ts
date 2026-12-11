// Couple quiz entry points (F-94): hints after answering, after the reveal, on Today and in More.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, onboard, pairedCouple } from "./helpers";

test.use({ locale: "de-DE" });

const axe = async (page: Page) => {
  // Measure after the reveal animation, not halfway through a fade.
  await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== "running"));
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const tabs = (page: Page) => page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link");

test("solo: quiz hints appear only after answering, lead to the quiz and can be hidden; More has the group", async ({ page }) => {
  await onboard(page);
  const before = await tabs(page).allTextContents();
  // Before answering: no hint on Today.
  await expect(page.getByRole("heading", { name: "Zeit zu zweit?" })).toHaveCount(0);
  await page.goto("/question");
  await expect(page.getByRole("heading", { name: "Seid ihr gerade zusammen?" })).toHaveCount(0);

  await answerToday(page);
  await expect(page.getByRole("heading", { name: "Seid ihr gerade zusammen?" })).toBeVisible();
  await page.getByRole("button", { name: "Gemeinsam aufdecken" }).click({ timeout: 10000 });
  await expect(page.getByRole("heading", { name: "Noch Lust auf mehr?" })).toBeVisible();
  await axe(page);
  // The tab bar never changes (WCAG 3.2.3).
  expect(await tabs(page).allTextContents()).toEqual(before);

  await page.getByRole("link", { name: "Paar-Quiz spielen" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Paar-Quiz");
  await page.goBack();

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Zeit zu zweit?" })).toBeVisible();
  await page.getByRole("button", { name: "Diese Hinweise ausblenden" }).click();
  await expect(page.getByRole("heading", { name: "Zeit zu zweit?" })).toHaveCount(0);
  await page.goto("/question");
  await expect(page.getByRole("heading", { name: "Noch Lust auf mehr?" })).toHaveCount(0);

  // More keeps the entry at the top, also with hints off.
  await page.goto("/more");
  const first = page.locator("main .card").first();
  await expect(first.getByRole("heading", { name: "Gemeinsam spielen" })).toBeVisible();
  await first.getByRole("link", { name: "Paar-Quiz spielen" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Paar-Quiz");
});

test("paired: hint while waiting and after the reveal; the quiz starts with both names, nothing is sent", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/question");
  await answerToday(a, "Antwort Alex 4H");
  await expect(a.getByRole("heading", { name: "Seid ihr gerade zusammen?" })).toBeVisible();
  // The partner who has not answered sees no hint.
  await b.goto("/question");
  await expect(b.getByText("Alex hat schon geantwortet.")).toBeVisible();
  await expect(b.getByRole("heading", { name: "Seid ihr gerade zusammen?" })).toHaveCount(0);
  await answerToday(b, "Antwort Sam 4H");
  await expect(a.getByRole("heading", { name: "Noch Lust auf mehr?" })).toBeVisible();
  await axe(a);

  const api: string[] = [];
  a.on("request", (r) => {
    if (r.url().includes("/api/") && r.method() !== "GET") api.push(r.url());
  });
  await a.getByRole("link", { name: "Paar-Quiz spielen" }).click();
  await expect(a.getByLabel("Name von Person 1 (freiwillig)")).toHaveValue("Alex");
  await expect(a.getByLabel("Name von Person 2 (freiwillig)")).toHaveValue("Sam");
  await a.getByRole("button", { name: "Quiz starten" }).click();
  await expect(a.getByText("Alex ist dran")).toBeVisible();
  expect(api).toEqual([]);
});
