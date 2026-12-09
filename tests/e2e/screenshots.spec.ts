import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { answerToday, confirmAge, createCouple, joinCouple, newDevice, onboard, pairedCouple, skipDialog, periodPlan } from "./helpers";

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
    await page.keyboard.press("Escape");

    // M5: safety pages in solo mode, and the lock screen.
    for (const p of ["/help", "/shared", "/export", "/delete"]) {
      await page.goto(p);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/safety-${p.slice(1)}-${scheme}.png`, fullPage: true });
    }
    await page.goto("/more");
    const lock = page.locator(".card", { has: page.getByRole("heading", { name: "App-Sperre" }) });
    await lock.getByLabel("Neue PIN").fill("2468");
    await lock.getByLabel("PIN wiederholen").fill("2468");
    await lock.getByRole("button", { name: "Sperre einschalten" }).click();
    await lock.scrollIntoViewIfNeeded();
    await shot("safety-lock-card");
    await page.reload();
    await page.getByRole("heading", { name: "Gesperrt" }).waitFor();
    await shot("safety-lock-screen");
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`couple screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(90_000);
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
    // F-81 dialog: every step with partner details visible live.
    await a.getByRole("heading", { name: "Euer Paarprofil" }).waitFor();
    await a.getByLabel("Spitzname (optional)").fill("Lexi");
    await a.getByLabel("Kosename für Sam (optional)").fill("Schatz");
    await a.getByRole("button", { name: "Weiter" }).click();
    await b.getByText("Alex möchte so genannt werden: Lexi.").waitFor();
    await shot(b, "setup-name", true);
    const step = (p: Page, name: string) => p.getByRole("heading", { name, exact: true }).waitFor();
    await b.getByRole("button", { name: "Weiter" }).click();
    await step(b, "Anrede und Pronomen");
    await shot(b, "setup-pronouns", true);
    await b.getByLabel(/Ich willige ein/).check();
    await b.getByRole("radio", { name: "they/them" }).check();
    await b.getByRole("button", { name: "Weiter" }).click();
    await step(a, "Anrede und Pronomen");
    await a.getByLabel(/Ich willige ein/).check();
    await a.getByRole("radio", { name: "they/them" }).check();
    await a.getByRole("button", { name: "Weiter" }).click();
    await step(a, "Beziehungsform");
    await a.getByLabel(/Ich willige ein/).check();
    await a.getByRole("radio", { name: "Queeres Paar" }).check();
    await a.getByRole("button", { name: "Weiter" }).click();
    await step(a, "Dynamik und Rollen");
    await step(b, "Beziehungsform");
    await b.getByLabel(/Ich willige ein/).check();
    await b.getByText("Lexi schlägt vor").waitFor();
    await shot(b, "setup-proposal", true);
    await b.getByRole("button", { name: "Zustimmen" }).click();
    await b.getByText("Gilt für euch beide").waitFor();
    await b.getByRole("button", { name: "Weiter" }).click();
    await step(b, "Dynamik und Rollen");
    await b.getByRole("button", { name: "Überspringen" }).click();
    await step(b, "Rituale und Vorlieben");
    await shot(b, "setup-rituals", true);
    await b.getByRole("button", { name: "Überspringen" }).click();
    await a.getByRole("button", { name: "Dialog beenden" }).click();
    await a.getByRole("button", { name: "Zur App" }).click();
    await b.getByRole("heading", { name: "Ihr seid beide fertig" }).waitFor();
    await b.getByRole("button", { name: "Zum Abschlussritual" }).click();
    await b.locator(".lock-scene").first().waitFor();
    await shot(b, "ritual", true);
    await b.goto("/profile");
    await b.getByRole("heading", { name: "Eure Schlösser" }).waitFor();
    await shot(b, "profile", true);
    await b.goto("/");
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
    await b.getByText("Lexi hat schon geantwortet.").waitFor();
    await shot(b, "partner-answered");
    await answerToday(b, "Zusammen kochen und dabei Musik hören.");
    await b.locator(".reveal-grid").waitFor();
    await shot(b, "revealed", true);
    await b.goto("/more");
    await b.getByRole("heading", { name: "Euer Paar" }).waitFor();
    await shot(b, "more", true);

    // M5: shared overview, help with quick separation, unpairing with notice and confirmation.
    await b.goto("/shared");
    await b.getByRole("heading", { name: /Das sieht/ }).waitFor();
    await shot(b, "shared", true);
    await b.goto("/help");
    await b.getByRole("heading", { name: "Schnelltrennung" }).waitFor();
    await shot(b, "help", true);
    await b.goto("/unpair");
    await b.getByRole("button", { name: "Entkoppeln" }).click();
    await b.getByRole("button", { name: "Ja, jetzt entkoppeln" }).waitFor();
    await shot(b, "unpair-confirm", true);
    await b.getByRole("button", { name: "Ja, jetzt entkoppeln" }).click();
    await b.getByRole("heading", { name: "Ihr seid entkoppelt" }).waitFor();
    await shot(b, "unpaired");
    await a.getByRole("heading", { name: "Die Kopplung besteht nicht mehr" }).waitFor();
    await shot(a, "ended");
  });
}

// M6: Plus pages on the server whose trial is over at once (playwright.config.ts) and the reminder server.
for (const scheme of ["light", "dark"] as const) {
  test(`plus screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(90_000);
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    const shot = async (page: Page, name: string, fullPage = true) => {
      await page.evaluate(() => document.fonts.ready);
      // Full-page shots of a scrolled page show the sticky header in the middle.
      if (fullPage) await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${dir}/plus-${name}-${scheme}.png`, fullPage });
    };
    const couple = async (port: number) => {
      const device = async () => {
        const ctx = await newDevice(browser, viewport, { baseURL: `http://127.0.0.1:${port}` });
        const page = await ctx.newPage();
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        return page;
      };
      const a = await device();
      const b = await device();
      const { shared } = await createCouple(a, "Alex");
      await joinCouple(b, shared, "Sam", "Alex");
      await skipDialog(a);
      await skipDialog(b);
      return { a, b };
    };

    const r = await couple(3200);
    await r.a.getByRole("heading", { name: "Die Testzeit zu zweit endet bald" }).waitFor();
    await shot(r.a, "reminder");

    const { a, b } = await couple(3199);
    await a.goto("/question");
    await a.getByRole("heading", { name: "Gemeinsam weitermachen mit Plus" }).waitFor();
    await shot(a, "required");
    await a.getByRole("link", { name: "Plus ansehen" }).click();
    await a.getByRole("radio", { name: /Jährlich/ }).check();
    await shot(a, "offer");
    // M18b: redeem a gift.
    await a.getByRole("heading", { name: "Gutschein einlösen" }).scrollIntoViewIfNeeded();
    await shot(a, "redeem", false);
    await a.getByLabel("E-Mail-Adresse für Belege").fill("test@example.org");
    await a.getByRole("button", { name: "Weiter zur Zahlung" }).click();
    await a.getByRole("button", { name: "Testzahlung ausführen" }).waitFor();
    await shot(a, "fake-payment");
    await a.getByRole("button", { name: "Testzahlung ausführen" }).click();
    await a.getByRole("button", { name: "Abo kündigen" }).waitFor();
    await shot(a, "active");
    await a.getByRole("button", { name: "Abo kündigen" }).click();
    await shot(a, "cancel-confirm");
    await b.goto("/plus");
    await b.getByText("Alex zahlt Plus für euch beide.").waitFor();
    await shot(b, "partner");
    await b.goto("/more");
    await shot(b, "more-card");

    // M18b: a couple with a redeemed test code (never removed here, so parallel runs do not collide).
    const g = await couple(3199);
    const out = execFileSync("node", ["dist/server/gift-cli.js", "test", "lifetime"], { env: { ...process.env, DATA_DIR: ".e2e-data-paid" }, encoding: "utf8" });
    await g.a.goto("/plus");
    await g.a.getByLabel("Gutscheincode (16 Zeichen)").fill(/: (\S+)$/m.exec(out)![1]!);
    await g.a.getByRole("button", { name: "Einlösen" }).click();
    await g.a.getByText("Du hast einen Gutschein für euch beide eingelöst.").waitFor();
    await shot(g.a, "gift-active");

    // M18b part 2: buying a gift without an account.
    const buyer = await (await newDevice(browser, viewport, { baseURL: "http://127.0.0.1:3199" })).newPage();
    await buyer.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await buyer.goto("/schenken");
    await buyer.getByRole("heading", { name: "Gutschein kaufen" }).waitFor();
    await shot(buyer, "gift-buy");
    await buyer.getByLabel("E-Mail-Adresse für Belege").fill("test@example.org");
    await buyer.getByRole("button", { name: "Weiter zur Zahlung" }).click();
    await buyer.getByRole("button", { name: "Testzahlung ausführen" }).waitFor();
    await shot(buyer, "gift-pay");
    await buyer.getByRole("button", { name: "Testzahlung ausführen" }).click();
    await buyer.locator(".gift-code").waitFor();
    await shot(buyer, "gift-code");
  });
}

// M7: vacation planning, solo with the test partner and a couple after the reveal.
for (const scheme of ["light", "dark"] as const) {
  test(`vacation screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(180_000);
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    const shot = async (page: Page, name: string, fullPage = true) => {
      await page.evaluate(() => document.fonts.ready);
      if (fullPage) await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${dir}/vacation-${name}-${scheme}.png`, fullPage });
    };
    const device = async () => {
      const ctx = await newDevice(browser, viewport);
      const page = await ctx.newPage();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      return page;
    };
    const start = async (p: Page, from: string, to: string) => {
      await periodPlan(p, from, to);
      await p.getByRole("heading", { name: "Deine Wunschtage" }).waitFor();
    };
    const settings = async (p: Page, region: string, total: string) => {
      await p.getByLabel("Region").selectOption(region);
      await p.getByLabel("Urlaubstage gesamt").fill(total);
      await p.getByRole("button", { name: "Speichern" }).click();
      await p.getByRole("button", { name: "Ändern" }).waitFor();
    };

    const s = await device();
    await onboard(s, "/plan");
    await s.getByRole("heading", { name: "Neue Planung" }).waitFor();
    await shot(s, "start");
    await start(s, "2027-05", "2027-08");
    await shot(s, "settings");
    await settings(s, "DE-BY", "30");
    for (const d of ["2027-08-02", "2027-08-03", "2027-08-04", "2027-08-05", "2027-08-06"]) await s.locator(`[data-day="${d}"]`).click();
    await shot(s, "marking");
    await s.getByRole("button", { name: "Übermitteln" }).click();
    await s.locator("[data-day].is-planned").first().waitFor();
    await shot(s, "hearts");
    await s.locator("[data-day].is-planned").first().click();
    await s.getByRole("button", { name: "Urlaub" }).click();
    await s.getByText("Ihr habt euch geeinigt: Urlaub.").waitFor();
    await s.locator(".day-card").scrollIntoViewIfNeeded();
    await shot(s, "day-card", false);

    const a = await device();
    const b = await device();
    const { shared } = await createCouple(a, "Alex");
    await joinCouple(b, shared, "Sam", "Alex");
    await skipDialog(a);
    await skipDialog(b);
    await start(a, "2027-08", "2027-08");
    await settings(a, "DE-BY", "30");
    for (const d of ["2027-08-02", "2027-08-03", "2027-08-04"]) await a.locator(`[data-day="${d}"]`).click();
    await a.getByRole("button", { name: "Übermitteln" }).click();
    await periodPlan(b, null);
    await b.getByText("Alex hat übermittelt").waitFor();
    await shot(b, "couple-partner-days");
    await settings(b, "DE-BE", "28");
    for (const d of ["2027-08-03", "2027-08-04", "2027-08-05"]) await b.locator(`[data-day="${d}"]`).click();
    await b.getByRole("button", { name: "Übermitteln" }).click();
    await a.locator('[data-day="2027-08-04"].is-planned').waitFor();
    await a.locator('[data-day="2027-08-04"]').click();
    await a.getByRole("button", { name: "Date Night" }).click();
    await b.locator('[data-day="2027-08-04"]').click();
    await b.getByText("Alex schlägt Date Night vor.").waitFor();
    await b.locator(".day-card").scrollIntoViewIfNeeded();
    await shot(b, "couple-kind-proposed", false);
    // M18c: once both agreed, the date-match card (in the trial only the way to Plus).
    await b.locator(".day-card").getByRole("button", { name: "Zustimmen" }).click();
    await b.locator(".day-share").scrollIntoViewIfNeeded();
    await shot(b, "couple-match-card", false);
  });
}

// M8: Google sign-in with the stand-in provider: card before and after linking, the key
// consent, the recovery screen with Google, and an error on the return page.
for (const scheme of ["light", "dark"] as const) {
  test(`google screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(120_000);
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    const shot = async (page: Page, name: string, fullPage = false) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/google-${name}-${scheme}.png`, fullPage });
    };
    const device = async () => {
      const page = await (await newDevice(browser, viewport)).newPage();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      return page;
    };
    const a = await device();
    const b = await device();
    const { shared } = await createCouple(a, "Alex");
    await joinCouple(b, shared, "Sam", "Alex");
    await skipDialog(a);
    await skipDialog(b);
    const card = a.locator(".card", { has: a.getByRole("heading", { name: "Google-Anmeldung" }) });
    await a.goto("/more");
    await card.scrollIntoViewIfNeeded();
    await shot(a, "card");
    await card.getByRole("button", { name: "Mit Google verknüpfen" }).click();
    await a.getByLabel("Test account").fill(`shot${scheme}${info.project.name.replace(/[^a-z]/g, "")}`);
    await a.getByRole("button", { name: "Continue" }).click();
    await a.getByText("Dein Google-Konto ist jetzt verknüpft.").waitFor();
    await shot(a, "linked");
    await a.getByRole("button", { name: "Zurück zu Mehr" }).click();
    await card.getByLabel("Schlüssel für persönliche Daten auf dem Server hinterlegen").check();
    await card.getByRole("button", { name: "Schlüssel hinterlegen" }).scrollIntoViewIfNeeded();
    await shot(a, "escrow-form");

    const c = await device();
    await c.goto("/");
    await confirmAge(c);
    await c.getByRole("button", { name: /Zu zweit beginnen/ }).click();
    await c.getByRole("button", { name: /Auf neuem Gerät anmelden/ }).click();
    await c.getByRole("heading", { name: "Mit Google anmelden" }).waitFor();
    await shot(c, "recover", true);
    await c.goto("/google#error=unknown");
    await c.getByText(/Mit diesem Google-Konto ist niemand verknüpft/).waitFor();
    await shot(c, "error");
  });
}

// M9: reminder card and the in-app hint; the Play offer as inside the Android app.
for (const scheme of ["light", "dark"] as const) {
  test(`m9 screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(120_000);
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    const shot = async (page: Page, name: string, fullPage = false) => {
      await page.evaluate(() => document.fonts.ready);
      if (fullPage) await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${dir}/m9-${name}-${scheme}.png`, fullPage });
    };
    const couple = async (port: number) => {
      const device = async () => {
        const ctx = await newDevice(browser, viewport, { baseURL: `http://127.0.0.1:${port}` });
        await ctx.addInitScript(() => {
          Object.defineProperty(Notification, "permission", { get: () => "granted" });
          Notification.requestPermission = async () => "granted";
          PushManager.prototype.subscribe = async () => ({ endpoint: `https://push.invalid/shot/${Math.random()}`, unsubscribe: async () => true }) as unknown as PushSubscription;
          const prices: Record<string, string> = { plus_month: "3.99", plus_year: "29.99", plus_lifetime: "49.99" };
          (window as unknown as Record<string, unknown>)["getDigitalGoodsService"] = async () => ({
            getDetails: async (ids: string[]) => ids.map((itemId) => ({ itemId, price: { currency: "EUR", value: prices[itemId] } })),
          });
        });
        const page = await ctx.newPage();
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        return page;
      };
      const a = await device();
      const b = await device();
      const { shared } = await createCouple(a, "Alex");
      await joinCouple(b, shared, "Sam", "Alex");
      await skipDialog(a);
      await skipDialog(b);
      return a;
    };

    const a = await couple(3198);
    await a.goto("/more");
    const card = a.locator(".card", { has: a.getByRole("heading", { name: "Tägliche Erinnerung" }) });
    await card.scrollIntoViewIfNeeded();
    await shot(a, "reminder-off");
    await card.getByLabel("Erinnerung einschalten").check();
    await card.getByLabel("Uhrzeit").fill("00:00");
    await card.getByRole("button", { name: "Speichern" }).click();
    await card.getByText("Gespeichert.").waitFor();
    await card.scrollIntoViewIfNeeded();
    await shot(a, "reminder-saved");
    await card.getByRole("button", { name: "Benachrichtigungen auf diesem Gerät erlauben" }).click();
    await card.getByText("Dieses Gerät bekommt die Erinnerung als Benachrichtigung.").waitFor();
    await card.scrollIntoViewIfNeeded();
    await shot(a, "reminder-on");
    await a.goto("/");
    await a.getByRole("heading", { name: "Eure Frage wartet" }).waitFor();
    await shot(a, "reminder-hint");

    const p = await couple(3199);
    await p.goto("/plus");
    await p.getByRole("button", { name: "Weiter zu Google Play" }).waitFor();
    await shot(p, "play-offer", true);
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`m10 screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(120_000);
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    const device = async () => {
      const page = await (await newDevice(browser, viewport)).newPage();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      return page;
    };
    const shot = async (page: Page, name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/m10-${name}-${scheme}.png` });
    };
    const a = await device();
    const b = await device();
    const { shared } = await createCouple(a, "Alex");
    await joinCouple(b, shared, "Sam", "Alex");
    await skipDialog(a);
    await skipDialog(b);

    await a.goto("/more");
    const card = a.locator(".card", { has: a.getByRole("heading", { name: "Freiwillige Auswertung" }) });
    await card.scrollIntoViewIfNeeded();
    await shot(a, "metrics-off");
    await card.getByLabel(/Ich stimme der Auswertung zu/).click();
    await card.getByText("Danke. Deine Zustimmung ist gespeichert.").waitFor();
    await card.scrollIntoViewIfNeeded();
    await shot(a, "metrics-on");

    await a.goto("/question");
    await a.getByRole("button", { name: "Frage melden" }).scrollIntoViewIfNeeded();
    await shot(a, "report-link");
    await a.getByRole("button", { name: "Frage melden" }).click();
    await a.getByLabel("Fehler in Text oder Übersetzung").check();
    await a.getByRole("button", { name: "Meldung senden" }).scrollIntoViewIfNeeded();
    await shot(a, "report-reason");
    await a.getByLabel("Ich erlebe Gewalt in der Beziehung").check();
    await a.getByRole("link", { name: /116 016/ }).scrollIntoViewIfNeeded();
    await shot(a, "report-violence");

    await a.goto("/help");
    await a.getByRole("link", { name: "hallo@example.org" }).scrollIntoViewIfNeeded();
    await shot(a, "help-support");

    const fresh = await device();
    await fresh.goto("/");
    await fresh.getByRole("link", { name: "Datenschutzerklärung" }).waitFor();
    await shot(fresh, "onboarding-privacy-link");
    await fresh.getByRole("link", { name: "Datenschutzerklärung" }).click();
    await fresh.getByText(/nicht juristisch geprüft/).waitFor();
    await shot(fresh, "privacy");
  });
}

for (const scheme of ["light", "dark"] as const) {
  test(`m11 screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(120_000);
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    const device = async () => {
      const page = await (await newDevice(browser, viewport)).newPage();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      return page;
    };
    const shot = async (page: Page, name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/m11-${name}-${scheme}.png` });
    };
    const a = await device();
    const b = await device();
    const { shared } = await createCouple(a, "Alex");
    await joinCouple(b, shared, "Sam", "Alex");
    await skipDialog(a);
    await skipDialog(b);
    await a.goto("/question");
    await answerToday(a, "Ein ruhiger Abend zu zweit, ohne Handy, mit Tee und einem Spiel, das wir lange nicht mehr gespielt haben");
    await b.goto("/question");
    await answerToday(b, "Zusammen kochen");
    const box = b.getByRole("heading", { name: "Als Karte teilen" });
    await box.scrollIntoViewIfNeeded();
    await shot(b, "share-trial");

    await a.goto("/plus");
    await a.getByRole("radio", { name: /Jährlich/ }).check();
    await a.getByLabel("E-Mail-Adresse für Belege").fill("test@example.org");
    await a.getByRole("button", { name: "Weiter zur Zahlung" }).click();
    await a.getByRole("button", { name: "Testzahlung ausführen" }).click();
    await a.getByText("Du zahlst Plus für euch beide.").waitFor();
    await a.goto("/question");
    await a.getByRole("button", { name: "Teilen anfragen" }).scrollIntoViewIfNeeded();
    await shot(a, "share-intro");
    await a.getByRole("button", { name: "Teilen anfragen" }).click();
    await a.getByText("Wartet auf die Zustimmung von Sam.").scrollIntoViewIfNeeded();
    await shot(a, "share-waiting");
    await b.goto("/question");
    await b.getByRole("button", { name: "Zustimmen" }).scrollIntoViewIfNeeded();
    await shot(b, "share-asked");
    await b.getByRole("button", { name: "Zustimmen" }).click();
    await a.getByRole("button", { name: "Vorschau ansehen" }).click();
    const img = a.getByRole("img", { name: /Vorschau der Karte/ });
    await img.scrollIntoViewIfNeeded();
    await shot(a, "share-preview");
    // The card itself, as it would be shared.
    const png = await img.evaluate((i: HTMLImageElement) => {
      const c = document.createElement("canvas");
      c.width = i.naturalWidth;
      c.height = i.naturalHeight;
      c.getContext("2d")!.drawImage(i, 0, 0);
      return c.toDataURL("image/png").split(",")[1]!;
    });
    if (scheme === "light") (await import("node:fs")).writeFileSync(`${dir}/m11-card.png`, Buffer.from(png, "base64"));
    await a.goto("/review");
    await a.getByText("Ihr habt beide zugestimmt.").waitFor();
    await shot(a, "share-review");
  });

  test(`m12 screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(120_000);
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    const device = async () => {
      const page = await (await newDevice(browser, viewport)).newPage();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      return page;
    };
    const card = (p: Page, title: string) => p.locator(".card", { has: p.getByRole("heading", { name: title }) });
    const shot = async (p: Page, name: string, title: string) => {
      await card(p, title).scrollIntoViewIfNeeded();
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: `${dir}/m12-${name}-${scheme}.png` });
    };
    const a = await device();
    const b = await device();
    const { shared } = await createCouple(a, "Alex");
    await joinCouple(b, shared, "Sam", "Alex");
    await skipDialog(a);
    await skipDialog(b);
    // An agreed relationship form, so the app can suggest a pack.
    await a.goto("/profile");
    const rel = card(a, "Beziehungsform");
    await rel.getByRole("checkbox", { name: /Ich willige ein/ }).check();
    await rel.getByRole("radio", { name: "Queeres Paar" }).check();
    await rel.getByRole("button", { name: "Speichern" }).click();
    await b.goto("/profile");
    const relB = card(b, "Beziehungsform");
    await relB.getByRole("checkbox", { name: /Ich willige ein/ }).check();
    await relB.getByRole("button", { name: "Zustimmen" }).click();
    await card(a, "Beziehungsform").getByText("Gilt für euch beide").waitFor();

    await shot(a, "packs-empty", "Themenpakete");
    const packs = card(a, "Themenpakete");
    await packs.getByRole("checkbox", { name: /Queer/ }).check();
    await packs.getByRole("checkbox", { name: /Auf Distanz/ }).check();
    await packs.getByRole("button", { name: "Vorschlagen" }).click();
    await packs.getByText(/wartet auf die Zustimmung/).waitFor();
    await shot(a, "packs-waiting", "Themenpakete");
    await card(b, "Themenpakete").getByRole("button", { name: "Zustimmen" }).waitFor();
    await shot(b, "packs-incoming", "Themenpakete");
  });

  test(`m13 screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(150_000);
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    // Passkeys and the biometric lock need a domain: the "localhost" server (playwright.config.ts).
    const device = async () => {
      const page = await (await newDevice(browser, viewport, { baseURL: "http://localhost:3201" })).newPage();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("WebAuthn.enable");
      await cdp.send("WebAuthn.addVirtualAuthenticator", {
        options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
      });
      return page;
    };
    const card = (p: Page, title: string) => p.locator(".card", { has: p.getByRole("heading", { name: title, exact: true }) });
    const shot = async (p: Page, name: string, title?: string) => {
      if (title) await card(p, title).scrollIntoViewIfNeeded();
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: `${dir}/m13-${name}-${scheme}.png` });
    };
    const a = await device();
    const b = await device();
    const { shared } = await createCouple(a, "Alex");
    await joinCouple(b, shared, "Sam", "Alex");
    await skipDialog(a);
    await skipDialog(b);

    // F-01: passkey under "Mehr".
    await a.goto("/more");
    await shot(a, "passkey-empty", "Passkey");
    await card(a, "Passkey").getByRole("button", { name: "Passkey einrichten" }).click();
    await card(a, "Passkey").getByText("Der Passkey ist eingerichtet.").waitFor();
    await shot(a, "passkey-set", "Passkey");

    // F-41: app lock with fingerprint or face.
    const lock = card(a, "App-Sperre");
    await lock.getByLabel("Neue PIN").fill("2468");
    await lock.getByLabel("PIN wiederholen").fill("2468");
    await lock.getByRole("button", { name: "Sperre einschalten" }).click();
    await lock.getByLabel("Mit Fingerabdruck oder Gesicht entsperren").click();
    await lock.getByText("Entsperren mit Fingerabdruck oder Gesicht ist an.").waitFor();
    await shot(a, "lock-bio", "App-Sperre");
    await a.reload();
    await a.getByRole("heading", { level: 1, name: "Gesperrt" }).waitFor();
    await shot(a, "lock-screen");
    await a.getByRole("button", { name: "Mit Fingerabdruck oder Gesicht entsperren" }).click();
    await a.getByRole("heading", { level: 1, name: "Mehr" }).waitFor();
    // The lock would come back on every page load below.
    await a.evaluate(() => localStorage.removeItem("mt.lock"));

    // Recovery screen with the passkey card.
    const n = await device();
    await n.goto("/");
    await confirmAge(n);
    await n.getByRole("button", { name: /Zu zweit beginnen/ }).click();
    await n.getByRole("button", { name: /Auf neuem Gerät anmelden/ }).click();
    await shot(n, "recover-passkey", "Mit Passkey anmelden");

    // F-21: distance mode.
    await a.goto("/profile");
    const dist = (p: Page) => p.locator(".card", { has: p.getByRole("heading", { name: "Auf Distanz", level: 2 }) });
    await dist(a).getByLabel("Deine Zeitzone").selectOption("Europe/Berlin");
    await dist(a).getByLabel("Erreichbar ab").fill("18:00");
    await dist(a).getByLabel("Erreichbar bis").fill("22:00");
    await dist(a).getByRole("button", { name: "Speichern" }).click();
    await dist(a).getByText("Gespeichert.").waitFor();
    const d = new Date(Date.now() + 12 * 86_400_000);
    await dist(a).getByLabel("Datum").fill(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    await dist(a).getByRole("button", { name: "Vorschlagen" }).first().click();
    await dist(a).getByText(/wartet auf die Zustimmung/).waitFor();
    await dist(a).scrollIntoViewIfNeeded();
    await shot(a, "distance-settings");
    await b.goto("/profile");
    await dist(b).getByLabel("Deine Zeitzone").selectOption("America/New_York");
    await dist(b).getByLabel("Erreichbar ab").fill("12:00");
    await dist(b).getByLabel("Erreichbar bis").fill("16:00");
    await dist(b).getByRole("button", { name: "Speichern" }).click();
    await dist(b).getByText("Gespeichert.").waitFor();
    await dist(b).getByRole("button", { name: "Zustimmen" }).first().click();
    await dist(b).getByText("Gilt für euch beide").waitFor();
    await a.goto("/");
    await card(a, "Auf Distanz").getByText(/bis zu eurem Treffen/).waitFor();
    await shot(a, "distance-today", "Auf Distanz");

    // F-44: the print sheet as it goes to paper.
    await a.goto("/question");
    await answerToday(a, "Ein Spaziergang am Fluss");
    await a.goto("/export");
    await shot(a, "export");
    await a.evaluate(() => {
      window.print = () => undefined;
    });
    await a.getByRole("button", { name: "Als PDF speichern" }).click();
    await a.emulateMedia({ media: "print" });
    await a.locator(".print-sheet").waitFor();
    await shot(a, "print-sheet");
    if (scheme === "light" && info.project.name === "desktop") await a.pdf({ path: `${dir}/m13-export.pdf`, format: "A4" });
  });

  test(`m14 screens ${scheme}`, async ({ page, browser }, info) => {
    const dir = `test-results/screens/${info.project.name}`;
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await page.route("**/api/health", async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), full: true } });
    });
    await page.goto("/");
    await confirmAge(page);
    await page.getByRole("button", { name: /Zu zweit beginnen/ }).click();
    await page.getByRole("button", { name: /Paar anlegen/ }).click();
    await page.getByText(/Die Beta ist gerade voll: Neue Paare/).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${dir}/m14-beta-full-${scheme}.png` });
    const help = await (await browser.newContext({ viewport: info.project.use.viewport!, locale: "de-DE" })).newPage();
    await help.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await onboard(help, "/help");
    await help.getByRole("link", { name: "Rückmeldung zur App schreiben" }).scrollIntoViewIfNeeded();
    await help.screenshot({ path: `${dir}/m14-feedback-${scheme}.png` });
  });
}

// M16: preferences (F-92): consent, the questions, "what you both like", the mini question.
for (const scheme of ["light", "dark"] as const) {
  test(`m16 screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(150_000);
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    const device = async () => {
      const page = await (await newDevice(browser, viewport)).newPage();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      return page;
    };
    const card = (p: Page) => p.locator("section.card").filter({ has: p.getByRole("heading", { name: "Vorlieben", exact: true }) });
    const shot = async (p: Page, name: string, target?: ReturnType<Page["locator"]>) => {
      if (target) await target.scrollIntoViewIfNeeded();
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: `${dir}/m16-${name}-${scheme}.png` });
    };
    const pick = (p: Page, item: string, answer: string) => p.getByRole("group", { name: item }).getByLabel(answer).click();
    const a = await device();
    const b = await device();
    const { shared } = await createCouple(a, "Alex");
    await joinCouple(b, shared, "Sam", "Alex");
    await skipDialog(a);
    await skipDialog(b);

    await a.goto("/profile");
    await shot(a, "consent", card(a));
    await card(a).getByLabel(/Ich willige ein, dass meine Vorlieben/).check();
    await card(a).getByRole("button", { name: "Vorlieben angeben" }).click();
    for (const [item, ans] of [["Natur und Landschaft", "Mag ich"], ["Städte entdecken", "Lieber nicht"], ["Wellness und Erholung", "Mag ich"], ["Ideen, die nichts kosten", "Egal"]]) await pick(a, item!, ans!);
    await shot(a, "questions", a.getByRole("group", { name: "Natur und Landschaft" }));
    await b.goto("/profile");
    await card(b).getByLabel(/Ich willige ein, dass meine Vorlieben/).check();
    await card(b).getByRole("button", { name: "Vorlieben angeben" }).click();
    for (const [item, ans] of [["Natur und Landschaft", "Mag ich"], ["Wellness und Erholung", "Mag ich"]]) await pick(b, item!, ans!);
    await a.locator(".pref-chips").getByText("Wellness und Erholung").waitFor();
    await shot(a, "together", a.locator(".pref-together"));
    await a.getByLabel("Region für Ideen (optional)").scrollIntoViewIfNeeded();
    await shot(a, "region");

    await a.goto("/question");
    await answerToday(a, "Ein Spaziergang");
    await b.goto("/question");
    await answerToday(b, "Zusammen kochen");
    await a.goto("/");
    const mini = a.locator(".card", { has: a.getByRole("heading", { name: "Kurze Frage für eure Ideen" }) });
    await mini.waitFor();
    await shot(a, "mini", mini);
    await mini.getByRole("radio").first().click();
    await mini.getByText("Danke! Das fließt in eure Ideen ein.").waitFor();
    await shot(a, "mini-thanks", mini);
  });
}

// M17a: ideas on a heart day (F-93) with a place and travel time; travel in the preferences;
// sources page. Solo mode with a fixed place pack, so the shots are stable.
for (const scheme of ["light", "dark"] as const) {
  test(`m17 screens ${scheme}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const dir = `test-results/screens/${info.project.name}`;
    const pack = (await import("node:fs")).readFileSync(new URL("./fixtures/places-DE-HB.json", import.meta.url), "utf8");
    await page.route("**/places/DE-HB.json", (r) => r.fulfill({ status: 200, contentType: "application/json", body: pack }));
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const shot = async (name: string, target?: ReturnType<Page["locator"]>) => {
      if (target) await target.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/m17-${name}-${scheme}.png` });
    };
    await onboard(page, "/profile");
    const card = page.locator("section.card").filter({ has: page.getByRole("heading", { name: "Vorlieben", exact: true }) });
    await card.getByLabel(/Ich willige ein, dass meine Vorlieben/).check();
    await card.getByRole("button", { name: "Vorlieben angeben" }).click();
    await card.getByLabel("Bahn und Bus").check();
    await card.getByLabel("zu Fuß").check();
    await card.getByLabel("Längste Anreise für einen Ausflug").selectOption("60");
    await card.getByLabel("Region für Ideen (optional)").selectOption("DE-HB");
    await card.getByLabel("Heimatort für Anreisezeiten (optional)").fill("Bremen");
    await card.getByRole("button", { name: "Heimatort entfernen" }).waitFor();
    await shot("travel", page.locator(".pref-travel"));
    await shot("home", card.getByLabel("Heimatort für Anreisezeiten (optional)"));

    await periodPlan(page, "2027-07", "2027-08");
    for (const d of ["2027-08-02", "2027-08-03", "2027-08-04", "2027-08-05", "2027-08-06"]) await page.locator(`[data-day="${d}"]`).click();
    await page.getByRole("button", { name: "Übermitteln" }).click();
    await page.locator("[data-day].is-planned").first().click();
    await page.getByRole("button", { name: "Ausflug" }).click();
    const ideas = page.locator(".day-ideas");
    await page.locator(".idea-card").first().waitFor();
    await shot("ideas", page.locator(".idea-card").first());
    await page.locator(".idea-card").first().getByRole("button", { name: "Nicht für uns" }).click();
    await page.getByText(/ist für euch beide ausgeblendet/).waitFor();
    await shot("veto", page.locator(".idea-hidden"));
    await shot("ideas-footer", ideas.getByRole("button", { name: "Andere Ideen" }));
    await page.goto("/sources");
    await page.getByRole("heading", { level: 1, name: "Quellen und Lizenzen" }).waitFor();
    await shot("sources");
  });

  test(`m17b screens ${scheme}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const dir = `test-results/screens/${info.project.name}`;
    const pack = (await import("node:fs")).readFileSync(new URL("./fixtures/places-DE-HB.json", import.meta.url), "utf8");
    await page.route("**/places/DE-HB.json", (r) => r.fulfill({ status: 200, contentType: "application/json", body: pack }));
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const shot = async (name: string, target?: ReturnType<Page["locator"]>) => {
      if (target) await target.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/m17b-${name}-${scheme}.png` });
    };
    await onboard(page, "/profile");
    const card = page.locator("section.card").filter({ has: page.getByRole("heading", { name: "Vorlieben", exact: true }) });
    await card.getByLabel(/Ich willige ein, dass meine Vorlieben/).check();
    await card.getByRole("button", { name: "Vorlieben angeben" }).click();
    await card.getByLabel("Region für Ideen (optional)").selectOption("DE-HB");
    await card.getByLabel("Heimatort für Anreisezeiten (optional)").fill("Bremen");
    await card.getByRole("button", { name: "Heimatort entfernen" }).waitFor();
    await periodPlan(page, "2027-07", "2027-08");
    for (const d of ["2027-08-02", "2027-08-03", "2027-08-04", "2027-08-05", "2027-08-06"]) await page.locator(`[data-day="${d}"]`).click();
    await page.getByRole("button", { name: "Übermitteln" }).click();
    await page.locator("[data-day].is-planned").first().click();
    await page.getByRole("button", { name: "Date Night" }).click();
    await page.locator(".idea-card").first().waitFor();
    await shot("plan-none", page.locator(".day-plan"));
    const first = page.locator(".idea-card").first();
    await first.getByRole("button", { name: "Merken" }).click();
    await first.getByRole("button", { name: "Gemerkt" }).waitFor();
    await shot("heart", first.getByRole("button", { name: "Gemerkt" }));
    await page.getByRole("button", { name: "Eigene Idee hinzufügen" }).click();
    await page.getByRole("button", { name: "Idee speichern" }).click();
    await page.getByText("Bitte gib einen Titel ein.").waitFor();
    await shot("own-form", page.locator(".own-idea-form"));
    await page.locator(".own-idea-form").getByLabel("Titel").fill("Picknick am Fluss");
    await page.locator(".own-idea-form").getByLabel("Beschreibung (freiwillig)").fill("Mit Decke, Lieblingsessen und einer Playlist für zwei");
    await page.getByRole("button", { name: "Idee speichern" }).click();
    const own = page.locator(".our-item", { hasText: "Picknick am Fluss" });
    await own.waitFor();
    await shot("ours", own);
    await own.getByRole("button", { name: "Vorschlagen" }).click();
    await page.getByText("Euer Plan: Picknick am Fluss").waitFor();
    await shot("plan-agreed", page.locator(".day-plan"));
    await shot("shared", page.locator(".range-list"));
    const programme = page.getByRole("link", { name: /^Programm ansehen/ });
    if (await programme.count()) await shot("programme", programme.first());
  });

  test(`m17c screens ${scheme}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const dir = `test-results/screens/${info.project.name}`;
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const shot = async (name: string, target?: ReturnType<Page["locator"]>) => {
      if (target) await target.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/m17c-${name}-${scheme}.png` });
    };
    const now = new Date();
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const past = (n: number) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
    await onboard(page);
    await periodPlan(page, past(6).slice(0, 7), past(1).slice(0, 7));
    for (const n of [6, 5, 4, 3, 2]) await page.locator(`[data-day="${past(n)}"]`).click();
    await page.getByRole("button", { name: "Übermitteln" }).click();
    const hearts = page.locator("[data-day].is-planned");
    await hearts.first().click();
    await page.getByRole("button", { name: "Date Night" }).click();
    await page.getByRole("button", { name: "Eigene Idee hinzufügen" }).click();
    await page.locator(".own-idea-form").getByLabel("Titel").fill("Kochabend mit neuem Rezept");
    await page.locator(".own-idea-form").getByLabel("Kosten").selectOption("1");
    await page.getByRole("button", { name: "Idee speichern" }).click();
    await page.locator(".our-item", { hasText: "Kochabend" }).getByRole("button", { name: "Vorschlagen" }).click();
    await page.getByText("Euer Plan: Kochabend mit neuem Rezept").waitFor();
    const review = page.locator(".day-review");
    await review.getByLabel("Schön").check();
    await shot("review-form", review);
    await review.getByLabel("Ein Satz dazu (freiwillig)").fill("Das Rezept machen wir wieder!");
    await review.getByRole("button", { name: "Antwort speichern" }).click();
    await review.locator(".review-both").waitFor();
    await shot("review-both", review);
    // The test partner's days overlap by chance; a second heart shows an open day in the overview.
    if ((await hearts.count()) > 1) {
      await hearts.nth(1).click();
      await page.getByRole("button", { name: "Ausflug" }).click();
    }
    const card = page.locator("section.card").filter({ has: page.getByRole("heading", { name: "Budget für diesen Plan" }) });
    await card.getByLabel("Dein Betrag für den ganzen Plan").fill("250");
    await card.getByLabel("Gemeinsames Budget").check();
    await card.getByRole("button", { name: "Budget speichern" }).click();
    await card.getByText(/Euer gemeinsamer Topf/).waitFor();
    await shot("budget", card.getByRole("heading", { name: "Budget für diesen Plan" }));
    await shot("budget-overview", card.locator(".budget-overview"));
    await page.goto("/review");
    await page.getByRole("heading", { name: "Eure Tage" }).waitFor();
    await shot("our-days");
  });

  test(`m18a screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(120_000);
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    const device = async () => {
      const page = await (await newDevice(browser, viewport)).newPage();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      return page;
    };
    const shot = async (page: Page, name: string, target?: ReturnType<Page["locator"]>) => {
      if (target) await target.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/m18a-${name}-${scheme}.png` });
    };
    const a = await device();
    const b = await device();
    const { shared } = await createCouple(a, "Alex");
    await b.goto(`/join#${shared.join("-")}`);
    await confirmAge(b);
    await b.getByRole("heading", { name: "Die Frage von heute" }).waitFor();
    await shot(b, "invite-question");
    await answerToday(b, "Ich freu mich auf uns");
    await b.getByText("Deine Antwort ist bereit.").waitFor();
    await shot(b, "invite-ready");

    const p = await device();
    await p.goto("/brueckentage");
    await p.getByLabel("Region").selectOption("DE-BY");
    await p.locator(".bridge-list").waitFor();
    await shot(p, "bridges");
    await shot(p, "bridges-list", p.locator(".bridge-list"));

    await p.goto("/quiz");
    await p.getByRole("button", { name: "Quiz starten" }).waitFor();
    await shot(p, "quiz-start");
    await p.getByLabel("Name von Person 1 (freiwillig)").fill("Kim");
    await p.getByLabel("Name von Person 2 (freiwillig)").fill("Noa");
    await p.getByLabel("Wir bestätigen, dass wir beide 18 Jahre oder älter sind.").check();
    await p.getByRole("button", { name: "Quiz starten" }).click();
    let factShot = false;
    for (let person = 0; person < 2; person++) {
      for (let i = 0; i < 10; i++) {
        await p.locator(".pref-option input").nth(person === 1 && i % 3 === 0 ? 1 : 0).check();
        if (person === 0 && i === 0) await shot(p, "quiz-question");
        if (person === 0 && !factShot && (await p.locator(".quiz-kind").count())) {
          factShot = true;
          await shot(p, "quiz-fact-question");
        }
        await p.getByRole("button", { name: i < 9 ? "Weiter" : "Fertig" }).click();
      }
      if (person === 0) {
        await shot(p, "quiz-handover");
        await p.getByRole("button", { name: "Noa ist bereit" }).click();
      }
    }
    await p.locator(".quiz-result").waitFor();
    await shot(p, "quiz-result");
    await shot(p, "quiz-result-list", p.locator(".quiz-item").nth(3));
    await shot(p, "quiz-fact-result", p.locator(".quiz-item", { has: p.locator(".quiz-fact") }).first());
  });

  // M18c: cards to share. Bridge day picture, an idea as a page, the year in hearts.
  test(`m18c screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(120_000);
    const dir = `test-results/screens/${info.project.name}`;
    const viewport = info.project.use.viewport!;
    const device = async () => {
      const page = await (await newDevice(browser, viewport)).newPage();
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      return page;
    };
    const shot = async (page: Page, name: string, target?: ReturnType<Page["locator"]>) => {
      if (target) await target.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/m18c-${name}-${scheme}.png` });
    };
    const p = await device();
    await p.goto("/brueckentage");
    await p.getByLabel("Region").selectOption("DE-BY");
    await p.getByRole("button", { name: "Als Bild teilen" }).click();
    const img = p.locator(".share-preview");
    await img.waitFor();
    await img.evaluate((i: HTMLImageElement) => i.decode());
    await shot(p, "bridges-card", img);

    await p.goto("/idee/date01");
    await p.getByRole("button", { name: "Link teilen" }).waitFor();
    await shot(p, "idea");

    const a = await device();
    const b = await device();
    const { shared } = await createCouple(a, "Alex");
    await joinCouple(b, shared, "Sam", "Alex");
    await skipDialog(a);
    await skipDialog(b);
    await a.goto("/question");
    await answerToday(a, "Ein ruhiger Abend");
    await b.goto("/question");
    await answerToday(b, "Zusammen kochen");
    await b.goto("/review");
    const year = b.locator(".card", { has: b.locator(".year-figures") });
    await year.waitFor();
    await shot(b, "year", year);
  });
}

// Couple quiz entry points: hints after answering, after the reveal, on Today; group in More.
for (const scheme of ["light", "dark"] as const) {
  test(`quiz hint screens ${scheme}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    await page.clock.install({ time: new Date("2026-12-09T10:00:00") });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const dir = `test-results/screens/${info.project.name}`;
    const shot = async (name: string, full = false) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/${name}-${scheme}.png`, fullPage: full });
    };
    const hint = (title: string) => page.locator(".card", { has: page.getByRole("heading", { name: title }) });
    await onboard(page, "/question");
    await answerToday(page);
    await hint("Seid ihr gerade zusammen?").scrollIntoViewIfNeeded();
    await shot("quizhint-waiting");
    await hint("Seid ihr gerade zusammen?").screenshot({ path: `${dir}/quizhint-card-${scheme}.png` });
    await page.clock.runFor(2000);
    await page.getByRole("button", { name: "Gemeinsam aufdecken" }).click();
    await hint("Noch Lust auf mehr?").scrollIntoViewIfNeeded();
    await shot("quizhint-revealed");
    await shot("quizhint-revealed-full", true);
    await page.goto("/");
    await hint("Zeit zu zweit?").waitFor();
    await shot("quizhint-today-full", true);
    await page.goto("/more");
    await shot("quizhint-more");
  });
}

// M18d: seasonal packs. The offer and the door line only in Advent (no test clock on the server);
// the catch-up card with the server's answer given; the settings card any day.
for (const scheme of ["light", "dark"] as const) {
  test(`m18d screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(120_000);
    const dir = `test-results/screens/${info.project.name}`;
    const { a, b } = await pairedCouple(browser, info.project.use.viewport!);
    for (const p of [a, b]) await p.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const shot = async (p: Page, name: string, target?: ReturnType<Page["locator"]>) => {
      await p.evaluate(() => document.fonts.ready);
      if (target) await target.screenshot({ path: `${dir}/m18d-${name}-${scheme}.png` });
      else await p.screenshot({ path: `${dir}/m18d-${name}-${scheme}.png`, fullPage: true });
    };
    const card = (p: Page, title: string | RegExp) => p.locator(".card", { has: p.getByRole("heading", { name: title }) });

    await a.goto("/profile");
    const settings = card(a, "Saisonale Pakete");
    await settings.getByLabel(/Adventskalender/).check();
    await settings.scrollIntoViewIfNeeded();
    await shot(a, "settings", settings);

    const d = new Date();
    if (d.getMonth() === 11 && d.getDate() <= 24) {
      await a.goto("/");
      await card(a, "Ein Adventskalender für euch zwei?").waitFor();
      await shot(a, "offer-today");
      await card(a, "Ein Adventskalender für euch zwei?").getByRole("button", { name: "Adventskalender vorschlagen" }).click();
      await b.goto("/");
      await card(b, "Ein Adventskalender für euch zwei?").getByText(/schlägt vor/).waitFor();
      await shot(b, "offer-proposed", card(b, "Ein Adventskalender für euch zwei?"));
      await card(b, "Ein Adventskalender für euch zwei?").getByRole("button", { name: "Zustimmen" }).click();
      await b.getByText(/Adventskalender, Türchen/).first().waitFor();
      await shot(b, "today-door");
      await b.goto("/question");
      await b.getByText(/Adventskalender, Türchen/).waitFor();
      await shot(b, "question-door");
    }

    const open = { date: "2026-12-04", questionId: "adv0004", variant: "a", season: { name: "advent", day: 4 } };
    await a.route("**/api/today", async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...((await res.json()) as object), catchUp: open } });
    });
    await a.goto("/");
    await card(a, "Noch offen: Türchen 4").waitFor();
    await shot(a, "catchup-today");
    await shot(a, "catchup-card", card(a, "Noch offen: Türchen 4"));

    // The calendar, with given days so it is shot any day of the year.
    const dv = (date: string, n: number, extra: object = {}) => ({
      date, questionId: `adv${String(n).padStart(4, "0")}`, variant: "a", mine: null, myReaction: null, partnerAnswered: false,
      revealed: false, revealedBy: null, partner: null, partnerReaction: null, myVoiceMs: null, partnerVoiceMs: null,
      season: { name: "advent", day: n }, ...extra,
    });
    const done = { mine: { kind: "choice", index: 0 }, partner: { kind: "choice", index: 3 }, partnerAnswered: true, revealed: true, revealedBy: "both" };
    await b.route("**/api/today", async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...((await res.json()) as object), ...dv("2026-12-09", 9), catchUp: { date: "2026-12-07", questionId: "adv0007", variant: "a", season: { name: "advent", day: 7 } } } });
    });
    await b.route("**/api/history", (route) => route.fulfill({ status: 200, json: [1, 2, 4, 5, 8].map((n) => dv(`2026-12-0${n}`, n, done)) }));
    await b.goto("/");
    const cal = card(b, "Euer Adventskalender");
    await cal.waitFor();
    await cal.scrollIntoViewIfNeeded();
    await shot(b, "calendar", cal);
    await cal.getByRole("button", { name: /Türchen 5,/ }).click();
    await cal.getByText("Was wärmt dich an kalten Tagen am meisten?").waitFor();
    await shot(b, "calendar-opened", cal);
    await shot(b, "calendar-today");
  });
}

// M18f: the review tool. Only looks, decides nothing (the desktop test in review.spec.ts decides).
for (const scheme of ["light", "dark"] as const) {
  test(`m18f screens ${scheme}`, async ({ page }, info) => {
    test.setTimeout(90_000);
    const dir = `test-results/screens/${info.project.name}`;
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const shot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${dir}/m18f-${name}-${scheme}.png`, fullPage: true });
    };
    await page.goto("/pruefen");
    await page.getByRole("heading", { name: "Anmeldung" }).waitFor();
    await shot("signin");
    const out = execFileSync("node", ["dist/server/review-cli.js", "link"], {
      env: { ...process.env, DATA_DIR: ".e2e-data", PUBLIC_URL: "http://127.0.0.1:3198" },
      encoding: "utf8",
    });
    await page.goto(`/pruefen#code=${/#code=([A-Za-z0-9_-]+)/.exec(out)![1]}`);
    const item = page.locator(".card", { has: page.getByRole("button", { name: "Freigeben" }) });
    await item.waitFor();
    await shot("question");
    await page.getByRole("radio", { name: "Quiz" }).click();
    await page.getByLabel("Bereich").selectOption({ label: "Fakt" });
    await item.getByText("Quelle").waitFor();
    await shot("quiz-fact");
    await item.getByRole("button", { name: "Ändern" }).click();
    await item.getByRole("button", { name: "Geändert freigeben" }).waitFor();
    await shot("edit");
  });
}

// M18e: the remote quiz on two devices.
for (const scheme of ["light", "dark"] as const) {
  test(`m18e screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(150_000);
    const dir = `test-results/screens/${info.project.name}`;
    const { a, b } = await pairedCouple(browser, info.project.use.viewport!);
    for (const p of [a, b]) await p.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const shot = async (p: Page, name: string) => {
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: `${dir}/m18e-${name}-${scheme}.png`, fullPage: true });
    };
    const card = (p: Page, title: string | RegExp) => p.locator(".card", { has: p.getByRole("heading", { name: title }) });
    const play = async (p: Page, last: boolean, shootFirst?: string) => {
      for (let i = 0; i < 10; i++) {
        const options = p.locator(".pref-option input");
        await options.first().waitFor();
        await (last ? options.last() : options.first()).check();
        if (i === 0 && shootFirst) await shot(p, shootFirst);
        await p.getByRole("button", { name: i < 9 ? "Weiter" : "Abschicken" }).click();
      }
    };
    await a.goto("/quiz");
    await card(a, "Jede Person am eigenen Gerät").waitFor();
    await shot(a, "entry");
    await card(a, "Jede Person am eigenen Gerät").getByRole("button", { name: "Runde starten" }).click();
    await play(a, true, "play");
    await card(a, "Warten auf Sam").waitFor();
    await shot(a, "waiting");
    await b.goto("/");
    await card(b, "Eine Quizrunde wartet auf dich").waitFor();
    await shot(b, "today");
    await card(b, "Eine Quizrunde wartet auf dich").getByRole("button", { name: "Mitspielen" }).click();
    await play(b, false);
    await b.getByRole("heading", { name: "Euer Ergebnis" }).waitFor();
    await shot(b, "result");
  });
}

// M19: feast days of further traditions in the vacation calendar (solo).
for (const scheme of ["light", "dark"] as const) {
  test(`m19 screens ${scheme}`, async ({ page }, info) => {
    test.setTimeout(90_000);
    const dir = `test-results/screens/${info.project.name}`;
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await onboard(page);
    await periodPlan(page, "2027-10", "2027-11");
    const card = page.locator(".card", { has: page.getByRole("heading", { name: "Festtage weiterer Traditionen" }) });
    await card.waitFor();
    for (const n of ["Diwali", "Jom Kippur", "Opferfest (Eid al-Adha)"]) await card.getByRole("checkbox", { name: n }).check();
    await page.evaluate(() => document.fonts.ready);
    // Element shots: the sticky header is hidden so it does not cover the top.
    await page.evaluate(() => document.querySelectorAll("header").forEach((h) => (h.style.visibility = "hidden")));
    await card.screenshot({ path: `${dir}/m19-choice-${scheme}.png` });
    const cal = page.locator(".card", { has: page.locator(".cal") });
    await cal.screenshot({ path: `${dir}/m19-calendar-${scheme}.png` });
  });
}

// M20: the plan as a calendar: setup, month, day sheet; and a proposal from the other person.
for (const scheme of ["light", "dark"] as const) {
  test(`m20 screens ${scheme}`, async ({ browser }, info) => {
    test.setTimeout(150_000);
    const dir = `test-results/screens/${info.project.name}`;
    const shot = async (p: Page, name: string, full = true) => {
      await p.evaluate(() => document.fonts.ready);
      if (full) await p.evaluate(() => window.scrollTo(0, 0));
      await p.screenshot({ path: `${dir}/m20-${name}-${scheme}.png`, fullPage: full });
    };
    const ctx = await newDevice(browser, info.project.use.viewport!);
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date("2026-12-09T10:00:00") });
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await onboard(page, "/plan");
    await page.getByRole("button", { name: "Einrichten" }).click();
    await page.getByLabel("Region").waitFor();
    await shot(page, "setup-1");
    await page.getByLabel("Region").selectOption("DE-BY");
    await page.getByLabel("Urlaubstage gesamt").fill("30");
    await page.getByRole("button", { name: "Speichern" }).click();
    await page.getByText("Schritt 2 von 2").waitFor();
    await shot(page, "setup-2");
    await page.getByRole("button", { name: "Weiter zum Kalender" }).click();
    await page.locator('[data-day="2026-12-15"]').click();
    await page.locator(".day-card").getByRole("radio", { name: /Ausflug/ }).click();
    await page.locator(".day-card").getByLabel("Bis").fill("2026-12-16");
    await shot(page, "sheet-new");
    await page.locator(".day-card").getByRole("button", { name: "Vorschlagen" }).click();
    await page.locator('[data-day="2026-12-18"]').click();
    await page.locator(".day-card").getByRole("radio", { name: /Halber Tag/ }).click();
    await page.locator(".day-card").getByRole("button", { name: "Vorschlagen" }).click();
    await page.locator('[data-day="2026-12-18"]').click();
    await page.locator(".day-card").getByText("Ihr habt euch geeinigt").waitFor();
    await shot(page, "calendar");

    // Couple: Sam sees Alex's proposal and agrees with half a day.
    const { a, b } = await pairedCouple(browser, info.project.use.viewport!);
    for (const p of [a, b]) await p.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const toCalendar = async (p: Page) => {
      await p.goto("/plan");
      const setup = p.getByRole("button", { name: "Einrichten" });
      const skip = p.getByRole("button", { name: "Überspringen" });
      await setup.or(skip).first().waitFor();
      if (await setup.isVisible()) {
        await setup.click();
        await skip.waitFor();
      }
      await skip.click();
      await p.getByRole("heading", { name: "Euer Kalender" }).waitFor();
      await p.evaluate(() => window.scrollTo(0, 0));
      await p.getByRole("button", { name: "Nächster Monat" }).click();
    };
    await toCalendar(a);
    await toCalendar(b);
    const now = new Date();
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 1));
    while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() + 1);
    const fri = d.toISOString().slice(0, 10);
    await a.locator(`[data-day="${fri}"]`).click();
    await a.locator(".day-card").getByRole("button", { name: "Vorschlagen" }).click();
    await b.locator(`[data-day="${fri}"]`).click();
    await b.locator(".day-card").getByText("Alex schlägt Date Night vor.").waitFor();
    await shot(b, "sheet-proposal");
  });
}
