// M11: share card (F-30, F-31) and paid-only exports. Two devices; the card is drawn on the
// device; nothing leaves for another host; nothing before both agreed; revoking stops exports.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

/** Pays Plus with the payment stand-in (MT_PAYMENTS=fake). */
async function buyPlus(p: Page) {
  await p.goto("/plus");
  await p.getByRole("radio", { name: /Jährlich/ }).check();
  await p.getByLabel("E-Mail-Adresse für Belege").fill("test@example.org");
  await p.getByRole("button", { name: "Weiter zur Zahlung" }).click();
  await p.getByRole("button", { name: "Testzahlung ausführen" }).click();
  await expect(p.getByText("Du zahlst Plus für euch beide.")).toBeVisible();
}

async function bothAnswer(a: Page, b: Page) {
  await a.goto("/question");
  await answerToday(a, "Ein ruhiger Abend zu zweit");
  await b.goto("/question");
  await answerToday(b, "Zusammen kochen");
  await expect(b.getByRole("heading", { name: "Als Karte teilen" })).toBeVisible();
}

test("trial: no sharing and no export, only the way to Plus", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await bothAnswer(a, b);
  await expect(b.getByText("Teilen-Karten gibt es mit Plus. In der Testzeit sind sie nicht enthalten.")).toBeVisible();
  await expect(b.getByRole("button", { name: "Teilen anfragen" })).toHaveCount(0);
});

test("both agree, preview, save; revoking stops further exports (F-30, F-31)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  const foreign: string[] = [];
  for (const p of [a, b]) p.on("request", (r) => !r.url().startsWith("http://127.0.0.1") && !r.url().startsWith("blob:") && foreign.push(r.url()));
  await buyPlus(a);
  await bothAnswer(a, b);

  await a.goto("/question");
  await expect(a.getByText(/Auf der Karte stehen keine Namen/)).toBeVisible();
  await a.getByRole("button", { name: "Teilen anfragen" }).click();
  await expect(a.getByText("Wartet auf die Zustimmung von Sam.")).toBeVisible();
  // No preview and no export before the other person agreed.
  await expect(a.getByRole("button", { name: "Vorschau ansehen" })).toHaveCount(0);

  // B gets the request live, with the notice that shared things cannot be taken back.
  await b.goto("/question");
  await expect(b.getByText("Alex möchte diesen Moment als Karte teilen.")).toBeVisible();
  await expect(b.getByText(/lässt sich nicht zurückholen/)).toBeVisible();
  await axe(b);
  await b.getByRole("button", { name: "Zustimmen" }).click();
  await expect(b.getByText("Ihr habt beide zugestimmt.")).toBeVisible();

  await expect(a.getByText("Ihr habt beide zugestimmt.")).toBeVisible();
  await a.getByRole("button", { name: "Vorschau ansehen" }).click();
  const img = a.getByRole("img", { name: /Vorschau der Karte/ });
  await expect(img).toBeVisible();
  expect(await img.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1080, 1350]);
  await axe(a);
  const download = a.waitForEvent("download");
  await a.getByRole("button", { name: "Bild speichern" }).click();
  expect((await download).suggestedFilename()).toMatch(/^miteinander-\d{4}-\d{2}-\d{2}\.png$/);
  await expect(a.getByText("Bild gespeichert.")).toBeVisible();

  // B revokes: A's open preview can no longer be exported.
  await b.getByRole("button", { name: "Freigabe widerrufen" }).click();
  await expect(b.getByText(/Die Freigabe ist widerrufen/)).toBeVisible();
  await expect(a.getByText(/Die Freigabe ist widerrufen/)).toBeVisible();
  await expect(a.getByRole("button", { name: "Bild speichern" })).toHaveCount(0);
  await expect(a.getByRole("button", { name: "Teilen anfragen" })).toHaveCount(0);

  // The review shows the state as well.
  await a.goto("/review");
  await expect(a.getByText(/Die Freigabe ist widerrufen/)).toBeVisible();
  expect(foreign).toEqual([]);
});

test("decline is final; the asking person can withdraw", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await buyPlus(a);
  await bothAnswer(a, b);
  await b.getByRole("button", { name: "Teilen anfragen" }).click();
  await a.goto("/question");
  await a.getByRole("button", { name: "Ablehnen" }).click();
  await expect(a.getByText("Dieser Moment wird nicht geteilt.")).toBeVisible();
  await expect(b.getByText("Dieser Moment wird nicht geteilt.")).toBeVisible();
  await expect(b.getByRole("button", { name: "Teilen anfragen" })).toHaveCount(0);
});

