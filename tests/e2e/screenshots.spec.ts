import { expect, test } from "@playwright/test";

// Screenshots of every tab and the menu in light and dark mode for the design review (A-24).
// Saved under test-results/screens/<project>/.
const PATHS = ["/", "/review", "/question", "/plan", "/more"];

test.use({ locale: "de-DE" });

for (const scheme of ["light", "dark"] as const) {
  test(`screens ${scheme}`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const dir = `test-results/screens/${info.project.name}`;
    for (const p of PATHS) {
      await page.goto(p);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const name = p === "/" ? "today" : p.slice(1);
      await page.screenshot({ path: `${dir}/${name}-${scheme}.png` });
    }
    await page.getByRole("button", { name: "Menü öffnen" }).click();
    await page.screenshot({ path: `${dir}/menu-${scheme}.png` });
  });
}
