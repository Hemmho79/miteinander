// M20 (F-101): the plan as a calendar. Setup once (work week, quota, bridge days), then a month
// calendar: a tap on a day proposes a date night, an outing or a vacation; it applies once the
// other person agreed (F-82); own days off whole or half count against the private quota; the
// other person sees only "has the day off" on event days (A-25).
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { onboard, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};
const day = (p: Page, d: string) => p.locator(`[data-day="${d}"]`);
const sheet = (p: Page) => p.locator(".day-card");

test("solo: set up once, then plan in the calendar with the test partner (F-101, F-03)", async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install({ time: new Date("2026-12-09T10:00:00") });
  await onboard(page, "/plan");
  await page.getByRole("button", { name: "Einrichten" }).click();
  await expect(page.getByText("Schritt 1 von 2")).toBeVisible();
  await page.getByLabel("Region").selectOption("DE-BY");
  await page.getByLabel("Urlaubstage gesamt").fill("30");
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Schritt 2 von 2")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Brückentage" })).toBeVisible();
  await axe(page);
  await page.getByRole("button", { name: "Weiter zum Kalender" }).click();

  await expect(page.getByRole("heading", { name: "Euer Kalender" })).toBeVisible();
  await expect(page.getByText("Urlaub: 30 Tage, verplant 0, übrig 30")).toBeVisible();
  // A tap opens the day, it does not mark it.
  await day(page, "2026-12-15").click();
  await expect(sheet(page).getByRole("heading", { name: /15\. Dez/ })).toBeVisible();
  await expect(sheet(page)).toContainText("Für dich ein Arbeitstag");
  await sheet(page).getByRole("radio", { name: /Ausflug/ }).click();
  await sheet(page).getByLabel("Bis").fill("2026-12-16");
  await expect(sheet(page)).toContainText("Kostet dich 2 Urlaubstage, danach übrig: 28");
  await axe(page);
  await sheet(page).getByRole("button", { name: "Vorschlagen" }).click();
  // The test partner agrees at once.
  await expect(day(page, "2026-12-15")).toHaveAttribute("aria-label", /du hast frei.*gemeinsam geplant.*Ausflug/);
  await expect(day(page, "2026-12-16")).toHaveAttribute("aria-label", /Ausflug/);
  await expect(page.getByText("Urlaub: 30 Tage, verplant 2, übrig 28")).toBeVisible();

  // A date night with half a day off.
  await day(page, "2026-12-18").click();
  await sheet(page).getByRole("radio", { name: /Halber Tag/ }).click();
  await sheet(page).getByLabel("Uhrzeit (optional)").fill("19:30");
  await sheet(page).getByRole("button", { name: "Vorschlagen" }).click();
  await expect(day(page, "2026-12-18")).toHaveAttribute("aria-label", /halben Tag frei.*Date Night.*um 19:30 Uhr/);
  await expect(sheet(page)).toContainText("um 19:30 Uhr");
  // "Coming up" lists it and opens its day.
  const upcoming = page.locator(".card", { has: page.getByRole("heading", { name: "Als Nächstes" }) });
  await expect(upcoming.getByRole("button", { name: /Date Night.*18\. Dez.*um 19:30 Uhr/ })).toBeVisible();
  await page.getByRole("button", { name: "Schließen" }).click();
  await upcoming.getByRole("button", { name: /Date Night/ }).click();
  await expect(sheet(page).getByRole("heading", { name: /18\. Dez/ })).toBeVisible();
  // Feast days are chosen in the tool, not on the calendar page.
  await expect(page.getByRole("heading", { name: "Festtage weiterer Traditionen" })).toHaveCount(0);
  await expect(page.getByText("verplant 2,5")).toBeVisible();

  // A day off without leave (overtime): off in the calendar, nothing counted.
  await day(page, "2026-12-21").click();
  await sheet(page).getByRole("radio", { name: /Ausflug/ }).click();
  await sheet(page).getByLabel(/Ohne Urlaubstag frei/).check();
  await expect(sheet(page)).toContainText("Kostet dich keinen Urlaubstag.");
  await sheet(page).getByRole("button", { name: "Vorschlagen" }).click();
  await expect(day(page, "2026-12-21")).toHaveAttribute("aria-label", /du hast frei.*Ausflug/);
  await expect(page.getByText("verplant 2,5")).toBeVisible();

  // Calling off gives the days back.
  await day(page, "2026-12-16").click();
  await expect(sheet(page)).toContainText("Zeitraum:");
  await sheet(page).getByRole("button", { name: "Absagen" }).click();
  await expect(day(page, "2026-12-15")).not.toHaveAttribute("aria-label", /Ausflug|du hast frei/);
  await expect(page.getByText("verplant 0,5")).toBeVisible();

  // Next month, and the tool for bridge days and the quota (the sticky header may cover the top).
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole("button", { name: "Nächster Monat" }).click({ timeout: 10_000 });
  await expect(page.getByRole("heading", { name: "Januar 2027" })).toBeVisible();
  await page.getByRole("button", { name: "Brückentage & Kontingent" }).click();
  await expect(page.getByRole("heading", { name: "Deine Wunschtage" })).toBeVisible();
  await page.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Euer Kalender" })).toBeVisible();
  // The setup does not come back.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Euer Kalender" })).toBeVisible();
  await expect(page.getByText("Schritt 1 von 2")).toHaveCount(0);
});

/** A Tuesday in the next month, so it is inside the calendar and a work day. */
function nextTuesday(): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 1));
  while (d.getUTCDay() !== 2) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
}
const plus1 = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

test("couple: a proposal applies after the other person agreed; only 'has the day off' is shared (F-101, F-82, A-25)", async ({ browser }) => {
  test.setTimeout(90_000);
  const { a, b } = await pairedCouple(browser);
  const tue = nextTuesday();
  const wed = plus1(tue);
  const toCalendar = async (p: Page) => {
    await p.goto("/plan");
    const setup = p.getByRole("button", { name: "Einrichten" });
    const skip = p.getByRole("button", { name: "Überspringen" });
    await setup.or(skip).first().waitFor();
    if (await setup.isVisible()) await setup.click();
    await skip.click();
    await expect(p.getByRole("heading", { name: "Euer Kalender" })).toBeVisible();
    await p.getByRole("button", { name: "Nächster Monat" }).click();
  };
  await toCalendar(a);
  await toCalendar(b);

  // Sam watches what goes over the line.
  const seen: string[] = [];
  b.on("response", async (r) => {
    if (new URL(r.url()).pathname === "/api/vacation") seen.push(await r.text().catch(() => ""));
  });

  await day(a, tue).click();
  await sheet(a).getByRole("radio", { name: /Urlaub$/ }).click();
  await sheet(a).getByLabel("Bis").fill(wed);
  await sheet(a).getByRole("button", { name: "Vorschlagen" }).click();
  await expect(day(a, tue)).toHaveAttribute("aria-label", /du hast frei.*Urlaub vorgeschlagen/);

  // Live at Sam: the proposal and that Alex has the day off, not more.
  await expect(day(b, tue)).toHaveAttribute("aria-label", /Alex hat frei.*Urlaub vorgeschlagen/);
  await expect(day(b, tue)).not.toHaveAttribute("aria-label", /gemeinsam geplant/);
  expect(seen.join("")).not.toContain('"total"');
  await day(b, tue).click();
  await expect(sheet(b)).toContainText("Alex schlägt Urlaub vor.");
  await sheet(b).getByRole("radio", { name: "Halber Tag" }).click();
  await sheet(b).getByRole("button", { name: "Zustimmen" }).click();
  await expect(day(b, tue)).toHaveAttribute("aria-label", /halben Tag frei.*gemeinsam geplant.*Urlaub/);
  await expect(day(a, wed)).toHaveAttribute("aria-label", /Sam hat frei.*gemeinsam geplant.*Urlaub/);
  await axe(b);

  // Either person calls it off; live for the other.
  await day(b, wed).click();
  await sheet(b).getByRole("button", { name: "Absagen" }).click();
  await expect(day(a, tue)).not.toHaveAttribute("aria-label", /Urlaub/);
  await expect(day(a, tue)).toHaveAttribute("aria-label", /du hast frei/);
});
