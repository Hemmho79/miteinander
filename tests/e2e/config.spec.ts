import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, createCouple, joinCouple, newDevice, onboard, skipDialog } from "./helpers";

test.use({ locale: "de-DE" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};
const consent = (p: Page) => p.getByLabel(/Ich willige ein/);

async function pair(browser: import("@playwright/test").Browser, ritualSeen = true) {
  const a = await (await newDevice(browser, undefined, { ritualSeen })).newPage();
  const b = await (await newDevice(browser, undefined, { ritualSeen })).newPage();
  const { shared } = await createCouple(a, "Alex");
  await joinCouple(b, shared, "Sam", "Alex");
  return { a, b };
}

test("only the name is required; the dialog ends after step 1, skipping stores nothing and locks nothing (F-81, A-23)", async ({ browser }) => {
  const { a } = await pair(browser);
  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Euer Paarprofil");
  await expect(a.getByRole("navigation", { name: "Hauptnavigation" })).toHaveCount(0);
  await axe(a);
  await a.getByLabel("Dein Name").fill("");
  await a.getByRole("button", { name: "Weiter" }).click();
  await expect(a.getByRole("alert").first()).toContainText("Bitte gib einen Namen ein.");
  await a.getByLabel("Dein Name").fill("Alexa");
  await a.getByRole("button", { name: "Weiter" }).click();

  // Step 2: without consent nothing can be entered (N-01), skipping is always visible.
  await expect(a.getByRole("heading", { name: "Anrede und Pronomen" })).toBeVisible();
  await expect(a.getByRole("radio", { name: "they/them" })).toBeDisabled();
  await axe(a);
  await a.getByRole("button", { name: "Überspringen" }).click();
  await a.getByRole("button", { name: "Überspringen" }).click();
  await a.getByRole("button", { name: "Überspringen" }).click();
  await expect(a.getByRole("heading", { name: "Rituale und Vorlieben" })).toBeVisible();
  await a.getByRole("button", { name: "Überspringen" }).click();
  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Geschafft");
  await axe(a);
  await a.getByRole("button", { name: "Zur App" }).click();

  // Nothing locked, no reminder of skipped steps.
  await a.goto("/question");
  await answerToday(a);
  await expect(a.getByText("Sam hat noch nicht geantwortet.")).toBeVisible();
  await a.goto("/");
  await expect(a.locator("main")).not.toContainText(/Paarprofil|Pronomen|überspr/i);
  // The profile shows nothing stored for the skipped steps.
  await a.goto("/profile");
  await expect(a.getByLabel("Dein Name")).toHaveValue("Alexa");
  for (const radio of await a.getByRole("radio").all()) await expect(radio).not.toBeChecked();
  await axe(a);
});

test("own details only by oneself, visible live to the other; pet name shown and hideable (F-82, A-23)", async ({ browser }) => {
  const { a, b } = await pair(browser);
  await a.getByLabel("Spitzname (optional)").fill("Lexi");
  await a.getByLabel("Kosename für Sam (optional)").fill("Schatz");
  await a.getByRole("button", { name: "Weiter" }).click();
  // B sees A's choices live in step 1, without reloading.
  await expect(b.getByText("Alex möchte so genannt werden: Lexi.")).toBeVisible();
  await expect(b.getByText("Alex nennt dich: Schatz.")).toBeVisible();
  await b.getByLabel("Den Kosenamen „Schatz“ bei mir ausblenden").check();
  await b.getByRole("button", { name: "Weiter" }).click();
  await b.getByRole("button", { name: "Dialog beenden" }).click();
  await b.getByRole("button", { name: "Zur App" }).click();
  // B calls A by A's nickname.
  await expect(b.getByText("Du und Lexi bekommt")).toBeVisible();

  await a.getByRole("button", { name: "Dialog beenden" }).click();
  await a.getByRole("button", { name: "Zur App" }).click();
  // A calls B by the pet name A chose.
  await expect(a.getByText("Du und Schatz bekommt")).toBeVisible();

  // In the profile, B can change only B's own name; A's details are shown, not editable.
  await b.goto("/profile");
  await expect(b.getByLabel("Dein Name")).toHaveValue("Sam");
  await expect(b.locator("input").filter({ hasText: "Alex" })).toHaveCount(0);
  for (const input of await b.locator("input[type=text], input:not([type])").all()) await expect(input).not.toHaveValue(/Alex|Lexi/);
});

test("shared details apply only after both agreed, live on both devices (F-82, A-13)", async ({ browser }) => {
  const { a, b } = await pair(browser);
  for (const p of [a, b]) {
    await p.getByRole("button", { name: "Weiter" }).click();
    await p.getByRole("button", { name: "Überspringen" }).click();
    await expect(p.getByRole("heading", { name: "Beziehungsform" })).toBeVisible();
  }
  await consent(a).check();
  await a.getByRole("radio", { name: "Queeres Paar" }).check();
  await a.getByLabel("In eigenen Worten (optional)").last().fill("Wir zwei gegen den Rest");
  await a.getByRole("button", { name: "Weiter" }).click();
  // Not valid yet: B sees the proposal live.
  await expect(b.getByText("Alex schlägt vor: „Queeres Paar · Wir zwei gegen den Rest“.")).toBeVisible();
  // Agreeing needs B's own consent first.
  await expect(b.getByRole("button", { name: "Zustimmen" })).toBeDisabled();
  await consent(b).check();
  await b.getByRole("button", { name: "Zustimmen" }).click();
  await expect(b.getByText("Gilt für euch beide")).toBeVisible();
  await axe(b);

  // The profile opens once the dialog is finished (until then the app leads back to it).
  await a.getByRole("button", { name: "Dialog beenden" }).click();
  await a.getByRole("button", { name: /Zur App|Zum Abschlussritual/ }).first().click();
  await a.goto("/profile");
  await expect(a.getByText("Gilt für euch beide").first()).toBeVisible();
  // Withdrawing consent deletes the shared value for both.
  const card = a.locator(".card", { has: a.getByRole("heading", { name: "Beziehungsform" }) });
  await card.getByRole("button", { name: "Einwilligung widerrufen" }).click();
  await card.getByRole("button", { name: "Widerrufen und löschen" }).click();
  await expect(card.getByText("Gilt für euch beide")).toHaveCount(0);
  await b.getByRole("button", { name: "Dialog beenden" }).click();
  await b.getByRole("button", { name: /Zur App/ }).last().click();
  await b.goto("/profile");
  await expect(b.locator(".card", { has: b.getByRole("heading", { name: "Beziehungsform" }) }).getByText("Gilt für euch beide")).toHaveCount(0);
});

test("excluded topics: one person is enough, the other never sees it (F-81 step 5)", async ({ browser }) => {
  const { a, b } = await pair(browser);
  await skipDialog(a);
  await b.getByRole("button", { name: "Weiter" }).click();
  for (let i = 0; i < 3; i++) await b.getByRole("button", { name: "Überspringen" }).click();
  await consent(b).check();
  await b.getByRole("checkbox", { name: "Spaß" }).check();
  await b.getByRole("button", { name: "Abschließen" }).click();
  await expect(b.getByRole("heading", { level: 1 })).toHaveText("Geschafft");
  await a.goto("/profile");
  await expect(a.getByRole("checkbox", { name: "Spaß" })).not.toBeChecked();
  await expect(a.locator("main")).not.toContainText("Sam hat");
});

test("closing ritual plays when both finished, with both names; profile keeps the lock history (F-83, F-84)", async ({ browser }) => {
  const { a, b } = await pair(browser, false);
  await a.getByLabel("Spitzname (optional)").fill("Lexi");
  await a.getByRole("button", { name: "Weiter" }).click();
  await a.getByRole("button", { name: "Dialog beenden" }).click();
  await expect(a.getByRole("heading", { name: "Noch Sam" })).toBeVisible();
  await a.getByRole("button", { name: "Zur App" }).click();
  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Heute");

  await b.getByRole("button", { name: "Weiter" }).click();
  await b.getByRole("button", { name: "Dialog beenden" }).click();
  await expect(b.getByRole("heading", { name: "Ihr seid beide fertig" })).toBeVisible();
  // A is on "Heute": the ritual opens by itself.
  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Abschlussritual");
  await expect(a.getByRole("img", { name: /Lexi und Sam/ })).toBeVisible();
  await axe(a);
  // Choosing place and hands is shared as well.
  await a.getByRole("radio", { name: "Hafen" }).check();
  await a.getByRole("button", { name: "Vorschlagen" }).click();
  await b.getByRole("button", { name: "Zum Abschlussritual" }).click();
  await expect(b.getByText("Lexi schlägt vor: „Hafen · Neutrale Hände“.")).toBeVisible();
  await b.getByRole("button", { name: "Zustimmen" }).click();
  await expect(b.getByRole("img", { name: /Ort: Hafen/ })).toBeVisible();

  await a.getByRole("button", { name: "Zur App" }).click();
  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Heute");
  await a.goto("/profile");
  await expect(a.getByRole("button", { name: "Abschlussritual ansehen" })).toBeVisible();
  const history = a.locator(".lock-history li");
  await expect(history).toHaveCount(2);
  await expect(history.first()).toContainText("Aktuell");
  await expect(history.nth(1)).toContainText("Version 1");
  await axe(a);
});

test("solo: try the profile with the test partner, who agrees at once (F-03, F-81)", async ({ page }) => {
  await onboard(page, "/more");
  await page.getByRole("link", { name: "Ausprobieren" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Euer Paarprofil");
  await page.getByLabel("Dein Name").fill("Robin");
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: "Überspringen" }).click();
  await consent(page).check();
  await page.getByRole("radio", { name: "Offene Beziehung" }).check();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: "Dialog beenden" }).click();
  await expect(page.getByRole("heading", { name: "Ihr seid beide fertig" })).toBeVisible();
  await page.getByRole("button", { name: "Zum Abschlussritual" }).click();
  await expect(page.getByRole("img", { name: /Robin und Testperson/ })).toBeVisible();
  await page.goto("/profile");
  // The relationship form agreed in the dialog is stored (before the fix of 8 Dec 2026 it was lost).
  await expect(page.getByText("Gilt für euch beide", { exact: true })).toBeVisible();
  await expect(page.getByText("Offene Beziehung").first()).toBeVisible();
});
