// M8: Google sign-in (F-08, Prüfpunkt 11) against the stand-in provider (MT_GOOGLE=fake):
// link under "Mehr", opt-in key, sign in on a new device, unlink. Pairing stays invitation-only.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { confirmAge, newDevice, pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  // The fixed tab bar may cover a button at the current scroll position; check from the top.
  await page.evaluate(() => window.scrollTo(0, 0));
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};
const account = () => `acc${Math.random().toString(36).slice(2, 10)}`;

/** The stand-in for Google's page: choose a test account. */
async function fakeGoogle(p: Page, acc: string) {
  await expect(p.getByRole("heading", { name: "Fake Google sign-in (development)" })).toBeVisible();
  await p.getByLabel("Test account").fill(acc);
  await p.getByRole("button", { name: "Continue" }).click();
}

async function toRecover(p: Page) {
  await p.goto("/");
  await confirmAge(p);
  await p.getByRole("button", { name: /Zu zweit beginnen/ }).click();
  await p.getByRole("button", { name: /Auf neuem Gerät anmelden/ }).click();
}

test("link, store the key with consent, sign in on a new device, unlink (F-08)", async ({ browser }) => {
  const { a, personal } = await pairedCouple(browser);
  const acc = account();
  await a.goto("/more");
  const card = a.locator(".card", { has: a.getByRole("heading", { name: "Google-Anmeldung" }) });
  await expect(card.getByText(/erfährt Google deine IP-Adresse/)).toBeVisible();
  await axe(a);
  await card.getByRole("button", { name: "Mit Google verknüpfen" }).click();
  await fakeGoogle(a, acc);
  await expect(a.getByText("Dein Google-Konto ist jetzt verknüpft.")).toBeVisible();
  // The result came behind "#" and is gone from the address bar.
  expect(new URL(a.url()).hash).toBe("");
  await axe(a);
  await a.getByRole("button", { name: "Zurück zu Mehr" }).click();

  // The key: off by default, needs the personal passphrase.
  const escrow = card.getByLabel("Schlüssel für persönliche Daten auf dem Server hinterlegen");
  await expect(escrow).not.toBeChecked();
  await escrow.check();
  await card.getByLabel("Deine persönliche Passphrase (6 Wörter)").fill("one two three four five six");
  await card.getByRole("button", { name: "Schlüssel hinterlegen" }).click();
  await expect(card.getByText("Diese persönliche Passphrase passt nicht.")).toBeVisible();
  await card.getByLabel("Deine persönliche Passphrase (6 Wörter)").fill(personal.join(" "));
  await card.getByRole("button", { name: "Schlüssel hinterlegen" }).click();
  await expect(card.getByText("Der Schlüssel ist hinterlegt.")).toBeVisible();
  await expect(escrow).toBeChecked();
  await axe(a);

  // New device: no passphrases, only Google.
  const c = await (await newDevice(browser)).newPage();
  await toRecover(c);
  await expect(c.getByRole("heading", { name: "Mit Google anmelden" })).toBeVisible();
  await axe(c);
  await c.getByRole("button", { name: "Mit Google anmelden" }).click();
  await fakeGoogle(c, acc);
  await expect(c.getByRole("heading", { level: 1, name: "Heute" })).toBeVisible();
  expect(new URL(c.url()).hash).toBe("");
  const status = await c.evaluate(async () => (await fetch("/api/google/status", { headers: { Authorization: `Bearer ${localStorage.getItem("mt.session")}` } })).json());
  expect(status).toEqual({ available: true, linked: true, escrow: true });

  // Taking the key back, then unlinking.
  await escrow.click();
  await expect(escrow).not.toBeChecked();
  await expect(card.getByText("Der Schlüssel ist hinterlegt.")).toHaveCount(0);
  await card.getByRole("button", { name: "Verknüpfung lösen" }).click();
  await expect(card.getByRole("button", { name: "Mit Google verknüpfen" })).toBeVisible();

  // Unlinked: Google no longer gets anyone in.
  const d = await (await newDevice(browser)).newPage();
  await toRecover(d);
  await d.getByRole("button", { name: "Mit Google anmelden" }).click();
  await fakeGoogle(d, acc);
  await expect(d.getByText(/Mit diesem Google-Konto ist niemand verknüpft/)).toBeVisible();
  await axe(d);
  await d.getByRole("button", { name: "Zum Start" }).click();
  await expect(d.getByRole("heading", { level: 1 })).not.toHaveText("Google-Anmeldung");
});

test("one Google account links one person only; the other person sees nothing of it", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  const acc = account();
  await a.goto("/more");
  await a.getByRole("button", { name: "Mit Google verknüpfen" }).click();
  await fakeGoogle(a, acc);
  await expect(a.getByText("Dein Google-Konto ist jetzt verknüpft.")).toBeVisible();

  await b.goto("/more");
  await expect(b.getByText("Verknüpft", { exact: true })).toHaveCount(0);
  await b.getByRole("button", { name: "Mit Google verknüpfen" }).click();
  await fakeGoogle(b, acc);
  await expect(b.getByText("Dieses Google-Konto ist schon mit einer anderen Person verknüpft.")).toBeVisible();
});
