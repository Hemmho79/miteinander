// Beta tour: a guided video with captions (and an optional voice-over) plus screenshots of the
// main screens, for testers. Runs only on request, see tools/tour_voice.py:
//   TOUR=1 [TOUR_VOICE=dir-with-durations.json] npx playwright test tests/e2e/tour.spec.ts --project=phone
// Output: test-results/tour/ (video, NN-key.png) and, with TOUR_VOICE, timings.json in that dir.
// Uses made-up names only.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { answerToday, joinCouple, newDevice, readWords, skipDialog } from "./helpers";

test.skip(!process.env["TOUR"], "only on request (TOUR=1)");
test.beforeEach(({}, info) => test.skip(info.project.name !== "phone", "phone only"));
test.setTimeout(600_000);

const URL = "http://localhost:3201"; // the server with a domain, so passkeys work
const OUT = "test-results/tour";
const STEPS = (JSON.parse(readFileSync("tests/e2e/tour-script.json", "utf8")) as { steps: Record<string, { caption: string }> }).steps;
const VOICE = process.env["TOUR_VOICE"];
const DURATIONS: Record<string, number> = VOICE ? (JSON.parse(readFileSync(path.join(VOICE, "durations.json"), "utf8")) as Record<string, number>) : {};
const timings: [string, number][] = [];
let t0 = 0;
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

/** Caption at the bottom (in the video and the screenshots); waits as long as the voice speaks. */
async function say(p: Page, key: string, shotToo = true) {
  const step = STEPS[key];
  if (!step) throw new Error(`no tour step ${key}`);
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
  }, step.caption);
  timings.push([key, Date.now() - t0]);
  if (shotToo) {
    n++;
    await p.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}-${key}.png` });
  }
  await p.waitForTimeout(Math.round(((DURATIONS[key] ?? 2.2) + 0.5) * 1000));
}

/** Shows where the finger goes, then taps. */
async function tap(target: Locator) {
  await target.scrollIntoViewIfNeeded();
  await target.evaluate((el) => {
    (el as HTMLElement).style.outline = "4px solid #ff4f8b";
    (el as HTMLElement).style.outlineOffset = "3px";
  });
  await target.page().waitForTimeout(800);
  await target.click();
  // Tabs stay on screen: take the marker off again where the element still exists.
  await target.evaluate((el) => ((el as HTMLElement).style.outline = ""), undefined, { timeout: 500 }).catch(() => undefined);
}

/** The next Saturday at least a week ahead, as YYYY-MM-DD (a free day, no leave needed). */
function saturday(): string {
  const d = new Date();
  d.setDate(d.getDate() + 7 + ((6 - d.getDay() + 7) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

test("beta tour", async ({ browser }) => {
  const ctx = await tourDevice(browser);
  const a = await ctx.newPage();
  t0 = Date.now();
  const cdp = await ctx.newCDPSession(a);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  const sheet = (p: Page) => p.locator(".day-card");

  await a.goto("/");
  await say(a, "intro");
  await say(a, "install", false);
  await tap(a.getByLabel("Ich bestätige, dass ich 18 Jahre oder älter bin."));
  await tap(a.getByRole("button", { name: "Weiter" }));
  await say(a, "mode");
  await tap(a.getByRole("button", { name: /Zu zweit beginnen/ }));
  await tap(a.getByRole("button", { name: /Paar anlegen/ }));
  await a.getByLabel("Dein Name").pressSequentially("Alex", { delay: 120 });
  await say(a, "name");
  await tap(a.getByRole("button", { name: "Einladung erstellen" }));
  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Deine persönliche Passphrase");
  await say(a, "personal");
  await tap(a.getByLabel("Ich habe meine persönliche Passphrase notiert."));
  await tap(a.getByRole("button", { name: "Weiter" }));
  await expect(a.getByRole("heading", { name: "Einladung für deine Person" })).toBeVisible();
  const shared = await readWords(a);
  await say(a, "invite");

  // The other person joins on their own phone (not filmed).
  const b = await (await newDevice(browser, { width: 412, height: 915 }, { baseURL: URL })).newPage();
  await joinCouple(b, shared, "Sam", "Alex");
  await skipDialog(b);

  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Euer Paarprofil");
  await say(a, "profile");
  await skipDialog(a);
  await say(a, "today");
  const offer = a.locator(".card", { has: a.getByRole("heading", { name: "Neues Handy? Kein Problem" }) });
  await offer.scrollIntoViewIfNeeded();
  await say(a, "passkey");
  await tap(offer.getByRole("button", { name: "Passkey einrichten" }));
  await expect(offer.getByRole("status")).toBeVisible();
  await a.waitForTimeout(1200);

  await tap(a.getByRole("link", { name: "Frage" }).or(a.getByRole("button", { name: "Frage" })).first());
  await say(a, "question");
  await answerToday(a, "Ein Kaffee zusammen am Morgen.");
  await say(a, "waiting");
  await b.goto("/question");
  await answerToday(b, "Der Spaziergang gestern Abend.");
  await a.waitForTimeout(1500);
  await a.reload();
  await expect(a.getByText("Antwort von Sam")).toBeVisible();
  await say(a, "revealed");

  await tap(a.getByRole("link", { name: "Rückblick" }).or(a.getByRole("button", { name: "Rückblick" })).first());
  await say(a, "review");
  await tap(a.getByRole("link", { name: "Plan" }).or(a.getByRole("button", { name: "Plan" })).first());
  await say(a, "plan");
  await tap(a.getByRole("button", { name: "Einrichten" }));
  await a.getByLabel("Region").selectOption("DE-BY");
  await a.getByLabel("Urlaubstage gesamt").fill("30");
  await say(a, "setup");
  await tap(a.getByRole("button", { name: "Speichern" }));
  await say(a, "bridges");
  await tap(a.getByRole("button", { name: "Weiter zum Kalender" }));
  await expect(a.getByRole("heading", { name: "Euer Kalender" })).toBeVisible();
  const sat = saturday();
  const dayA = a.locator(`[data-day="${sat}"]`);
  if (!(await dayA.count())) await a.getByRole("button", { name: "Nächster Monat" }).click();
  await say(a, "calendar");
  await tap(dayA);
  await tap(sheet(a).getByRole("radio", { name: /Date Night/ }));
  await say(a, "sheet");
  await tap(sheet(a).getByRole("button", { name: "Vorschlagen" }));

  // Sam agrees on their phone (not filmed).
  await b.goto("/plan");
  const setupB = b.getByRole("button", { name: "Einrichten" });
  const skipB = b.getByRole("button", { name: "Überspringen" });
  await setupB.or(skipB).first().waitFor();
  if (await setupB.isVisible()) await setupB.click();
  await skipB.click();
  const dayB = b.locator(`[data-day="${sat}"]`);
  if (!(await dayB.count())) await b.getByRole("button", { name: "Nächster Monat" }).click();
  await dayB.click();
  await sheet(b).getByRole("button", { name: "Zustimmen" }).click();
  await expect(dayA).toHaveAttribute("aria-label", /gemeinsam geplant/);
  await tap(dayA);
  await sheet(a).scrollIntoViewIfNeeded();
  await say(a, "ideas");
  await a.keyboard.press("Escape");

  await a.goto("/quiz");
  await say(a, "quiz");
  await tap(a.getByRole("link", { name: "Mehr" }).or(a.getByRole("button", { name: "Mehr" })).first());
  await say(a, "more");
  await a.goto("/shared");
  await say(a, "shared");
  await a.goto("/help");
  await say(a, "help");
  await a.goto("/privacy");
  await say(a, "privacy");
  await a.goto("/plus");
  await say(a, "plus");
  await a.goto("/");
  await say(a, "thanks");
  await a.close();
  await ctx.close();
  if (VOICE) writeFileSync(path.join(VOICE, "timings.json"), JSON.stringify(timings));
});
