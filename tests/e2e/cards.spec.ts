// M18c (F-94, F-30, F-31): free cards without personal data (bridge days, an idea as a link) and
// cards of the couple (year in hearts) only with paid Plus and both. Drawn on the device;
// nothing goes to another host.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};
const foreignOf = (p: Page) => {
  const list: string[] = [];
  p.on("request", (r) => !r.url().startsWith("http://127.0.0.1") && !r.url().startsWith("blob:") && !r.url().startsWith("data:") && list.push(r.url()));
  return list;
};

test("bridge day card: free, without an account, drawn on the device (F-94)", async ({ page }) => {
  const foreign = foreignOf(page);
  await page.goto("/brueckentage");
  await page.getByLabel("Region").selectOption("DE-BY");
  await page.getByRole("button", { name: "Als Bild teilen" }).click();
  const img = page.getByRole("img", { name: /Brückentage .* Vorschlägen/ });
  await expect(img).toBeVisible();
  expect(await img.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1080, 1350]);
  await axe(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Bild speichern" }).click();
  expect((await download).suggestedFilename()).toMatch(/^brueckentage-\d{4}-DE-BY\.png$/);
  // Other settings: the old picture goes away.
  await page.getByLabel("Region").selectOption("DE-BE");
  await expect(img).toHaveCount(0);
  expect(foreign).toEqual([]);
});

test("an idea as a public link (F-94)", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => Object.defineProperty(navigator, "share", { value: undefined }));
  await page.goto("/idee/date01");
  await expect(page.getByRole("heading", { name: "Kochabend mit einer Zutat, die keine Person kennt" })).toBeVisible();
  await axe(page);
  await page.getByRole("button", { name: "Link teilen" }).click();
  await expect(page.getByText("Link kopiert.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/idee\/date01$/);
  await page.goto("/idee/gibt-es-nicht");
  await expect(page.getByRole("heading", { name: "Idee nicht gefunden" })).toBeVisible();
});

test("year in hearts: numbers for both, the picture only with Plus and both (F-30, F-31)", async ({ browser }) => {
  // Before 1 December only past years open; the current year is tested in December.
  test.skip(new Date().getMonth() !== 11, "the current year opens on 1 December");
  const { a, b } = await pairedCouple(browser);
  const foreign = [...foreignOf(a), ...foreignOf(b)];
  await a.goto("/question");
  await answerToday(a, "GEHEIMA");
  await b.goto("/question");
  await answerToday(b, "GEHEIMB");
  const year = new Date().getFullYear();
  await b.goto("/review");
  const card = b.locator(".card", { has: b.getByRole("heading", { name: `Euer Jahr ${year} in Herzen` }) });
  await expect(card).toBeVisible();
  await expect(card.getByText("Frage gemeinsam aufgedeckt")).toBeVisible();
  await expect(card).not.toContainText("GEHEIM");
  // In the trial: only the way to Plus.
  await expect(card.getByText("Teilen-Karten gibt es mit Plus. In der Testzeit sind sie nicht enthalten.")).toBeVisible();

  await a.goto("/plus");
  await a.getByRole("radio", { name: /Jährlich/ }).check();
  await a.getByLabel("E-Mail-Adresse für Belege").fill("test@example.org");
  await a.getByRole("button", { name: "Weiter zur Zahlung" }).click();
  await a.getByRole("button", { name: "Testzahlung ausführen" }).click();
  await expect(a.getByText("Du zahlst Plus für euch beide.")).toBeVisible();

  await a.goto("/review");
  const ca = a.locator(".card", { has: a.getByRole("heading", { name: `Euer Jahr ${year} in Herzen` }) });
  await ca.getByRole("button", { name: "Teilen anfragen" }).click();
  await expect(ca.getByText("Wartet auf die Zustimmung von Sam.")).toBeVisible();
  await expect(card.getByText("Alex möchte diesen Moment als Karte teilen.")).toBeVisible();
  await axe(b);
  await card.getByRole("button", { name: "Zustimmen" }).click();
  await expect(ca.getByText("Ihr habt beide zugestimmt.")).toBeVisible();
  await ca.getByRole("button", { name: "Vorschau ansehen" }).click();
  await expect(ca.getByRole("img", { name: new RegExp(`Euer Jahr ${year}`) })).toBeVisible();
  const download = a.waitForEvent("download");
  await ca.getByRole("button", { name: "Bild speichern" }).click();
  expect((await download).suggestedFilename()).toBe(`miteinander-${year}.png`);
  await card.getByRole("button", { name: "Freigabe widerrufen" }).click();
  await expect(ca.getByText(/Die Freigabe ist widerrufen/)).toBeVisible();
  await expect(ca.getByRole("button", { name: "Bild speichern" })).toHaveCount(0);
  expect(foreign).toEqual([]);
});

test("date-match card of a heart day: both agree, then the picture; a new kind ends the consent (F-30, F-31)", async ({ browser }) => {
  test.setTimeout(90_000);
  const { a, b } = await pairedCouple(browser);
  const foreign = [...foreignOf(a), ...foreignOf(b)];
  await a.goto("/plus");
  await a.getByRole("radio", { name: /Jährlich/ }).check();
  await a.getByLabel("E-Mail-Adresse für Belege").fill("test@example.org");
  await a.getByRole("button", { name: "Weiter zur Zahlung" }).click();
  await a.getByRole("button", { name: "Testzahlung ausführen" }).click();
  await expect(a.getByText("Du zahlst Plus für euch beide.")).toBeVisible();

  const settings = async (p: Page) => {
    await p.getByLabel("Region").selectOption("DE-BY");
    await p.getByLabel("Urlaubstage gesamt").fill("30");
    await p.getByRole("button", { name: "Speichern" }).click();
    await p.getByRole("button", { name: "Ändern" }).waitFor();
  };
  await a.goto("/plan");
  await a.getByLabel("Von (Monat)").fill("2027-08");
  await a.getByLabel("Bis (Monat)").fill("2027-08");
  await a.getByRole("button", { name: "Planung starten" }).click();
  await settings(a);
  await a.locator('[data-day="2027-08-04"]').click();
  await a.getByRole("button", { name: "Übermitteln" }).click();
  await b.goto("/plan");
  await b.getByRole("button", { name: "Öffnen", exact: true }).click();
  await settings(b);
  await b.locator('[data-day="2027-08-04"]').click();
  await b.getByRole("button", { name: "Übermitteln" }).click();
  await a.locator('[data-day="2027-08-04"].is-planned').click();
  await a.getByRole("button", { name: "Date Night" }).click();
  await b.locator('[data-day="2027-08-04"]').click();
  await b.getByRole("button", { name: "Zustimmen" }).click();
  await expect(b.getByText("Ihr habt euch geeinigt: Date Night.")).toBeVisible();

  const share = (p: Page) => p.locator(".day-share");
  await share(b).getByRole("button", { name: "Teilen anfragen" }).click();
  await expect(share(b).getByText("Wartet auf die Zustimmung von Alex.")).toBeVisible();
  await expect(share(a).getByText("Sam möchte diesen Moment als Karte teilen.")).toBeVisible();
  await share(a).getByRole("button", { name: "Zustimmen" }).click();
  await share(b).getByRole("button", { name: "Vorschau ansehen" }).click();
  await expect(share(b).getByRole("img", { name: /Date Night/ })).toBeVisible();
  await axe(b);
  const download = b.waitForEvent("download");
  await share(b).getByRole("button", { name: "Bild speichern" }).click();
  expect((await download).suggestedFilename()).toBe("miteinander-2027-08-04.png");

  // A proposes another kind: the consent ends, nothing more to export.
  await a.locator(".kind-options").getByRole("button", { name: "Urlaub" }).click();
  await expect(share(b)).toHaveCount(0);
  expect(foreign).toEqual([]);
});
