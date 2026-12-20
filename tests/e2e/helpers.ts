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
export async function newDevice(
  browser: Browser,
  viewport?: { width: number; height: number },
  opts: { ritualSeen?: boolean; baseURL?: string } = {},
): Promise<BrowserContext> {
  const ip = `198.51.100.${Math.floor(Math.random() * 250) + 1}`;
  const ctx = await browser.newContext({ locale: "de-DE", reducedMotion: "reduce", ...(viewport ? { viewport } : {}), ...(opts.baseURL ? { baseURL: opts.baseURL } : {}), extraHTTPHeaders: { "X-Forwarded-For": `${ip}, 10.${rnd()}.${rnd()}.${rnd()}` } });
  // The closing ritual opens on its own once; most tests are about other things.
  if (opts.ritualSeen !== false) await ctx.addInitScript(() => localStorage.setItem("mt.ritualSeen", "1"));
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
  // Joining derives keys on the device; under a full parallel run this can take longer than 5 s.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Deine persönliche Passphrase", { timeout: 15_000 });
  const personal = await readWords(page);
  await page.getByLabel("Ich habe meine persönliche Passphrase notiert.").check();
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Euer Paarprofil");
  return personal;
}

/** F-81: keep the name, end the dialog after step 1 (A-23), go to the app. */
export async function skipDialog(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Euer Paarprofil");
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: "Dialog beenden" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Geschafft");
  await page.getByRole("button", { name: "Zur App" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Heute");
}

/** Two devices, paired, both through the dialog. */
export async function pairedCouple(browser: Browser, viewport?: { width: number; height: number }) {
  const a = await (await newDevice(browser, viewport)).newPage();
  const b = await (await newDevice(browser, viewport)).newPage();
  const { shared, personal } = await createCouple(a, "Alex");
  await joinCouple(b, shared, "Sam", "Alex");
  await skipDialog(a);
  await skipDialog(b);
  return { a, b, shared, personal };
}

/**
 * M20 (F-101): "Plan" first sets up the calendar (skipped here); a plan for a period with
 * hidden wish days sits below it. Starts such a plan, or opens the existing one (second person).
 */
export async function periodPlan(p: Page, from: string | null, to?: string): Promise<void> {
  await p.goto("/plan");
  const skip = p.getByRole("button", { name: "Überspringen" });
  const setup = p.getByRole("button", { name: "Einrichten" });
  const ready = p.getByRole("heading", { name: "Euer Kalender" });
  await skip.or(setup).or(ready).first().waitFor();
  if (await setup.isVisible()) {
    await setup.click();
    await skip.waitFor();
  }
  if (await skip.isVisible()) await skip.click();
  await ready.waitFor();
  if (from === null) {
    await p.getByRole("button", { name: "Öffnen", exact: true }).click();
    return;
  }
  await p.getByText("Zeitraum mit verdeckten Wunschtagen planen").click();
  await p.getByLabel("Von (Monat)").fill(from);
  await p.getByLabel("Bis (Monat)").fill(to ?? from);
  await p.getByRole("button", { name: "Planung starten" }).click();
}
