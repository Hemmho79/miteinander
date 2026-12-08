// M7/M15: vacation planning (F-88.8, F-91, A-25). Solo with the test partner, a couple on two
// devices live (submit, hearts, kinds, withdraw), and the lock after the trial (server with MT_TRIAL_DAYS=0, see playwright.config.ts).
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { newDevice, onboard, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};
const day = (p: Page, d: string) => p.locator(`[data-day="${d}"]`);

async function startPlan(p: Page, from = "2027-01", to = "2027-12") {
  await p.goto("/plan");
  await p.getByLabel("Von (Monat)").fill(from);
  await p.getByLabel("Bis (Monat)").fill(to);
  await p.getByRole("button", { name: "Planung starten" }).click();
  await expect(p.getByRole("heading", { name: "Deine Wunschtage" })).toBeVisible();
}

async function saveSettings(p: Page, region: string, total: string) {
  await p.getByLabel("Region").selectOption(region);
  await p.getByLabel("Urlaubstage gesamt").fill(total);
  await p.getByRole("button", { name: "Speichern" }).click();
  await expect(p.getByRole("button", { name: "Ändern" })).toBeVisible();
}

test("solo: plan with holidays, bridge days and quota, submit, hearts with the test partner, kind of a day; no export without Plus (F-03, F-88.8, F-91, M11)", async ({ page }) => {
  await onboard(page, "/plan");
  await expect(page.getByText(/14 Tage lang testen/)).toBeVisible();
  await axe(page);
  await startPlan(page);
  await saveSettings(page, "DE-BY", "30");

  // Holidays and school holidays are part of the accessible name, not only colour.
  await expect(day(page, "2027-01-06")).toHaveAttribute("aria-label", /Feiertag: Heilige Drei Könige/);
  await expect(day(page, "2027-08-02")).toHaveAttribute("aria-label", /Schulferien/);
  // Corpus Christi 27 May 2027 (Thursday): the Friday is a bridge day.
  await page.getByRole("button", { name: /Fr\.?, 28\. Mai als Wunsch vormerken/ }).click();
  await expect(day(page, "2027-05-28")).toHaveAttribute("aria-pressed", "true");

  for (const d of ["2027-08-02", "2027-08-03", "2027-08-04"]) await day(page, d).click();
  await expect(day(page, "2027-08-03")).toHaveAttribute("aria-pressed", "true");
  // 4 days of leave; the quota is private.
  await expect(page.locator(".quota")).toContainText("26");
  await expect(page.getByText(/Dein Urlaubskontingent ist privat/)).toHaveCount(0); // only shown in the form
  await axe(page);

  // Keyboard: one tab stop, arrows move by day and week.
  await day(page, "2027-08-03").focus();
  await page.keyboard.press("ArrowRight");
  await expect(day(page, "2027-08-04")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(day(page, "2027-08-11")).toBeFocused();

  // Submit: the test partner submits too; shared days are hearts at once (F-91).
  await page.getByRole("button", { name: "Übermitteln" }).click();
  await expect(page.getByRole("heading", { name: "Übermittelt" })).toBeVisible();
  await expect(page.getByText("Testperson hat übermittelt")).toBeVisible();
  const heart = page.locator("[data-day].is-planned").first();
  await expect(heart).toBeVisible();
  await expect(heart).toHaveAttribute("aria-label", /gemeinsam geplant/);
  await axe(page);

  // A heart opens its card: what the day becomes. The test partner agrees at once.
  await heart.click();
  await expect(page.getByText("Noch offen: Was macht ihr aus diesem Tag?")).toBeVisible();
  await page.getByRole("button", { name: "Date Night" }).click();
  await expect(page.getByText("Ihr habt euch geeinigt: Date Night.")).toBeVisible();
  await expect(heart).toHaveAttribute("aria-label", /Date Night/);
  await expect(page.locator(".range-list")).toContainText("Date Night");
  await axe(page);
  await page.getByRole("button", { name: "Schließen" }).click();
  // Own days still change after submitting (live).
  await day(page, "2027-08-09").click();
  await expect(day(page, "2027-08-09")).toHaveAttribute("aria-pressed", "true");

  // Export, printing and sharing need paid Plus as a couple (M11); the solo mode has none.
  await expect(page.getByText(/Im Solo-Modus planst du ohne Export/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Kalenderdatei (ICS)" })).toHaveCount(0);

  // Back to the list: the plan is there with its state.
  await page.getByRole("button", { name: "Alle Pläne" }).click();
  await expect(page.getByText("Gemeinsam geplant", { exact: true })).toBeVisible();
});

test("couple: private until submitted, then live; hearts, kind by agreement, withdraw (F-91, F-82, E-02, A-25)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await startPlan(a, "2027-07", "2027-08");
  await saveSettings(a, "DE-BY", "30");
  for (const d of ["2027-08-02", "2027-08-03", "2027-08-04", "2027-08-05"]) await day(a, d).click();
  await expect(day(a, "2027-08-05")).toHaveAttribute("aria-pressed", "true");

  // B is invited live and sees nothing of Alex's days before Alex submits.
  await b.goto("/plan");
  await expect(b.getByText("Für dich planen", { exact: true })).toBeVisible();
  await b.getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(b.getByText("Alex plant noch")).toBeVisible();
  await expect(b.locator(".is-partner")).toHaveCount(0);
  const rawBefore = await b.evaluate(async () => (await fetch("/api/vacation", { headers: { Authorization: `Bearer ${localStorage.getItem("mt.session")}` } })).text());
  expect(rawBefore).not.toContain("2027-08-02");

  // Alex submits: B sees the days live.
  await a.getByRole("button", { name: "Übermitteln" }).click();
  await expect(b.getByText("Alex hat übermittelt")).toBeVisible();
  await expect(day(b, "2027-08-02")).toHaveAttribute("aria-label", /Wunsch von Alex/);
  await saveSettings(b, "DE-BE", "28");
  for (const d of ["2027-08-04", "2027-08-05", "2027-08-06"]) await day(b, d).click();
  await expect(day(b, "2027-08-06")).toHaveAttribute("aria-pressed", "true");
  // B has not submitted: Alex sees nothing of B.
  await expect(a.locator(".is-partner")).toHaveCount(0);
  await axe(b);
  await b.getByRole("button", { name: "Übermitteln" }).click();

  // Both submitted: hearts on both devices at once, no confirmation.
  for (const p of [a, b]) {
    await expect(day(p, "2027-08-04")).toHaveClass(/is-planned/);
    await expect(day(p, "2027-08-05")).toHaveClass(/is-planned/);
    await expect(day(p, "2027-08-02")).not.toHaveClass(/has-heart/);
  }
  await expect(day(a, "2027-08-06")).toHaveAttribute("aria-label", /Wunsch von Sam/);
  await expect(day(b, "2027-08-15")).toHaveAttribute("aria-label", /Mariä Himmelfahrt \(nur bei Alex\)/);
  // Live: Alex adds a day, B gets a new heart.
  await day(a, "2027-08-06").click();
  await expect(day(b, "2027-08-06")).toHaveClass(/is-planned/);

  // The kind applies only after the other agreed (F-82).
  await day(a, "2027-08-04").click();
  await a.getByRole("button", { name: "Ausflug" }).click();
  await expect(a.getByText("Du schlägst Ausflug vor. Das gilt, wenn Sam zustimmt.")).toBeVisible();
  await expect(day(b, "2027-08-04")).toHaveAttribute("aria-label", /Ausflug vorgeschlagen/);
  await day(b, "2027-08-04").click();
  await expect(b.getByText("Alex schlägt Ausflug vor.")).toBeVisible();
  await axe(b);
  await b.getByRole("button", { name: "Zustimmen" }).click();
  await expect(a.getByText("Ihr habt euch geeinigt: Ausflug.")).toBeVisible();
  await expect(b.locator(".range-list")).toContainText("Ausflug");
  await expect(a.getByText(/Sam braucht \d/)).toBeVisible();
  // The other person's quota never shows.
  await expect(a.locator(".quota")).toContainText("30");
  const raw = await a.evaluate(async () => (await fetch("/api/vacation", { headers: { Authorization: `Bearer ${localStorage.getItem("mt.session")}` } })).text());
  expect(raw).not.toContain('"total":28');
  await axe(a);

  // Withdrawing is one-sided: B no longer sees Alex's days, the hearts and the kind are gone.
  await a.getByRole("button", { name: "Übermittlung zurückziehen" }).click();
  await expect(b.getByText("Alex plant noch")).toBeVisible();
  await expect(b.locator(".is-partner")).toHaveCount(0);
  await expect(b.locator(".has-heart")).toHaveCount(0);
  await expect(b.locator(".range-list")).toHaveCount(0);

  // Either person deletes, for both, without the other's agreement.
  await b.getByRole("button", { name: "Plan löschen" }).click();
  await b.getByRole("button", { name: "Ja, löschen" }).click();
  await expect(a.getByRole("heading", { name: "Neue Planung" })).toBeVisible();
});

test.describe("trial over", () => {
  test.use({ baseURL: "http://127.0.0.1:3199" });

  test("after the trial the planning needs Plus; reading stays free (F-88.8)", async ({ browser }) => {
    const { a } = await pairedCouple(browser);
    await a.goto("/plan");
    await expect(a.getByRole("heading", { name: "Urlaubsplanung mit Plus" })).toBeVisible();
    await expect(a.getByRole("heading", { name: "Neue Planung" })).toHaveCount(0);
    await axe(a);
  });
});

test("solo: the planning test ends after 14 days, plans stay readable", async ({ browser }) => {
  const ctx = await newDevice(browser);
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date("2026-12-07T10:00:00") });
  await onboard(page, "/plan");
  await startPlan(page);
  await page.clock.setSystemTime(new Date("2026-12-23T10:00:00"));
  await page.goto("/plan");
  await expect(page.getByRole("heading", { name: "Urlaubsplanung mit Plus" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Öffnen", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Neue Planung" })).toHaveCount(0);
});
