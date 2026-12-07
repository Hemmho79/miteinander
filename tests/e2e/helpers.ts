import { expect, type Page } from "@playwright/test";

/** First start: confirm age and choose solo mode (German UI). */
export async function onboard(page: Page, path = "/"): Promise<void> {
  await page.goto("/");
  await page.getByLabel("Ich bestätige, dass ich 18 Jahre oder älter bin.").check();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: /Allein ausprobieren/ }).click();
  await expect(page.getByRole("navigation", { name: "Hauptnavigation" })).toBeVisible();
  if (path !== "/") await page.goto(path);
}

/** Answers today's question with whatever input type it has. */
export async function answerToday(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Antwort speichern" }).waitFor();
  const text = page.getByLabel("Deine Antwort", { exact: true }).and(page.locator("textarea"));
  if (await text.count()) {
    await text.fill("Meine Testantwort");
  } else {
    await page.locator(".option").first().click();
  }
  await page.getByRole("button", { name: "Antwort speichern" }).click();
}
