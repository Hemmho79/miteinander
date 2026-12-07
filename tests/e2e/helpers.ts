import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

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
export async function answerToday(page: Page, textAnswer = "Meine Testantwort"): Promise<void> {
  await page.getByRole("button", { name: "Antwort speichern" }).waitFor();
  const text = page.getByLabel("Deine Antwort", { exact: true }).and(page.locator("textarea"));
  if (await text.count()) {
    await text.fill(textAnswer);
  } else {
    await page.locator(".option").first().click();
  }
  await page.getByRole("button", { name: "Antwort speichern" }).click();
}

/** Confirms the age on a fresh page (German UI). */
export async function confirmAge(page: Page): Promise<void> {
  await page.getByLabel("Ich bestätige, dass ich 18 Jahre oder älter bin.").check();
  await page.getByRole("button", { name: "Weiter" }).click();
}

/**
 * A browser context that looks like its own client to the server: the rate limit counts per
 * address, and the server trusts X-Forwarded-For from loopback (in production: from nginx).
 */
export async function newDevice(browser: Browser, viewport?: { width: number; height: number }): Promise<BrowserContext> {
  const ip = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
  const ctx = await browser.newContext({ locale: "de-DE", reducedMotion: "reduce", ...(viewport ? { viewport } : {}), extraHTTPHeaders: { "X-Forwarded-For": `${ip}, 10.${rnd()}.${rnd()}.${rnd()}` } });
  return ctx;
}
const rnd = () => Math.floor(Math.random() * 250) + 1;

/** Reads the words of a word list (without the visible numbers). */
export async function readWords(page: Page, list = page.locator(".word-list").first()): Promise<string[]> {
  return list.locator("li").evaluateAll((els) => els.map((el) => el.lastChild?.textContent?.trim() ?? ""));
}

/** Person A creates a couple; returns the shared and the personal passphrase. */
export async function createCouple(page: Page, name: string): Promise<{ shared: string[]; personal: string[] }> {
  await page.goto("/");
  await confirmAge(page);
  await page.getByRole("button", { name: /Zu zweit beginnen/ }).click();
  await page.getByRole("button", { name: /Paar anlegen/ }).click();
  await page.getByLabel("Dein Name").fill(name);
  await page.getByRole("button", { name: "Einladung erstellen" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Deine persönliche Passphrase");
  const personal = await readWords(page);
  await page.getByLabel("Ich habe meine persönliche Passphrase notiert.").check();
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(page.getByRole("heading", { name: "Einladung für deine Person" })).toBeVisible();
  const shared = await readWords(page);
  return { shared, personal };
}

/** Person B opens the invitation link, confirms the name shown and joins. */
export async function joinCouple(page: Page, shared: string[], name: string, creatorName: string): Promise<string[]> {
  await page.goto(`/join#${shared.join("-")}`);
  await confirmAge(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Du koppelst dich mit ${creatorName}`);
  await page.getByLabel("Dein Name").fill(name);
  await page.getByRole("button", { name: "Koppeln" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Deine persönliche Passphrase");
  const personal = await readWords(page);
  await page.getByLabel("Ich habe meine persönliche Passphrase notiert.").check();
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Heute");
  return personal;
}
