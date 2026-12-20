// M29: couple time planner (F-22). Own free times only; of the other person only the shared
// times; nothing but times leaves the device (no names, no reasons).
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });

const mark = async (p: Page, day: string, part: string) => {
  await p.getByRole("group", { name: day }).first().getByLabel(part).check();
};

test("couple time: shared times only, nothing but times is sent", async ({ browser }, info) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/more");
  await a.getByRole("link", { name: "Paarzeit planen" }).click();
  await expect(a.getByText("Trag zuerst deine freien Zeiten ein.")).toBeVisible();
  await mark(a, "Samstag", "abends");
  await mark(a, "Sonntag", "morgens");
  const sent = a.waitForRequest((r) => r.url().endsWith("/api/coupletime") && r.method() === "PUT");
  await a.getByRole("button", { name: "Speichern" }).click();
  const body = JSON.parse((await sent).postData() ?? "{}") as { pattern: Record<string, unknown> };
  expect(Object.keys(body.pattern)).toEqual(["a"]);
  await expect(a.getByText("Sobald Sam freie Zeiten einträgt", { exact: false })).toBeVisible();

  await b.goto("/paarzeit");
  await mark(b, "Samstag", "abends");
  await mark(b, "Samstag", "morgens");
  await b.getByRole("button", { name: "Speichern" }).click();
  const together = b.getByRole("list", { name: "Eure gemeinsamen Zeiten" });
  await expect(together.getByRole("listitem")).toHaveCount(2);
  await expect(together.getByRole("listitem").first()).toContainText("Samstag");
  await expect(together).not.toContainText("morgens");
  await expect(together).not.toContainText("Sonntag");
  if (info.project.name === "phone" || info.project.name === "desktop") {
    const r = await new AxeBuilder({ page: b }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  }
  expect(await b.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Alex sees the same shared times live; alternating weeks need a Monday.
  await expect(a.getByRole("list", { name: "Eure gemeinsamen Zeiten" }).getByRole("listitem")).toHaveCount(2);
  await a.getByLabel("Im Wechsel: Woche A und Woche B sind verschieden").check();
  await expect(a.getByRole("heading", { name: "Woche B" })).toBeVisible();
  await a.getByRole("button", { name: "Speichern" }).click();
  await expect(a.getByRole("status")).toHaveText("Gespeichert.");
});
