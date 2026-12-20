import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, onboard } from "./helpers";

test.use({ locale: "de-DE" });

const axe = (page: import("@playwright/test").Page) =>
  new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();

test("age confirmation is required (N-07)", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Hauptnavigation" })).toHaveCount(0);
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(page.getByRole("alert")).toContainText("ab 18 Jahren");
  await page.getByLabel("Ich bestätige, dass ich 18 Jahre oder älter bin.").check();
  await page.getByRole("button", { name: "Weiter" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Wie möchtest du beginnen?");
});

test("couple start offers create, join and new device (F-02)", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Ich bestätige, dass ich 18 Jahre oder älter bin.").check();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: /Zu zweit beginnen/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Zu zweit beginnen");
  for (const name of [/Paar anlegen/, /Einladung annehmen/, /Auf neuem Gerät anmelden/]) {
    await expect(page.getByRole("button", { name })).toBeVisible();
  }
  await page.getByRole("button", { name: "Zurück" }).click();
  await page.getByRole("button", { name: /Allein ausprobieren/ }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Heute");
});

test("onboarding survives a reload", async ({ page }) => {
  await onboard(page);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Heute");
});

test("full solo ritual: answer, partner answers, reveal, react, look back (F-10, F-11)", async ({ page }) => {
  await onboard(page, "/question");
  const question = await page.locator(".question-hero").textContent();
  expect(question?.length).toBeGreaterThan(5);

  // Empty submit shows an error
  await page.getByRole("button", { name: "Antwort speichern" }).click();
  await expect(page.getByRole("alert")).toBeVisible();

  await answerToday(page);
  await expect(page.getByText("Deine Antwort bleibt verborgen")).toBeVisible();
  // Partner answer is not visible before the reveal
  await expect(page.getByText("Antwort von Testperson")).toHaveCount(0);
  await expect(page.getByRole("status", { name: "Testperson antwortet …" })).toBeVisible();

  await expect(page.getByRole("heading", { name: "Beide haben geantwortet" })).toBeVisible({ timeout: 5000 });
  await expect(page.getByText("Antwort von Testperson")).toHaveCount(0);
  await page.getByRole("button", { name: "Gemeinsam aufdecken" }).click();

  await expect(page.getByText("Antwort von Testperson")).toBeVisible();
  await expect(page.getByText("Zum Weiterreden")).toBeVisible();
  await expect(page.getByText(/Reaktion von Testperson: /)).toBeVisible();

  const heart = page.getByRole("button", { name: "Herz" });
  await heart.click();
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  // Answer can no longer be changed
  await expect(page.getByRole("button", { name: "Antwort ändern" })).toHaveCount(0);

  await page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Rückblick" }).click();
  await expect(page.getByRole("heading", { name: question! })).toBeVisible();
  await expect(page.getByText("❤️").first()).toBeVisible();

  // Persisted on the device
  await page.reload();
  await expect(page.getByRole("heading", { name: question! })).toBeVisible();
});

test("answer can be changed before the reveal", async ({ page }) => {
  await onboard(page, "/question");
  await answerToday(page);
  await page.getByRole("button", { name: "Antwort ändern" }).click();
  await expect(page.getByRole("button", { name: "Antwort speichern" })).toBeVisible();
  await page.getByRole("button", { name: "Abbrechen" }).click();
  await expect(page.getByText("Deine Antwort bleibt verborgen")).toBeVisible();
});

test("text answers are rendered as text, not HTML", async ({ page }) => {
  // Find a day whose question is a text question by trying the clock.
  for (let d = 1; d <= 28; d++) {
    await page.clock.setFixedTime(new Date(`2027-02-${String(d).padStart(2, "0")}T10:00:00`));
    await onboard(page, "/question");
    await page.getByRole("button", { name: "Antwort speichern" }).waitFor();
    if (await page.locator("textarea").count()) break;
    await page.context().clearCookies();
    await page.evaluate(() => indexedDB.deleteDatabase("miteinander-solo"));
  }
  await page.locator("textarea").fill('<img src=x onerror="window.__xss=1">');
  await page.getByRole("button", { name: "Antwort speichern" }).click();
  await expect(page.getByText('<img src=x onerror="window.__xss=1">')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
});

test("a new day brings a new question and reveals yesterday's answer (F-10)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-07T20:00:00") });
  await onboard(page, "/question");
  const first = await page.locator(".question-hero").textContent();
  await answerToday(page);
  await expect(page.getByText("Deine Antwort bleibt verborgen")).toBeVisible();
  // Day ends before the reveal
  await page.clock.setSystemTime(new Date("2026-12-08T08:00:00"));
  await page.reload();
  const second = await page.locator(".question-hero").textContent();
  expect(second).not.toBe(first);
  await page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Rückblick" }).click();
  await expect(page.getByRole("heading", { name: first! })).toBeVisible();
  await expect(page.getByText("Der Tag ist vorbei")).toBeVisible();
});

test("test partner name is set by the person and used everywhere (F-03)", async ({ page }) => {
  await onboard(page, "/more");
  await page.getByLabel("Name der Testperson").fill("Robin");
  await page.getByLabel("Pronomen (optional)").fill("they/them");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByText("Gespeichert", { exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Heute" }).click();
  await expect(page.getByText("Du übst gerade mit Robin.")).toBeVisible();
});

test("delete solo data asks first and returns to the start", async ({ page }) => {
  await onboard(page, "/question");
  await answerToday(page);
  await page.goto("/more");
  await page.getByRole("button", { name: "Solo-Daten löschen" }).click();
  const dialog = page.getByRole("dialog", { name: "Wirklich löschen?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Solo-Daten löschen" }).click();
  await dialog.getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(page.getByLabel("Ich bestätige, dass ich 18 Jahre oder älter bin.")).toBeVisible();
});

test("solo mode sends nothing to the server", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (r.method() !== "GET" || (u.pathname.startsWith("/api/") && u.pathname !== "/api/health" && u.pathname !== "/api/content/overlay")) requests.push(`${r.method()} ${u.pathname}`);
  });
  await onboard(page, "/question");
  await answerToday(page);
  await page.getByRole("button", { name: "Gemeinsam aufdecken" }).click({ timeout: 5000 });
  await page.getByRole("button", { name: "Herz" }).click();
  expect(requests).toEqual([]);
});

for (const scheme of ["light", "dark"] as const) {
  test(`accessibility of onboarding and ritual states (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const violations: string[] = [];
    const check = async (label: string) => {
      const r = await axe(page);
      violations.push(...r.violations.map((v) => `${label}: ${v.id} ${v.nodes.map((n) => n.target).join(" ")}`));
    };
    await page.goto("/");
    await check("age");
    await page.getByRole("button", { name: "Weiter" }).click();
    await check("age-error");
    await page.getByLabel("Ich bestätige, dass ich 18 Jahre oder älter bin.").check();
    await page.getByRole("button", { name: "Weiter" }).click();
    await check("mode");
    await page.getByRole("button", { name: /Allein ausprobieren/ }).click();
    await expect(page.getByRole("navigation", { name: "Hauptnavigation" })).toBeVisible();
    await page.goto("/question");
    await check("open");
    await answerToday(page);
    await check("waiting");
    await page.getByRole("button", { name: "Gemeinsam aufdecken" }).waitFor({ timeout: 5000 });
    await check("both-answered");
    await page.getByRole("button", { name: "Gemeinsam aufdecken" }).click();
    await check("revealed");
    await page.goto("/review");
    await check("review");
    await page.goto("/more");
    await page.getByRole("button", { name: "Solo-Daten löschen" }).click();
    await check("reset-dialog");
    expect(violations).toEqual([]);
  });
}
