// M24: own questions (F-16) and the "Wer von uns?" round (F-15).
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

const QUESTION = "Welcher Ort mit mir fehlt dir am meisten?";

test("own question: asked, answered by both, the other answer only after both (A-02); declining removes it for both (F-16)", async ({ browser }, info) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/fragen");
  await a.getByLabel("Deine Frage").fill(QUESTION);
  await a.getByRole("button", { name: "Frage stellen" }).click();
  await expect(a.getByRole("status")).toContainText("Deine Frage ist bei Sam");
  await a.getByLabel("Deine Antwort").fill("Antwort-A-geheim");
  await a.getByRole("button", { name: "Antwort abschicken" }).click();
  await expect(a.getByText("Wartet auf Sam", { exact: false })).toBeVisible();

  // Sam: a hint on "Heute", the question, never Alex's answer before answering.
  await b.goto("/");
  await expect(b.getByRole("heading", { name: "Eine Frage für dich" })).toBeVisible();
  await b.getByRole("link", { name: "Zu den eigenen Fragen" }).first().click();
  await expect(b.getByRole("heading", { name: QUESTION })).toBeVisible();
  await expect(b.getByText("Alex hat schon geantwortet", { exact: false })).toBeVisible();
  await expect(b.getByText("Antwort-A-geheim")).toHaveCount(0);
  if (info.project.name === "phone" || info.project.name === "desktop") await axe(b);
  await b.getByLabel("Deine Antwort").fill("Antwort-B-geheim");
  await b.getByRole("button", { name: "Antwort abschicken" }).click();
  await expect(b.getByText("Antwort-A-geheim")).toBeVisible();
  // Alex sees both live.
  await expect(a.getByText("Antwort-B-geheim")).toBeVisible();

  // "Lieber nicht": Sam takes a new question of Alex away, it is gone for both.
  await a.getByLabel("Deine Frage").fill("Eine Frage zu viel?");
  await a.getByRole("button", { name: "Frage stellen" }).click();
  await b.reload();
  const card = b.locator(".card", { has: b.getByRole("heading", { name: "Eine Frage zu viel?" }) });
  await card.getByRole("button", { name: "Lieber nicht" }).click();
  await expect(b.getByRole("heading", { name: "Eine Frage zu viel?" })).toHaveCount(0);
  await expect(a.getByRole("heading", { name: "Eine Frage zu viel?" })).toHaveCount(0);
  // No horizontal overflow.
  expect(await b.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("\"Wer von uns?\" round on one device: only who questions with both names (F-15)", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes");
  await page.goto("/quiz");
  await page.getByLabel("Name von Person 1 (freiwillig)").fill("Kim");
  await page.getByLabel("Name von Person 2 (freiwillig)").fill("Noa");
  await page.getByLabel("Wir bestätigen", { exact: false }).check();
  await page.getByRole("button", { name: "„Wer von uns?“-Runde" }).click();
  for (let i = 0; i < 10; i++) {
    await expect(page.getByRole("radio", { name: "Kim" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Noa" })).toBeVisible();
    await expect(page.getByRole("radio")).toHaveCount(2);
    await page.getByRole("radio", { name: "Kim" }).check();
    await page.getByRole("button", { name: /Weiter|Fertig/ }).click();
  }
});
