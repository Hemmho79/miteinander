// M17a: ideas on an agreed heart day (F-93). A couple sees the same ideas, a veto hides an idea
// for both without a sender and live; nothing tells whose "no". Solo: travel modes, region and
// home town only on the device, a place from the pack with a rough travel time; the app calls
// no outside service.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { onboard, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const PACK = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/places-DE-HB.json"), "utf8");
const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};
const day = (p: Page, d: string) => p.locator(`[data-day="${d}"]`);
const DAYS = ["2027-08-04", "2027-08-05"];

async function planAndSubmit(p: Page, first: boolean) {
  await p.goto("/plan");
  if (first) {
    await p.getByLabel("Von (Monat)").fill("2027-07");
    await p.getByLabel("Bis (Monat)").fill("2027-08");
    await p.getByRole("button", { name: "Planung starten" }).click();
  } else {
    await p.getByRole("button", { name: "Öffnen", exact: true }).click();
  }
  await expect(p.getByRole("heading", { name: "Deine Wunschtage" })).toBeVisible();
  for (const d of DAYS) await day(p, d).click();
  await expect(day(p, DAYS[1]!)).toHaveAttribute("aria-pressed", "true");
  await p.getByRole("button", { name: "Übermitteln" }).click();
}

test("couple: the same ideas for both on an agreed day, veto without a sender, live (F-93)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await planAndSubmit(a, true);
  await planAndSubmit(b, false);
  await expect(day(a, DAYS[0]!)).toHaveClass(/is-planned/);
  // Only an agreed kind brings ideas.
  await day(a, DAYS[0]!).click();
  await a.getByRole("button", { name: "Date Night" }).click();
  await expect(a.getByRole("heading", { name: "Ideen für diesen Tag" })).toHaveCount(0);
  await day(b, DAYS[0]!).click();
  await b.getByRole("button", { name: "Zustimmen" }).click();
  for (const p of [a, b]) await expect(p.getByRole("heading", { name: "Ideen für diesen Tag" })).toBeVisible();

  const titles = (p: Page) => p.locator(".idea-card .idea-title").allTextContents();
  await expect(a.locator(".idea-card").first()).toBeVisible();
  await expect(b.locator(".idea-card").first()).toBeVisible();
  const ta = await titles(a);
  expect(ta.length).toBeGreaterThan(0);
  expect(ta.length).toBeLessThanOrEqual(3);
  expect(await titles(b)).toEqual(ta);
  await expect(a.getByText(/Mit einer Region in den Vorlieben/)).toBeVisible();
  await axe(a);

  // The server response carries ids only: no answers, no "no", no sender.
  const raw = await b.evaluate(async () => {
    const h = { Authorization: `Bearer ${localStorage.getItem("mt.session")}` };
    const plans = (await (await fetch("/api/vacation", { headers: h })).json()) as { plans: { id: string }[] };
    return (await fetch(`/api/vacation/${plans.plans[0]!.id}/ideas?day=2027-08-04&round=0`, { headers: h })).text();
  });
  expect(raw).not.toContain('"no"');
  expect(raw).not.toMatch(/Alex|Sam|member/);

  // B hides the first idea: gone on both devices; the notice names no person.
  const first = ta[0]!;
  // By title: another card can name the same idea as its plan B.
  await b
    .locator(".idea-card")
    .filter({ has: b.locator(".idea-title").getByText(first, { exact: true }) })
    .getByRole("button", { name: "Nicht für uns" })
    .click();
  await expect(b.getByText(`„${first}“ ist für euch beide ausgeblendet.`)).toBeVisible();
  await expect(a.locator(".idea-title", { hasText: first })).toHaveCount(0);
  await axe(b);
  // Either can undo it.
  await b.getByRole("button", { name: "Rückgängig" }).click();
  await expect(a.locator(".idea-title", { hasText: first })).toBeVisible();

  // Other ideas, a limited number of times a day.
  for (let i = 0; i < 3; i++) await a.getByRole("button", { name: "Andere Ideen" }).click();
  await expect(a.getByText("Für heute sind das alle Vorschläge. Morgen gibt es neue.")).toBeVisible();
});

test("solo: travel, region and home town on the device, a place with a travel time, no outside calls (F-92, F-93)", async ({ page }) => {
  await page.route("**/places/DE-HB.json", (r) => r.fulfill({ status: 200, contentType: "application/json", body: PACK }));
  const outside: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith("http://127.0.0.1") && !r.url().startsWith("http://localhost") && !r.url().startsWith("data:")) outside.push(r.url());
  });
  await onboard(page, "/profile");
  const card = page.locator("section.card").filter({ has: page.getByRole("heading", { name: "Vorlieben", exact: true }) });
  await card.getByLabel(/Ich willige ein, dass meine Vorlieben/).check();
  await card.getByRole("button", { name: "Vorlieben angeben" }).click();
  await card.getByLabel("Bahn und Bus").check();
  await expect(card.getByText("Gemeinsam: Bahn und Bus")).toBeVisible();
  await card.getByLabel("Längste Anreise für einen Ausflug").selectOption("60");
  await card.getByLabel("Region für Ideen (optional)").selectOption("DE-HB");
  await card.getByLabel("Heimatort für Anreisezeiten (optional)").fill("Bremen");
  await expect(card.getByRole("button", { name: "Heimatort entfernen" })).toBeVisible();
  await axe(page);

  await page.goto("/plan");
  await page.getByLabel("Von (Monat)").fill("2027-07");
  await page.getByLabel("Bis (Monat)").fill("2027-08");
  await page.getByRole("button", { name: "Planung starten" }).click();
  for (const d of ["2027-08-02", "2027-08-03", "2027-08-04", "2027-08-05", "2027-08-06"]) await day(page, d).click();
  await page.getByRole("button", { name: "Übermitteln" }).click();
  const heart = page.locator("[data-day].is-planned").first();
  await heart.click();
  await page.getByRole("button", { name: "Ausflug" }).click();
  await expect(page.getByRole("heading", { name: "Ideen für diesen Tag" })).toBeVisible();
  await expect(page.locator(".idea-card").first()).toBeVisible();
  // At least one idea is concrete: a place from the pack with a rough time by train and bus.
  await expect(page.locator(".idea-place").first()).toContainText(/Minuten mit Bahn und Bus/);
  await expect(page.getByRole("link", { name: /^Mehr über / }).first()).toHaveAttribute("href", /^https:\/\/www\.wikidata\.org\/wiki\/Q10\d\d$/);
  await axe(page);

  // Step-free filter on the device only.
  await page.getByLabel(/Nur Ideen zeigen, die meist stufenlos möglich sind/).check();
  await page.reload();
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  await heart.click();
  await expect(page.getByLabel(/Nur Ideen zeigen, die meist stufenlos möglich sind/)).toBeChecked();

  // Sources page.
  await page.getByRole("link", { name: "Quellen und Lizenzen der Orte" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Quellen und Lizenzen" })).toBeVisible();
  await expect(page.getByText(/Wikidata, frei nutzbar unter CC0 1.0/)).toBeVisible();
  await axe(page);
  expect(outside).toEqual([]);
});

test("couple: hearts stay private until both keep an idea, the plan of a day needs both (F-97)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await planAndSubmit(a, true);
  await planAndSubmit(b, false);
  await day(a, DAYS[0]!).click();
  await a.getByRole("button", { name: "Date Night" }).click();
  await day(b, DAYS[0]!).click();
  await b.getByRole("button", { name: "Zustimmen" }).click();
  for (const p of [a, b]) await expect(p.locator(".idea-card").first()).toBeVisible();
  await expect(a.getByText("Noch keine Idee als Plan. Schlagt unten eine vor.")).toBeVisible();

  // A keeps an idea: B sees nothing of it, not even in the server response.
  const title = (await a.locator(".idea-card .idea-title").first().textContent())!;
  const card = (p: Page) => p.locator(".idea-card").filter({ has: p.locator(".idea-title").getByText(title, { exact: true }) });
  await card(a).getByRole("button", { name: "Merken" }).click();
  await expect(card(a).getByRole("button", { name: "Gemerkt" })).toHaveAttribute("aria-pressed", "true");
  const ours = (p: Page) => p.locator(".our-ideas");
  await expect(ours(b).getByText(/Noch keine gemeinsame Idee/)).toBeVisible();
  const rawB = await b.evaluate(async () => (await fetch("/api/ideas", { headers: { Authorization: `Bearer ${localStorage.getItem("mt.session")}` } })).text());
  expect(JSON.parse(rawB)).toEqual({ liked: [], matched: [], own: [], vetoed: [] });

  // B keeps it too: a match on both devices, live.
  await card(b).getByRole("button", { name: "Merken" }).click();
  for (const p of [a, b]) await expect(ours(p).locator(".our-item", { hasText: title })).toBeVisible();
  await axe(a);

  // A proposes it for the day; it applies once B agrees.
  await ours(a).locator(".our-item", { hasText: title }).getByRole("button", { name: "Vorschlagen" }).click();
  await expect(a.getByText(`Du hast „${title}“ vorgeschlagen. Der Plan gilt, wenn Sam zustimmt.`)).toBeVisible();
  await expect(b.getByText(`Alex schlägt „${title}“ vor.`)).toBeVisible();
  await b.locator(".day-plan").getByRole("button", { name: "Zustimmen" }).click();
  for (const p of [a, b]) await expect(p.getByText(`Euer Plan: ${title}`)).toBeVisible();
  await expect(a.locator(".range-list")).toContainText(`Date Night: ${title}`);

  // An own idea: both see it with its author; only the author can edit it.
  await a.getByRole("button", { name: "Eigene Idee hinzufügen" }).click();
  await a.getByRole("button", { name: "Idee speichern" }).click();
  await expect(a.getByText("Bitte gib einen Titel ein.")).toBeVisible();
  await a.locator(".own-idea-form").getByLabel("Titel").fill("Picknick am Fluss");
  await a.getByLabel("Beschreibung (freiwillig)").fill("Mit Decke und Lieblingsessen");
  await a.getByRole("button", { name: "Idee speichern" }).click();
  const own = (p: Page) => ours(p).locator(".our-item", { hasText: "Picknick am Fluss" });
  await expect(own(a)).toContainText("Von dir geschrieben");
  await expect(own(b)).toContainText("Von Alex geschrieben");
  await expect(own(b).getByRole("button", { name: "Bearbeiten" })).toHaveCount(0);
  await axe(b);
});

test("solo: an own idea becomes the plan at once with the test partner (F-97)", async ({ page }) => {
  await onboard(page, "/plan");
  await page.getByLabel("Von (Monat)").fill("2027-07");
  await page.getByLabel("Bis (Monat)").fill("2027-08");
  await page.getByRole("button", { name: "Planung starten" }).click();
  for (const d of ["2027-08-02", "2027-08-03", "2027-08-04", "2027-08-05", "2027-08-06"]) await day(page, d).click();
  await page.getByRole("button", { name: "Übermitteln" }).click();
  await page.locator("[data-day].is-planned").first().click();
  await page.getByRole("button", { name: "Date Night" }).click();
  await page.getByRole("button", { name: "Eigene Idee hinzufügen" }).click();
  await page.locator(".own-idea-form").getByLabel("Titel").fill("Kochabend");
  await page.getByRole("button", { name: "Idee speichern" }).click();
  await page.locator(".our-item", { hasText: "Kochabend" }).getByRole("button", { name: "Vorschlagen" }).click();
  await expect(page.getByText("Euer Plan: Kochabend")).toBeVisible();
  await expect(page.locator(".range-list")).toContainText("Date Night: Kochabend");
  await axe(page);
});
