// Beta tour: a guided video with captions and screenshots of the main screens, for testers.
// Runs only on request: TOUR=1 npx playwright test tests/e2e/tour.spec.ts --project=phone
// Output: test-results/tour/ (tour.webm, NN-name.png). Uses made-up names only.
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { answerToday, confirmAge, joinCouple, newDevice, readWords, skipDialog } from "./helpers";

test.skip(!process.env["TOUR"], "only on request (TOUR=1)");
test.beforeEach(({}, info) => test.skip(info.project.name !== "phone", "phone only"));
test.setTimeout(240_000);

const URL = "http://localhost:3201"; // the server with a domain, so passkeys work
const OUT = "test-results/tour";
let n = 0;

async function tourDevice(browser: Browser) {
  const ctx = await browser.newContext({
    locale: "de-DE",
    baseURL: URL,
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 2,
    recordVideo: { dir: OUT, size: { width: 412, height: 915 } },
    extraHTTPHeaders: { "X-Forwarded-For": "198.51.100.77, 10.1.2.3" },
  });
  await ctx.addInitScript(() => localStorage.setItem("mt.ritualSeen", "1"));
  return ctx;
}

/** A caption at the top of the screen; it is part of the video and of the screenshots. */
async function say(p: Page, text: string, ms = 2600) {
  await p.evaluate((t) => {
    let el = document.getElementById("tour-caption");
    if (!el) {
      el = document.createElement("div");
      el.id = "tour-caption";
      el.setAttribute("aria-hidden", "true");
      el.style.cssText =
        "position:fixed;left:8px;right:8px;bottom:84px;z-index:99999;padding:12px 14px;border-radius:14px;background:rgba(20,20,30,.88);color:#fff;font:600 17px/1.35 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.3);pointer-events:none";
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, text);
  await p.waitForTimeout(ms);
}

/** Shows where the finger goes, then taps. */
async function tap(target: Locator) {
  await target.scrollIntoViewIfNeeded();
  await target.evaluate((el) => {
    (el as HTMLElement).style.outline = "4px solid #ff4f8b";
    (el as HTMLElement).style.outlineOffset = "3px";
  });
  await target.page().waitForTimeout(900);
  await target.click();
}

async function shot(p: Page, name: string) {
  n++;
  await p.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}-${name}.png` });
}

test("beta tour", async ({ browser }) => {
  const ctx = await tourDevice(browser);
  const a = await ctx.newPage();
  const cdp = await ctx.newCDPSession(a);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });

  await a.goto("/");
  await say(a, "1/12 · Link im Browser öffnen. Tipp: „Zum Startbildschirm hinzufügen“, dann ist es eine App.", 3500);
  await shot(a, "start");
  await tap(a.getByLabel("Ich bestätige, dass ich 18 Jahre oder älter bin."));
  await tap(a.getByRole("button", { name: "Weiter" }));
  await say(a, "2/12 · Allein ausprobieren oder gleich zu zweit. Wir starten zu zweit.");
  await shot(a, "modus");
  await tap(a.getByRole("button", { name: /Zu zweit beginnen/ }));
  await tap(a.getByRole("button", { name: /Paar anlegen/ }));
  await a.getByLabel("Dein Name").pressSequentially("Alex", { delay: 120 });
  await say(a, "3/12 · Nur dein Name ist Pflicht. Alles andere ist freiwillig.");
  await tap(a.getByRole("button", { name: "Einladung erstellen" }));
  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Deine persönliche Passphrase");
  await say(a, "4/12 · Deine 6 geheimen Wörter: einmal notieren. Damit kommst du auf jedem Gerät wieder rein.", 3500);
  await shot(a, "passphrase");
  await tap(a.getByLabel("Ich habe meine persönliche Passphrase notiert."));
  await tap(a.getByRole("button", { name: "Weiter" }));
  await expect(a.getByRole("heading", { name: "Einladung für deine Person" })).toBeVisible();
  await say(a, "5/12 · Diesen Link oder QR-Code schickst du deiner Person, zum Beispiel per WhatsApp.", 3500);
  await shot(a, "einladung");
  const shared = await readWords(a);

  // The other person joins on their own phone (not filmed).
  const b = await (await newDevice(browser, { width: 412, height: 915 }, { baseURL: URL })).newPage();
  await joinCouple(b, shared, "Sam", "Alex");
  await skipDialog(b);

  await say(a, "6/12 · Sam ist dabei. Jetzt könnt ihr euer Paarprofil einrichten, oder es überspringen.");
  await shot(a, "paarprofil");
  await skipDialog(a);
  await say(a, "7/12 · „Heute“: eure Frage des Tages. Darunter: Passkey einrichten, dann nie wieder Wörter tippen.", 3500);
  await shot(a, "heute");
  const offer = a.locator(".card", { has: a.getByRole("heading", { name: "Neues Handy? Kein Problem" }) });
  if (await offer.isVisible()) {
    await tap(offer.getByRole("button", { name: "Passkey einrichten" }));
    await say(a, "Fingerabdruck oder Gesicht bestätigen, fertig.");
  }

  await tap(a.getByRole("link", { name: "Frage" }).or(a.getByRole("button", { name: "Frage" })).first());
  await say(a, "8/12 · Jede Person antwortet für sich. Die Antwort der anderen bleibt verdeckt.", 3000);
  await shot(a, "frage");
  await answerToday(a, "Ein Kaffee zusammen am Morgen.");
  await say(a, "Gespeichert. Jetzt wartet die App auf Sam.");
  await shot(a, "warten");
  await b.goto("/question");
  await answerToday(b, "Der Spaziergang gestern Abend.");
  await a.waitForTimeout(1500);
  await a.reload();
  await say(a, "9/12 · Beide haben geantwortet: Jetzt wird aufgedeckt, und ihr könnt reagieren.", 3500);
  await shot(a, "aufgedeckt");

  await a.goto("/review");
  await say(a, "10/12 · „Rückblick“: eure bisherigen Fragen und Antworten.");
  await shot(a, "rueckblick");
  await a.goto("/plan");
  await say(a, "11/12 · „Plan“: euer Kalender mit Feiertagen, Brückentagen, Date Nights und Urlaub.", 3500);
  await shot(a, "plan");
  const setup = a.getByRole("button", { name: "Einrichten" });
  if (await setup.isVisible()) {
    await tap(setup);
    await a.getByLabel("Region").selectOption("DE-BY");
    await a.getByLabel("Urlaubstage gesamt").fill("30");
    await say(a, "Region, Arbeitstage und Urlaubstage eintragen. Alles freiwillig, und nur du siehst dein Kontingent.", 3500);
    await shot(a, "plan-einrichten");
    await tap(a.getByRole("button", { name: "Speichern" }));
    await say(a, "Die App schlägt Brückentage vor: mit wenig Urlaub lange frei.", 3000);
    await shot(a, "brueckentage");
    await tap(a.getByRole("button", { name: "Weiter zum Kalender" }));
    await expect(a.getByRole("heading", { name: "Euer Kalender" })).toBeVisible();
    await say(a, "Euer Kalender. Tippe auf einen Tag, um etwas vorzuschlagen.");
    await shot(a, "kalender");
    const day = a.locator("[data-day]:not([data-outside])").nth(20);
    await tap(day);
    await say(a, "Date Night, Ausflug oder Urlaub vorschlagen. Es gilt, sobald Sam zustimmt.", 3500);
    await shot(a, "tagesblatt");
    await a.keyboard.press("Escape");
  }
  await a.goto("/quiz");
  await say(a, "Quiz: Wie gut kennt ihr euch? Auch aus der Ferne spielbar.");
  await shot(a, "quiz");
  await a.goto("/more");
  await say(a, "12/12 · „Mehr“: Einstellungen, Passkey, Sicherheit, Daten exportieren, Entkoppeln.", 3500);
  await shot(a, "mehr");
  const stops: [string, string, string][] = [
    ["/shared", "was-wird-geteilt", "„Was wird geteilt?“: genau nachlesen, was Sam sieht und was nicht."],
    ["/help", "hilfe", "Hilfe mit Beratungsstellen. „Verlassen“ oben schließt die App sofort."],
    ["/privacy", "datenschutz", "Datenschutz: keine Werbung, kein Tracking, alles auf unserem eigenen Server."],
    ["/plus", "plus", "Plus: 14 Tage zu zweit kostenlos testen, danach zahlt eine Person für beide."],
    ["/schenken", "schenken", "Plus lässt sich auch verschenken."],
    ["/setup", "profil-bearbeiten", "Euer Paarprofil: Spitzname, Anrede, Rituale. Gemeinsames gilt erst, wenn beide zustimmen."],
  ];
  for (const [path, name, text] of stops) {
    await a.goto(path);
    await say(a, text, 3000);
    await shot(a, name);
  }
  await a.goto("/");
  await say(a, "Danke fürs Testen! Was auffällt, einfach per WhatsApp schicken, gern mit Screenshot.", 4000);
  await a.close();
  await ctx.close();
});
