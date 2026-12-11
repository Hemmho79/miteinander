// M16: preferences (F-92). Own consent first, every question optional, the other person sees
// only what both like (never a single answer, never a "no"), live; the mini question after the
// reveal; the region for ideas stays on the device.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, onboard, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};
const card = (p: Page) => p.locator("section.card").filter({ has: p.getByRole("heading", { name: "Vorlieben", exact: true }) });
const pick = (p: Page, item: string, answer: string) => p.getByRole("group", { name: item }).getByLabel(answer).check();
const raw = (p: Page) => p.evaluate(async () => (await fetch("/api/preferences", { headers: { Authorization: `Bearer ${localStorage.getItem("mt.session")}` } })).text());

test("couple: consent first, own answers, the other person sees only what both like, live (F-92, N-01)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/profile");
  const ca = card(a);
  await expect(ca.getByText(/Ein Nein bleibt geheim/)).toBeVisible();
  // Nothing without the consent.
  await expect(ca.getByRole("button", { name: "Vorlieben angeben" })).toBeDisabled();
  await expect(a.getByRole("group", { name: "Natur und Landschaft" })).toHaveCount(0);
  await ca.getByLabel(/Ich willige ein, dass meine Vorlieben/).check();
  await ca.getByRole("button", { name: "Vorlieben angeben" }).click();
  await pick(a, "Natur und Landschaft", "Mag ich");
  await pick(a, "Städte entdecken", "Lieber nicht");
  await pick(a, "Ideen, die nichts kosten", "Mag ich");
  await expect(a.getByText("3 von 41 Fragen beantwortet")).toBeVisible();
  await a.getByRole("button", { name: "Alle Fragen zeigen" }).click();
  await pick(a, "Märkte und Flohmärkte", "Mag ich");
  await expect(a.getByText("Sam hat noch keine Vorlieben angegeben.")).toBeVisible();
  await axe(a);

  // B sees nothing of A's answers.
  await b.goto("/profile");
  const before = await raw(b);
  for (const id of ["nature", "city", "free", "markets"]) expect(before).not.toContain(id);
  const cb = card(b);
  await cb.getByLabel(/Ich willige ein, dass meine Vorlieben/).check();
  await cb.getByRole("button", { name: "Vorlieben angeben" }).click();
  await pick(b, "Natur und Landschaft", "Mag ich");
  await pick(b, "Städte entdecken", "Mag ich");
  await pick(b, "Ideen, die nichts kosten", "Egal");

  // Only "both like": nature. Not the city (A: no), not free (B: don't mind), not markets.
  const together = (p: Page) => p.locator(".pref-chips");
  for (const p of [a, b]) await expect(together(p)).toHaveText(/Natur und Landschaft/);
  await expect(together(b)).not.toContainText("Städte");
  await expect(together(b)).not.toContainText("nichts kosten");
  const after = await raw(b);
  expect(after).not.toContain('"no"');
  expect(after).not.toContain("markets");
  await axe(b);

  // Live: A likes free things, B changes to like: it shows on A's device.
  await pick(b, "Ideen, die nichts kosten", "Mag ich");
  await expect(together(a)).toContainText("Ideen, die nichts kosten");

  // Withdrawing deletes: A's view shows B as not taking part.
  await cb.getByRole("button", { name: "Einwilligung widerrufen" }).click();
  await cb.getByRole("button", { name: "Ja, löschen" }).click();
  await expect(cb.getByRole("button", { name: "Vorlieben angeben" })).toBeVisible();
  await expect(a.getByText("Sam hat noch keine Vorlieben angegeben.")).toBeVisible();
});

test("solo: test partner, region only on the device, mini question after the reveal (F-03, F-92)", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await onboard(page, "/profile");
  const c = card(page);
  await c.getByLabel(/Ich willige ein, dass meine Vorlieben/).check();
  await c.getByRole("button", { name: "Vorlieben angeben" }).click();
  await pick(page, "Natur und Landschaft", "Mag ich");
  await expect(page.getByText(/Testperson hat noch keine/)).toHaveCount(0);
  await page.getByLabel("Region für Ideen (optional)").selectOption("DE-BY");
  // The device record is written asynchronously: wait until it is stored, then reload (a reload
  // during the write would cancel it).
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const req = indexedDB.open("miteinander-solo");
            req.onsuccess = () => {
              const get = req.result.transaction("settings").objectStore("settings").get("prefRegion");
              get.onsuccess = () => {
                req.result.close();
                resolve(get.result ?? null);
              };
            };
          }),
      ),
    )
    .toBe("DE-BY");
  await page.reload();
  await expect(page.getByLabel("Region für Ideen (optional)")).toHaveValue("DE-BY");
  await expect(page.getByRole("group", { name: "Natur und Landschaft" }).getByLabel("Mag ich")).toBeChecked();
  // The solo mode sends nothing; the region never leaves the device.
  expect(requests.filter((u) => u.includes("/api/") && !u.endsWith("/api/health") && !u.endsWith("/api/content/overlay"))).toEqual([]);

  // Mini question only after the reveal, at most one a day.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Kurze Frage für eure Ideen" })).toHaveCount(0);
  await page.goto("/question");
  await answerToday(page);
  await page.getByRole("button", { name: "Gemeinsam aufdecken" }).click({ timeout: 10_000 });
  await expect(page.getByText("Antwort von Testperson")).toBeVisible();
  await page.goto("/");
  const mini = page.getByRole("heading", { name: "Kurze Frage für eure Ideen" });
  await expect(mini).toBeVisible();
  await axe(page);
  await page.getByRole("group", { name: "Städte entdecken" }).getByLabel("Egal").click();
  await expect(page.getByText("Danke! Das fließt in eure Ideen ein.")).toBeVisible();
  await page.getByRole("button", { name: "Schließen" }).click();
  await page.reload();
  await expect(mini).toHaveCount(0);
});
