// M13: passkey sign-in on a new device (F-01) and unlocking the app lock with fingerprint or face
// (F-41), with Chromium's virtual authenticator; the distance mode (F-21); the PDF export (F-44).
import { expect, test, type CDPSession, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, confirmAge, createCouple, joinCouple, newDevice, onboard, pairedCouple, skipDialog } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

// Passkeys need a domain, so this file talks to the "localhost" server (playwright.config.ts).
const PASSKEY_URL = "http://localhost:3201";

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

/** A platform authenticator with fingerprint or face that always succeeds. */
async function authenticator(page: Page): Promise<{ cdp: CDPSession; id: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  return { cdp, id: authenticatorId };
}

const passkeyCard = (p: Page) => p.locator(".card", { has: p.getByRole("heading", { name: "Passkey", exact: true }) });

test("set up a passkey, sign in on a new device without passphrases, remove it (F-01)", async ({ browser }, info) => {
  const viewport = info.project.use.viewport ?? undefined;
  const a = await (await newDevice(browser, viewport, { baseURL: PASSKEY_URL })).newPage();
  const b = await (await newDevice(browser, viewport, { baseURL: PASSKEY_URL })).newPage();
  const { shared } = await createCouple(a, "Alex");
  await joinCouple(b, shared, "Sam", "Alex");
  await skipDialog(a);

  const devA = await authenticator(a);
  await a.goto("/more");
  const card = passkeyCard(a);
  await expect(card.getByText(/nur eine Kennung und ein öffentlicher Schlüssel/)).toBeVisible();
  await card.getByRole("button", { name: "Passkey einrichten" }).click();
  await expect(card.getByRole("status")).toHaveText("Der Passkey ist eingerichtet.");
  await expect(card.getByText(/^Passkey 1, eingerichtet am/)).toBeVisible();
  await expect(card.getByText("Eingerichtet", { exact: true })).toBeVisible();
  await axe(a);

  // The other person sees no passkey of A's.
  await b.goto("/more");
  await expect(passkeyCard(b).getByText(/^Passkey 1/)).toHaveCount(0);

  // A new device: the passkey arrives as if synced by the device's passkey manager.
  const { credentials } = await devA.cdp.send("WebAuthn.getCredentials", { authenticatorId: devA.id });
  expect(credentials).toHaveLength(1);
  const n = await (await newDevice(browser, viewport, { baseURL: PASSKEY_URL })).newPage();
  const devN = await authenticator(n);
  await n.goto("/");
  await confirmAge(n);
  await n.getByRole("button", { name: /Zu zweit beginnen/ }).click();
  await n.getByRole("button", { name: /Auf neuem Gerät anmelden/ }).click();
  await axe(n);
  // Without the passkey on this device the sign-in fails calmly.
  const signIn = n.getByRole("button", { name: "Mit Passkey anmelden" });
  await devN.cdp.send("WebAuthn.setUserVerified", { authenticatorId: devN.id, isUserVerified: true });
  await signIn.click();
  await expect(n.getByRole("alert")).toBeVisible();
  await devN.cdp.send("WebAuthn.addCredential", { authenticatorId: devN.id, credential: credentials[0]! });
  await signIn.click();
  await expect(n.getByText("Du und Sam bekommt")).toBeVisible();

  // Removing it on the first device ends sign-ins with it.
  await a.reload();
  await passkeyCard(a).getByRole("button", { name: "Passkey 1 entfernen" }).click();
  await expect(passkeyCard(a).getByRole("status")).toHaveText("Der Passkey ist entfernt.");
  const m = await (await newDevice(browser, viewport, { baseURL: PASSKEY_URL })).newPage();
  const devM = await authenticator(m);
  await devM.cdp.send("WebAuthn.addCredential", { authenticatorId: devM.id, credential: credentials[0]! });
  await m.goto("/");
  await confirmAge(m);
  await m.getByRole("button", { name: /Zu zweit beginnen/ }).click();
  await m.getByRole("button", { name: /Auf neuem Gerät anmelden/ }).click();
  await m.getByRole("button", { name: "Mit Passkey anmelden" }).click();
  await expect(m.getByRole("alert")).toHaveText(/Das hat nicht geklappt/);

  // M21: the start page offers B a passkey until one is set up or the offer is put off.
  const offer = b.locator(".card", { has: b.getByRole("heading", { name: "Neues Handy? Kein Problem" }) });
  await authenticator(b);
  await b.goto("/");
  await skipDialog(b);
  await expect(offer).toBeVisible();
  await axe(b);
  await offer.getByRole("button", { name: "Passkey einrichten" }).click();
  await expect(offer.getByRole("status")).toHaveText(/Der Passkey ist eingerichtet/);
  await b.reload();
  await expect(b.getByText("Du und Alex bekommt")).toBeVisible();
  await expect(offer).toHaveCount(0);
});

test("without a domain the passkey parts stay hidden", async ({ browser }) => {
  const p = await (await newDevice(browser)).newPage();
  await p.goto("/");
  await confirmAge(p);
  await p.getByRole("button", { name: /Zu zweit beginnen/ }).click();
  await p.getByRole("button", { name: /Auf neuem Gerät anmelden/ }).click();
  await expect(p.getByRole("heading", { name: "Mit deiner persönlichen Passphrase" })).toBeVisible();
  await expect(p.getByRole("button", { name: "Mit Passkey anmelden" })).toHaveCount(0);
});

test("the app lock opens with fingerprint or face; the PIN stays (F-41)", async ({ browser }, info) => {
  const page = await (await newDevice(browser, info.project.use.viewport ?? undefined, { baseURL: PASSKEY_URL })).newPage();
  const dev = await authenticator(page);
  await onboard(page, "/more");
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "App-Sperre" }) });
  // Offered only once the PIN lock is on.
  await expect(card.getByLabel("Mit Fingerabdruck oder Gesicht entsperren")).toHaveCount(0);
  await card.getByLabel("Neue PIN").fill("2468");
  await card.getByLabel("PIN wiederholen").fill("2468");
  await card.getByRole("button", { name: "Sperre einschalten" }).click();
  // The box is ticked once the device has answered.
  await card.getByLabel("Mit Fingerabdruck oder Gesicht entsperren").click();
  await expect(card.getByText("Entsperren mit Fingerabdruck oder Gesicht ist an.")).toBeVisible();
  await expect(card.getByLabel("Mit Fingerabdruck oder Gesicht entsperren")).toBeChecked();
  await axe(page);

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gesperrt");
  await axe(page);
  // A failed check keeps the lock; the PIN field is still there.
  await dev.cdp.send("WebAuthn.setUserVerified", { authenticatorId: dev.id, isUserVerified: false });
  await page.getByRole("button", { name: "Mit Fingerabdruck oder Gesicht entsperren" }).click();
  await expect(page.getByRole("alert")).toHaveText(/Das hat nicht geklappt/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gesperrt");
  await dev.cdp.send("WebAuthn.setUserVerified", { authenticatorId: dev.id, isUserVerified: true });
  await page.getByRole("button", { name: "Mit Fingerabdruck oder Gesicht entsperren" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mehr");

  // The PIN still works.
  await page.reload();
  await page.getByLabel("PIN", { exact: true }).fill("2468");
  await page.getByRole("button", { name: "Entsperren", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mehr");
});

test("distance mode: own hours, shared meeting and range only after both agreed, no location (F-21)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  const card = (p: Page) => p.locator(".card", { has: p.getByRole("heading", { name: "Auf Distanz", level: 2 }) });

  await a.goto("/profile");
  await expect(card(a).getByText("Die App fragt nie nach deinem Standort.", { exact: false })).toBeVisible();
  await card(a).getByLabel("Deine Zeitzone").selectOption("Europe/Berlin");
  await card(a).getByLabel("Erreichbar ab").fill("18:00");
  await card(a).getByLabel("Erreichbar bis").fill("22:00");
  await card(a).getByRole("button", { name: "Speichern" }).click();
  await expect(card(a).getByText("Gespeichert.")).toBeVisible();
  // The meeting in ten days, proposed by A.
  const d = new Date(Date.now() + 10 * 86_400_000);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  await card(a).getByLabel("Datum").fill(iso);
  await card(a).getByRole("button", { name: "Vorschlagen" }).first().click();
  await expect(card(a).getByText(/wartet auf die Zustimmung von Sam/)).toBeVisible();
  await card(a).getByLabel("500 bis 2.000 km").check();
  await card(a).getByRole("button", { name: "Vorschlagen" }).last().click();
  await expect(card(a).getByText(/„Entfernung: 500 bis 2.000 km“ wartet auf die Zustimmung/)).toBeVisible();
  await axe(a);

  // Nothing counts before B agreed.
  await a.goto("/");
  await expect(a.getByRole("heading", { name: "Auf Distanz" })).toHaveCount(0);

  await b.goto("/profile");
  await card(b).getByLabel("Deine Zeitzone").selectOption("America/New_York");
  await card(b).getByLabel("Erreichbar ab").fill("12:00");
  await card(b).getByLabel("Erreichbar bis").fill("16:00");
  await card(b).getByRole("button", { name: "Speichern" }).click();
  await expect(card(b).getByText("Gespeichert.")).toBeVisible();
  await card(b).getByRole("button", { name: "Zustimmen" }).first().click();
  await card(b).getByRole("button", { name: "Zustimmen" }).first().click();
  await expect(card(b).getByText("Gilt für euch beide")).toHaveCount(2);

  await a.goto("/");
  const today = a.locator(".card", { has: a.getByRole("heading", { name: "Auf Distanz" }) });
  await expect(today.getByText(/^Noch (9|10) Tage bis zu eurem Treffen$/)).toBeVisible();
  await expect(today.getByText("America/New York", { exact: false })).toBeVisible();
  await expect(today.getByText(/Bei Sam ist es 6 Stunden früher\./)).toBeVisible();
  await expect(today.getByRole("heading", { name: "Gemeinsam erreichbar" })).toBeVisible();
  await expect(today.getByText(/–22:00 bei dir/)).toBeVisible();
  await expect(today.getByText("Entfernung: 500 bis 2.000 km")).toBeVisible();
  await axe(a);
  // The browser was never asked for a location.
  expect(await a.evaluate(() => navigator.permissions.query({ name: "geolocation" }).then((s) => s.state))).not.toBe("granted");
});

test("the PDF export is a print sheet of own content only (F-44)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/question");
  await answerToday(a, "Geheimnis von Alex 7Q");
  await b.goto("/question");
  await answerToday(b, "Antwort von Sam 3K");
  await b.goto("/profile");
  await b.getByLabel("Spitzname (optional)").fill("Sammy");
  await b.locator(".card", { has: b.getByRole("heading", { name: "Wie heißt du?" }) }).getByRole("button", { name: "Speichern" }).click();
  await expect(b.getByText("Gespeichert.").first()).toBeVisible();

  await b.goto("/export");
  await b.evaluate(() => {
    window.print = () => undefined;
  });
  await b.getByRole("button", { name: "Als PDF speichern" }).click();
  const sheet = b.locator(".print-sheet");
  await expect(sheet).toBeAttached();
  await b.emulateMedia({ media: "print" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "Deine Angaben", includeHidden: true })).toBeAttached();
  await expect(sheet).toContainText("Dein Name: Sam");
  await expect(sheet).toContainText("Dein Spitzname: Sammy");
  await expect(sheet).toContainText("Deine Einwilligungen");
  await expect(sheet).toContainText("Noch nichts gemeinsam vereinbart.");
  await expect(sheet).toContainText("Deine Antworten (1)");
  // Nothing of the other person, not even the name.
  await expect(sheet).not.toContainText("Geheimnis von Alex 7Q");
  await expect(sheet).not.toContainText("Alex");
  // The app around it is not printed.
  await expect(b.getByRole("navigation", { name: "Hauptnavigation" })).toBeHidden();
  // What "Als PDF speichern" in the print dialog produces.
  const pdf = await b.pdf({ format: "A4" });
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.length).toBeGreaterThan(2000);
  await b.emulateMedia({ media: "screen" });
});
