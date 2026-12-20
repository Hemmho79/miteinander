// M18f (A-12, F-61): the review tool at /pruefen. Signed in with a link from the real server
// command on the test database; approve, change, discard, undo, export. Not for couples.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test.use({ locale: "de-DE" });

const axe = async (page: Page) => {
  await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== "running"));
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

/** A sign-in link from `npm run review -- link` against the test server's data folder. */
export function reviewLink(): string {
  const out = execFileSync("node", ["dist/server/review-cli.js", "link"], {
    env: { ...process.env, DATA_DIR: ".e2e-data", PUBLIC_URL: "http://127.0.0.1:3198" },
    encoding: "utf8",
  });
  const code = /#code=([A-Za-z0-9_-]+)/.exec(out)?.[1];
  expect(code).toBeTruthy();
  return `/pruefen#code=${code}`;
}

const card = (page: Page, title: string | RegExp) => page.locator(".card", { has: page.getByRole("heading", { name: title }) });

test("without a link the page only explains how to sign in; a used link does not work twice", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "two sizes are enough");
  await page.goto("/pruefen");
  await expect(card(page, "Anmeldung")).toBeVisible();
  await expect(page.getByText("npm run review -- link")).toBeVisible();
  await expect(page.getByRole("navigation", { name: /Haupt/ })).toHaveCount(0);
  await axe(page);
  const link = reviewLink();
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Fragen, Quiz und Ideen prüfen" })).toBeVisible();
  // The code left the address.
  expect(page.url()).toMatch(/\/pruefen$/);
  const other = await page.context().browser()!.newContext();
  const p2 = await other.newPage();
  await p2.goto(`http://127.0.0.1:3198${link}`);
  await expect(p2.getByText("Der Link ist abgelaufen oder wurde schon benutzt.")).toBeVisible();
  await other.close();
});

test("approve, change, discard and undo; a change shows in the app at once; the optional backup file", async ({ page, browser }, info) => {
  test.skip(info.project.name !== "desktop", "decisions are shared by the test server; one size decides");
  test.setTimeout(60_000);
  await page.goto(reviewLink());
  // Trips: few other tests look at them; everything is undone at the end.
  await page.getByRole("radio", { name: "Ideen" }).click();
  await page.getByLabel("Bereich").selectOption({ label: "Urlaub" });
  const item = page.locator(".card", { has: page.getByRole("button", { name: "Freigeben" }) });
  await expect(item.getByRole("heading", { name: /^1 von \d+$/ })).toBeVisible();
  const firstId = (await item.locator(".review-id").textContent())!;
  await item.getByRole("button", { name: "Freigeben" }).click();
  await expect(item.getByRole("heading", { name: /^2 von \d+$/ })).toBeVisible();
  const secondId = (await item.locator(".review-id").textContent())!;

  // Change: the texts become fields; saving approves with the change.
  await item.getByRole("button", { name: "Ändern" }).click();
  await item.getByLabel("Titel").first().fill("Neuer Titel aus der Prüfung");
  await item.getByLabel("Notiz (optional, nur für dich)").fill("Titel kürzer");
  await axe(page);
  await item.getByRole("button", { name: "Geändert freigeben" }).click();
  await expect(item.getByRole("heading", { name: /^3 von \d+$/ })).toBeVisible();

  // The change applies at once: a fresh device shows the new title, without a release.
  const other = await browser.newContext({ locale: "de-DE" });
  const p2 = await other.newPage();
  await p2.goto(`http://127.0.0.1:3198/idee/${secondId}`);
  await expect(p2.getByRole("heading", { name: "Neuer Titel aus der Prüfung" })).toBeVisible();
  await other.close();

  // Discard a quiz question.
  await page.getByRole("radio", { name: "Quiz" }).click();
  await page.getByLabel("Bereich").selectOption({ label: "Wer von euch eher" });
  await expect(item.getByRole("heading", { name: /^1 von \d+$/ })).toBeVisible();
  const quizId = (await item.locator(".review-id").textContent())!;
  await item.getByRole("button", { name: "Verwerfen" }).click();
  await expect(item.getByRole("heading", { name: /^2 von \d+$/ })).toBeVisible();

  // The backup file holds what the code's catalogue does not have yet.
  const download = page.waitForEvent("download");
  await card(page, "Sicherung (freiwillig)").getByRole("link", { name: "Datei herunterladen" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^review-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(await (await import("node:fs/promises")).readFile((await file.path())!, "utf8")) as {
    ideas: { id: string; decision: string; edit?: { de?: { title?: string } }; note?: string }[];
    quiz: { id: string; decision: string }[];
  };
  expect(data.ideas.find((d) => d.id === firstId)).toMatchObject({ decision: "approved" });
  expect(data.ideas.find((d) => d.id === secondId)).toMatchObject({ decision: "edited", edit: { de: { title: "Neuer Titel aus der Prüfung" } }, note: "Titel kürzer" });
  expect(data.quiz.find((d) => d.id === quizId)).toMatchObject({ decision: "retired" });

  // Undo everything, so the other tests see the shipped catalogue.
  await item.getByRole("button", { name: "Zurück" }).click();
  await item.getByRole("button", { name: "Rückgängig" }).click();
  await expect(item.getByText("Von dir verworfen")).toHaveCount(0);
  // The ideas through the same route the page uses (the page's undo was just tested).
  for (const id of [firstId, secondId]) expect((await page.request.delete("/api/review/decision", { data: { catalogue: "ideas", id } })).ok()).toBe(true);
  await page.reload();
  await expect(card(page, "Sicherung (freiwillig)").getByText("Es gibt nichts zu sichern.")).toBeVisible();

  await page.getByRole("button", { name: "Abmelden" }).click();
  await expect(card(page, "Anmeldung")).toBeVisible();
});
