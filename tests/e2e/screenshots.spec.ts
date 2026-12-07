import { expect, test } from "@playwright/test";
import { answerToday } from "./helpers";

// Screenshots for the design review (A-24), saved under test-results/screens/<project>/.
test.use({ locale: "de-DE" });

for (const scheme of ["light", "dark"] as const) {
  test(`screens ${scheme}`, async ({ page }, info) => {
    await page.clock.install({ time: new Date("2026-12-09T10:00:00") });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const dir = `test-results/screens/${info.project.name}`;
    const shot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/${name}-${scheme}.png` });
    };

    await page.goto("/");
    await shot("onboarding-age");
    await page.getByLabel("Ich bestätige, dass ich 18 Jahre oder älter bin.").check();
    await page.getByRole("button", { name: "Weiter" }).click();
    await shot("onboarding-mode");
    await page.getByRole("button", { name: /Allein ausprobieren/ }).click();
    await expect(page.getByRole("navigation", { name: "Hauptnavigation" })).toBeVisible();
    await shot("today");

    await page.goto("/question");
    await page.getByRole("button", { name: "Antwort speichern" }).waitFor();
    await shot("question-open");
    await answerToday(page);
    await shot("question-waiting");
    await page.clock.runFor(2000);
    await page.getByRole("button", { name: "Gemeinsam aufdecken" }).waitFor();
    await shot("question-both");
    await page.getByRole("button", { name: "Gemeinsam aufdecken" }).click();
    await page.getByRole("button", { name: "Herz" }).click();
    await shot("question-revealed");
    await page.screenshot({ path: `${dir}/question-revealed-full-${scheme}.png`, fullPage: true });

    for (const p of ["/review", "/plan", "/more"]) {
      await page.goto(p);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await shot(p.slice(1));
    }
    await page.screenshot({ path: `${dir}/more-full-${scheme}.png`, fullPage: true });
    await page.getByRole("button", { name: "Menü öffnen" }).click();
    await shot("menu");
  });
}
