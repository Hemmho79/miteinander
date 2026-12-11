// M21: own details that live on the device (here: the region for ideas) come back on a new device,
// with the personal passphrase alone and with a passkey (PRF), never readable by the server.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { confirmAge, createCouple, joinCouple, newDevice, skipDialog } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const PASSKEY_URL = "http://localhost:3201";
const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

async function authenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  });
  return { cdp, id: authenticatorId };
}

const vaultCard = (p: Page) => p.locator(".card", { has: p.getByRole("heading", { name: "Deine Angaben gesichert" }) });
const region = (p: Page) => p.getByLabel("Region für Ideen (optional)");

async function setRegion(p: Page) {
  await p.goto("/profile");
  const card = p.locator("section.card").filter({ has: p.getByRole("heading", { name: "Vorlieben", exact: true }) });
  await card.getByLabel(/Ich willige ein, dass meine Vorlieben/).check();
  await card.getByRole("button", { name: "Vorlieben angeben" }).click();
  // The backup follows a change after 1.5 seconds: wait for one sent after the change.
  await region(p).selectOption("DE-HB");
  const changed = Date.now();
  await p.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/vault" && r.request().method() === "PUT" && Date.now() - changed > 1000,
    { timeout: 15_000 },
  );
}

async function toRecover(p: Page) {
  await p.goto("/");
  await confirmAge(p);
  await p.getByRole("button", { name: /Zu zweit beginnen/ }).click();
  await p.getByRole("button", { name: /Auf neuem Gerät anmelden/ }).click();
}

test("own details come back on a new device, with the personal passphrase or a passkey (M21)", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const viewport = info.project.use.viewport ?? undefined;
  const a = await (await newDevice(browser, viewport, { baseURL: PASSKEY_URL })).newPage();
  const b = await (await newDevice(browser, viewport, { baseURL: PASSKEY_URL })).newPage();
  await authenticator(a);
  const { shared, personal } = await createCouple(a, "Alex");
  await joinCouple(b, shared, "Sam", "Alex");
  await skipDialog(a);

  // The server only ever gets ciphertext: no region in clear in any request.
  const sent: string[] = [];
  a.on("request", (r) => sent.push(r.postData() ?? ""));
  await setRegion(a);
  expect(sent.join("")).not.toContain("DE-HB");
  await a.goto("/more");
  await expect(vaultCard(a).getByText("Verschlüsselt", { exact: true })).toBeVisible({ timeout: 15_000 });
  await axe(a);

  // A passkey with PRF also carries the vault key.
  await a.goto("/more");
  const passkey = a.locator(".card", { has: a.getByRole("heading", { name: "Passkey", exact: true }) });
  await passkey.getByRole("button", { name: "Passkey einrichten" }).click();
  await expect(passkey.getByRole("status")).toHaveText("Der Passkey ist eingerichtet.");

  // New device 1: personal passphrase alone.
  const n = await (await newDevice(browser, viewport, { baseURL: PASSKEY_URL })).newPage();
  await toRecover(n);
  await n.getByLabel("Deine persönliche Passphrase (6 Wörter)").fill(personal.join(" "));
  await n.getByRole("button", { name: "Anmelden", exact: true }).click();
  await expect(n.getByText("Du und Sam bekommt")).toBeVisible();
  await n.goto("/profile");
  await expect(region(n)).toHaveValue("DE-HB");

  // Browser data cleared on the first device: the passkey alone signs in and opens the vault.
  // (Chromium's virtual authenticator does not carry PRF over to another device; real passkey
  // managers sync it, so the same flow works on a new phone.)
  await a.evaluate(async () => {
    localStorage.clear();
    await new Promise((r) => {
      const req = indexedDB.deleteDatabase("miteinander-solo");
      req.onsuccess = req.onerror = req.onblocked = r;
    });
  });
  await toRecover(a);
  await a.getByRole("button", { name: "Mit Passkey anmelden" }).click();
  await expect(a.getByText("Du und Sam bekommt")).toBeVisible();
  await a.goto("/profile");
  await expect(region(a)).toHaveValue("DE-HB");

});

test("a device without the key shows the vault locked and opens it with the passphrase (M21)", async ({ browser }, info) => {
  test.setTimeout(90_000);
  const viewport = info.project.use.viewport ?? undefined;
  const a = await (await newDevice(browser, viewport, { baseURL: PASSKEY_URL })).newPage();
  const b = await (await newDevice(browser, viewport, { baseURL: PASSKEY_URL })).newPage();
  const { shared, personal } = await createCouple(a, "Alex");
  await joinCouple(b, shared, "Sam", "Alex");
  await skipDialog(a);
  await setRegion(a);

  // A passkey without PRF: sign-in works, the vault stays locked.
  const cdp = await a.context().newCDPSession(a);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  await a.goto("/more");
  const passkey = a.locator(".card", { has: a.getByRole("heading", { name: "Passkey", exact: true }) });
  await passkey.getByRole("button", { name: "Passkey einrichten" }).click();
  await expect(passkey.getByRole("status")).toHaveText("Der Passkey ist eingerichtet.");
  const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });

  const m = await (await newDevice(browser, viewport, { baseURL: PASSKEY_URL })).newPage();
  const cdpM = await m.context().newCDPSession(m);
  await cdpM.send("WebAuthn.enable");
  const devM = await cdpM.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  await cdpM.send("WebAuthn.addCredential", { authenticatorId: devM.authenticatorId, credential: credentials[0]! });
  await toRecover(m);
  await m.getByRole("button", { name: "Mit Passkey anmelden" }).click();
  await expect(m.getByText("Du und Sam bekommt")).toBeVisible();
  await m.goto("/more");
  const card = vaultCard(m);
  await expect(card).toContainText("noch verschlossen", { timeout: 15_000 });
  await card.getByLabel("Deine persönliche Passphrase (6 Wörter)").fill("falsch falsch falsch falsch falsch falsch");
  await card.getByRole("button", { name: "Entsperren" }).click();
  await expect(card.getByRole("alert")).toHaveText("Diese Passphrase passt nicht. Prüfe die Wörter.");
  await card.getByLabel("Deine persönliche Passphrase (6 Wörter)").fill(personal.join(" "));
  await card.getByRole("button", { name: "Entsperren" }).click();
  await expect(card.getByRole("status")).toHaveText("Erledigt. Deine Angaben sind gesichert.");
  await axe(m);
  await m.goto("/profile");
  await expect(region(m)).toHaveValue("DE-HB");
});
