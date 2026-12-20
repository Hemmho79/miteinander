// M26: household and mental load (F-103). The other view only once both are done (A-02), in my
// words; own tasks before anyone sent; prompts for the biggest differences; no points.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

/** Chooses the same "who" for every task, and "belastet mich" for the first. */
async function estimate(p: Page, who: string, heavyFirst: boolean) {
  const selects = p.getByLabel("Wer übernimmt das?");
  const n = await selects.count();
  for (let i = 0; i < n; i++) await selects.nth(i).selectOption({ label: who });
  if (heavyFirst) await p.getByLabel("Wie fühlt es sich für dich an?").first().selectOption({ label: "belastet mich" });
  await p.getByRole("button", { name: "Einschätzung abschicken" }).click();
}

test("household: own task, hidden estimate, reveal in my words with talking points (F-103)", async ({ browser }, info) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/haushalt");
  await expect(a.getByText("Keine Punkte", { exact: false })).toBeVisible();
  await a.getByRole("button", { name: "Runde beginnen" }).click();
  await a.getByLabel("Aufgabe", { exact: true }).fill("Katzenklo");
  await a.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(a.getByRole("group", { name: "Katzenklo" })).toBeVisible();
  // Missing choices are named before sending.
  await a.getByRole("button", { name: "Einschätzung abschicken" }).click();
  await expect(a.getByRole("alert")).toContainText("17 Aufgaben");
  if (info.project.name === "phone" || info.project.name === "desktop") await axe(a);
  await estimate(a, "Ich", true);
  await expect(a.getByRole("status").first()).toContainText("Sobald Sam auch fertig ist");

  await b.goto("/");
  await expect(b.getByRole("heading", { name: "Haushalt und Denkarbeit" })).toBeVisible();
  // A-02: nothing of Alex's estimate in what the server gives Sam.
  const res = b.waitForResponse((r) => new URL(r.url()).pathname === "/api/house");
  await b.goto("/haushalt");
  expect(await (await res).text()).not.toContain("heavy");
  await expect(b.getByText("Alex ist schon fertig", { exact: false })).toBeVisible();
  // Sam's own-task editor is gone: the list is fixed once someone sent.
  await expect(b.getByRole("heading", { name: "Eigene Aufgaben" })).toHaveCount(0);
  await estimate(b, "Eher Alex", false);
  // In Sam's words: Alex said "Ich" for everything, so "Alex".
  await expect(b.getByText("Sicht von Alex: Alex", { exact: false }).first()).toBeVisible();
  await expect(b.getByText("Deine Sicht: eher Alex").first()).toBeVisible();
  await expect(b.getByText("„Putzen“ fühlt sich schwer an", { exact: false })).toBeVisible();
  // Alex sees it live, in Alex's words.
  await expect(a.getByText("Sicht von Sam: eher Alex", { exact: false }).first()).toBeVisible();
  if (info.project.name === "phone" || info.project.name === "desktop") await axe(b);
  expect(await b.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
