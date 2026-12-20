// M10: optional evaluation (F-64), reporting a question (F-62), support contact and the privacy
// policy inside the app. Nothing here may reach another host (A-11).
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, onboard, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

test("evaluation: off by default, own choice only, can be withdrawn (F-64)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  const foreign: string[] = [];
  a.on("request", (r) => !r.url().startsWith("http://127.0.0.1") && foreign.push(r.url()));
  await a.goto("/more");
  const card = a.locator(".card", { has: a.getByRole("heading", { name: "Freiwillige Auswertung" }) });
  await expect(card.getByText("Aus", { exact: true })).toBeVisible();
  const box = card.getByLabel(/Ich stimme der Auswertung zu/);
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(card.getByText("Danke. Deine Zustimmung ist gespeichert.")).toBeVisible();
  await expect(box).toBeChecked();
  await axe(a);
  // The other person sees only their own choice.
  await b.goto("/more");
  await expect(b.getByLabel(/Ich stimme der Auswertung zu/)).not.toBeChecked();
  await expect(b.getByText(/zugestimmt hat, zeigt die App nicht/)).toBeVisible();
  // Listed in "Was wird geteilt?" as something only the person sees.
  await a.goto("/shared");
  await expect(a.getByText("Ob du der freiwilligen Auswertung zugestimmt hast")).toBeVisible();
  await a.goto("/more");
  await a.getByLabel(/Ich stimme der Auswertung zu/).click();
  await expect(a.getByText("Widerrufen. Ab jetzt wird euer Paar nicht mehr gezählt.")).toBeVisible();
  expect(foreign).toEqual([]);
});

test("report a question with a fixed reason; violence opens help and sends nothing (F-62)", async ({ browser }) => {
  const { a } = await pairedCouple(browser);
  const reports: string[] = [];
  a.on("request", (r) => r.url().includes("/api/report") && reports.push(r.postData() ?? ""));
  await a.goto("/question");
  await a.getByRole("button", { name: "Frage melden" }).click();
  await a.getByLabel("Ich erlebe Gewalt in der Beziehung").check();
  await expect(a.getByText(/nicht gesendet und nirgends gespeichert/)).toBeVisible();
  await expect(a.getByRole("link", { name: /116 016/ })).toBeVisible();
  await expect(a.getByRole("button", { name: "Meldung senden" })).toHaveCount(0);
  await axe(a);
  await a.getByLabel("Fehler in Text oder Übersetzung").check();
  await a.getByRole("button", { name: "Meldung senden" }).click();
  await expect(a.getByText("Danke. Wir sehen uns die Frage an.")).toBeVisible();
  expect(reports).toHaveLength(1);
  expect(Object.keys(JSON.parse(reports[0]!)).sort()).toEqual(["questionId", "reason"]);
  expect(JSON.parse(reports[0]!).reason).toBe("mistake");
});

test("solo: reporting sends nothing and names the support address", async ({ page }) => {
  const api: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/") && u.pathname !== "/api/health" && u.pathname !== "/api/content/overlay") api.push(u.pathname);
  });
  await onboard(page, "/question");
  await answerToday(page);
  await page.getByRole("button", { name: "Frage melden" }).click();
  await page.getByLabel("Verletzend oder ausgrenzend").check();
  await page.getByRole("button", { name: "Meldung senden" }).click();
  await expect(page.getByText("Im Solo-Modus sendet die App nichts. Schreib uns gern an hallo@example.org.")).toBeVisible();
  expect(api).toEqual([]);
});

test("support contact and privacy policy: from the first screen, help and more", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Datenschutzerklärung" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Datenschutzerklärung" })).toBeVisible();
  await expect(page.getByText(/nicht juristisch geprüft/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "3. Welche Daten wir verarbeiten und warum" })).toBeVisible();
  await expect(page.getByText(/Freiwillige Auswertung:/)).toBeVisible();
  await axe(page);
  await page.getByRole("link", { name: "Zurück zum Start" }).click();
  await onboard(page, "/help");
  await expect(page.getByRole("link", { name: "hallo@example.org" })).toHaveAttribute("href", "mailto:hallo@example.org");
  await page.goto("/more");
  await page.getByRole("link", { name: "Datenschutzerklärung" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Datenschutzerklärung" })).toBeVisible();
});
