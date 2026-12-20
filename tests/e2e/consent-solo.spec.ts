// Bug report 8 December 2026: in the solo mode, ticking the consent and saving the step said
// "consent missing" and hid the box. The save ran on the settings from before the consent.
import { expect, test } from "@playwright/test";
import { onboard } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

test("solo: ticking the consent and saving the step stores both in one go (N-01, F-81)", async ({ page }) => {
  await onboard(page, "/profile");
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "Anrede und Pronomen" }) });
  await card.getByRole("checkbox", { name: /Ich willige ein/ }).check();
  await card.getByRole("radio", { name: "they/them" }).check();
  await card.getByRole("button", { name: "Speichern" }).click();
  await expect(card.getByText("Gespeichert.")).toBeVisible();
  await expect(card.getByRole("alert")).toHaveCount(0);
  await expect(card.getByText(/Einwilligung erteilt/)).toBeVisible();
  // Stored on the device: still there after a reload.
  await page.reload();
  await expect(page.locator(".card", { has: page.getByRole("heading", { name: "Anrede und Pronomen" }) }).getByRole("radio", { name: "they/them" })).toBeChecked();
});
