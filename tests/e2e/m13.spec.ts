// M13: passkey sign-in on a new device (F-01) and unlocking the app lock with fingerprint or face
// (F-41), with Chromium's virtual authenticator.
import { expect, test, type CDPSession, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { confirmAge, createCouple, joinCouple, newDevice, onboard, skipDialog } from "./helpers";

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
});

test("without a domain the passkey parts stay hidden", async ({ browser }) => {
  const p = await (await newDevice(browser)).newPage();
  await p.goto("/");
  await confirmAge(p);
  await p.getByRole("button", { name: /Zu zweit beginnen/ }).click();
  await p.getByRole("button", { name: /Auf neuem Gerät anmelden/ }).click();
  await expect(p.getByRole("heading", { name: "Gemeinsame Passphrase" }).or(p.getByRole("heading", { name: "Beide Passphrasen" }))).toBeVisible();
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
