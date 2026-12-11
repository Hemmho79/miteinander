// M18b (F-94): Plus as a gift. A test code from the server command is redeemed in the app and
// counts for both; removing the test codes removes that Plus again.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pairedCouple } from "./helpers";

const port = 3198;
test.use({ locale: "de-DE", baseURL: `http://127.0.0.1:${port + 1}` });
// One size only: "remove-test" removes every test code on that server, so two runs would collide.
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop", "logic tested on one size"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};
// The server with the trial over (playwright.config.ts) keeps its data here.
const gift = (...args: string[]) => execFileSync("node", ["dist/server/gift-cli.js", ...args], { env: { ...process.env, DATA_DIR: ".e2e-data-paid" }, encoding: "utf8" });

test("a test code from the server command gives Plus to both; removing test codes takes it back (F-94)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  const code = /: ([0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4})$/m.exec(gift("test", "year"))![1]!;

  await a.goto("/plus");
  await expect(a.getByRole("heading", { name: "Gutschein einlösen" })).toBeVisible();
  await axe(a);
  const field = a.getByLabel("Gutscheincode (16 Zeichen)");
  await field.fill("ABCD");
  await a.getByRole("button", { name: "Einlösen" }).click();
  await expect(a.getByRole("alert")).toHaveText(/Ein Gutscheincode hat 16 Zeichen/);
  await field.fill("ABCD-EFGH-JKMN-PQRS");
  await a.getByRole("button", { name: "Einlösen" }).click();
  await expect(a.getByRole("alert")).toHaveText("Dieser Code passt nicht, ist abgelaufen oder wurde schon eingelöst.");
  await axe(a);
  await field.fill(code.toLowerCase().replace(/-/g, " "));
  await a.getByRole("button", { name: "Einlösen" }).click();
  await expect(a.getByText("Du hast einen Gutschein für euch beide eingelöst.")).toBeVisible();
  await expect(a.getByRole("heading", { name: "Gutschein einlösen" })).toHaveCount(0);
  await expect(a.getByRole("button", { name: "Abo kündigen" })).toHaveCount(0);
  // The other person sees it live.
  await b.goto("/plus");
  await expect(b.getByText("Alex hat einen Gutschein für euch beide eingelöst.")).toBeVisible();
  await b.goto("/question");
  await expect(b.getByRole("button", { name: "Antwort speichern" })).toBeVisible();

  expect(gift("remove-test")).toMatch(/Removed \d+ test code\(s\) and \d+ Plus license\(s\)/);
  await a.goto("/plus");
  await expect(a.getByText(/Die Testzeit zu zweit ist vorbei/)).toBeVisible();
  await expect(a.getByRole("heading", { name: "Gutschein einlösen" })).toBeVisible();
});

test("a gift code bought without an account is shown after payment and can be redeemed (F-94)", async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: `http://127.0.0.1:${port + 1}`, locale: "de-DE" });
  const buyer = await ctx.newPage();
  const sent: string[] = [];
  buyer.on("request", (r) => sent.push(r.url()));
  await buyer.goto("/schenken");
  await expect(buyer.getByRole("heading", { name: "Gutschein kaufen" })).toBeVisible();
  await axe(buyer);
  await buyer.getByRole("radio", { name: /Plus ohne Ablauf/ }).check();
  await buyer.getByLabel("E-Mail-Adresse für Belege").fill("kein-mail");
  await buyer.getByRole("button", { name: "Weiter zur Zahlung" }).click();
  await expect(buyer.getByRole("alert")).toHaveText("Bitte gib eine gültige E-Mail-Adresse ein.");
  await buyer.getByLabel("E-Mail-Adresse für Belege").fill("giver@example.org");
  await buyer.getByRole("button", { name: "Weiter zur Zahlung" }).click();
  await buyer.getByRole("button", { name: "Testzahlung ausführen" }).click();
  const shown = buyer.locator(".gift-code");
  await expect(shown).toHaveText(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  await expect(buyer.getByText(/^Einlösbar bis /)).toBeVisible();
  await axe(buyer);
  const code = (await shown.textContent())!;
  // The purchase key sits behind "#": it is never part of a request.
  expect(buyer.url()).toMatch(/\/schenken#[\w-]+\.[\w-]+$/);
  const key = buyer.url().split("#")[1]!;
  expect(sent.some((u) => u.includes(key.split(".")[1]!))).toBe(false);
  // A reload in the same tab shows the code again.
  await buyer.reload();
  await expect(shown).toHaveText(code);

  const { a, b } = await pairedCouple(browser);
  await a.goto("/plus");
  await a.getByLabel("Gutscheincode (16 Zeichen)").fill(code);
  await a.getByRole("button", { name: "Einlösen" }).click();
  await expect(a.getByText("Du hast einen Gutschein für euch beide eingelöst.")).toBeVisible();
  await b.goto("/plus");
  await expect(b.getByText("Alex hat einen Gutschein für euch beide eingelöst.")).toBeVisible();
  await buyer.reload();
  await expect(buyer.getByText("Dieser Gutschein wurde schon eingelöst. Danke fürs Schenken!")).toBeVisible();
  await expect(shown).toHaveCount(0);
  await ctx.close();
});

test("inside the Android app the gift page only explains redeeming (F-94)", async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: `http://127.0.0.1:${port + 1}`, locale: "de-DE" });
  const page = await ctx.newPage();
  await page.addInitScript(() => sessionStorage.setItem("mt.androidApp", "1"));
  await page.goto("/schenken");
  await expect(page.getByRole("heading", { name: "Gutscheine einlösen" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Weiter zur Zahlung" })).toHaveCount(0);
  await ctx.close();
});
