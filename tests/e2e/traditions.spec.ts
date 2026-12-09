// M19: feast days of further traditions (F-95). Computed on the device, the choice stays on the
// device: nothing is sent when it changes, and the wipe removes it.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { onboard } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const day = (p: Page, d: string) => p.locator(`[data-day="${d}"]`);

test("feast days show in the calendar, stay on the device and are named in words (F-95)", async ({ page }) => {
  await onboard(page, "/plan");
  await page.getByLabel("Von (Monat)").fill("2027-01");
  await page.getByLabel("Bis (Monat)").fill("2027-12");
  await page.getByRole("button", { name: "Planung starten" }).click();
  await expect(page.getByRole("heading", { name: "Deine Wunschtage" })).toBeVisible();

  const card = page.getByRole("heading", { name: "Festtage weiterer Traditionen" });
  await card.scrollIntoViewIfNeeded();
  await expect(page.getByText(/geht nicht an den Server/)).toBeVisible();
  await expect(day(page, "2027-10-29")).not.toHaveAttribute("aria-label", /Festtag/);

  const sent: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) sent.push(r.url());
  });
  await page.getByRole("checkbox", { name: "Diwali" }).check();
  await page.getByRole("checkbox", { name: "Pessach" }).check();
  await page.getByRole("checkbox", { name: "Opferfest (Eid al-Adha)" }).check();
  await expect(day(page, "2027-10-29")).toHaveAttribute("aria-label", /Festtag: Diwali/);
  await expect(day(page, "2027-04-22")).toHaveAttribute("aria-label", /Festtag: Pessach/);
  await expect(day(page, "2027-05-16")).toHaveAttribute("aria-label", /Festtag: Opferfest/);
  // A feast day is no public holiday: the day stays a workday and no holiday is named.
  await expect(day(page, "2027-10-29")).not.toHaveAttribute("aria-label", /Feiertag|arbeitsfrei/);
  await expect(page.locator(".cal-legend").getByText("Festtag weiterer Traditionen")).toBeVisible();
  expect(sent).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("mt.traditions"))).toBe(JSON.stringify(["eidAdha", "pesach", "diwali"]));

  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => v.id)).toEqual([]);

  // Kept on this device across a reload; unticking the last one removes the key.
  await page.reload();
  await page.getByRole("button", { name: "Öffnen", exact: true }).click();
  await expect(day(page, "2027-10-29")).toHaveAttribute("aria-label", /Festtag: Diwali/);
  sent.length = 0; // the reload itself loads the app
  for (const n of ["Diwali", "Pessach", "Opferfest (Eid al-Adha)"]) await page.getByRole("checkbox", { name: n }).uncheck();
  await expect(day(page, "2027-10-29")).not.toHaveAttribute("aria-label", /Festtag/);
  expect(await page.evaluate(() => localStorage.getItem("mt.traditions"))).toBeNull();
  expect(sent).toEqual([]);
});
