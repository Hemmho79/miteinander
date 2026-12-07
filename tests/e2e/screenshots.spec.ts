import { expect, test, type Page } from "@playwright/test";
import { answerToday, confirmAge, createCouple, newDevice } from "./helpers";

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

for (const scheme of ["light", "dark"] as const) {
  test(`couple screens ${scheme}`, async ({ browser }, info) => {
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    const device = async () => {
      const ctx = await newDevice(browser, viewport);
      const page = await ctx.newPage();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      return page;
    };
    const shot = async (page: Page, name: string, fullPage = false) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/couple-${name}-${scheme}.png`, fullPage });
    };
    const a = await device();
    const b = await device();

    const { shared } = await createCouple(a, "Alex");
    await a.locator(".qr path").waitFor();
    await shot(a, "invite", true);

    await b.goto("/");
    await confirmAge(b);
    await b.getByRole("button", { name: /Zu zweit beginnen/ }).click();
    await b.getByRole("button", { name: /Paar anlegen/ }).waitFor();
    await shot(b, "choose");
    await b.goto(`/join#${shared.join("-")}`);
    await b.getByLabel("Dein Name").waitFor();
    await shot(b, "confirm");
    await b.getByLabel("Dein Name").fill("Sam");
    await b.getByRole("button", { name: "Koppeln" }).click();
    await b.locator(".word-list").waitFor();
    await shot(b, "personal", true);
    await b.getByLabel("Ich habe meine persönliche Passphrase notiert.").check();
    await b.getByRole("button", { name: "Weiter" }).click();
    await b.getByRole("heading", { name: "Ihr seid gekoppelt" }).waitFor();
    await shot(b, "today");

    await a.goto("/question");
    await a.getByRole("button", { name: "Aufnahme starten" }).click();
    await a.getByText("Aufnahme läuft").waitFor();
    await a.locator(".voice-recorder").scrollIntoViewIfNeeded();
    await shot(a, "voice-recording");
    await a.waitForTimeout(1200);
    await a.getByRole("button", { name: "Aufnahme beenden" }).click();
    await a.getByRole("button", { name: /Abspielen: deine Sprachnotiz/ }).waitFor();
    await a.locator(".voice-recorder").scrollIntoViewIfNeeded();
    await shot(a, "voice-saved");
    await answerToday(a, "Mehr Zeit am Wochenende, ohne Pläne.");
    await b.goto("/question");
    await b.getByText("Alex hat schon geantwortet.").waitFor();
    await shot(b, "partner-answered");
    await answerToday(b, "Zusammen kochen und dabei Musik hören.");
    await b.locator(".reveal-grid").waitFor();
    await shot(b, "revealed", true);
    await b.goto("/more");
    await b.getByRole("heading", { name: "Euer Paar" }).waitFor();
    await shot(b, "more", true);
  });
}
