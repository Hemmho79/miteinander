import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, newDevice, onboard, pairedCouple } from "./helpers";

test.use({ locale: "de-DE" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};
const token = (p: Page) => p.evaluate(() => localStorage.getItem("mt.session"));
const status = (p: Page, t: string | null) =>
  p.evaluate(async (t) => (await fetch("/api/today", { headers: { Authorization: `Bearer ${t}` } })).status, t);

test("unpairing: one person, at once, with the separation notice; everything shared is gone on both devices (F-42, F-90, A-03)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  for (const [p, text] of [
    [a, "Geheimnis von Alex 4T"],
    [b, "Antwort von Sam 8W"],
  ] as const) {
    await p.goto("/question");
    await answerToday(p, text);
  }
  await expect(a.locator(".reveal-grid")).toBeVisible();
  const [ta, tb] = [await token(a), await token(b)];

  await a.goto("/more");
  await a.getByRole("link", { name: "Entkoppeln" }).click();
  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Entkoppeln");
  await expect(a.getByText(/alles entfernt, was eure Beziehung in dieser App unterstützt und aufgebaut hat/)).toBeVisible();
  await expect(a.getByText(/Sam muss nicht zustimmen/)).toBeVisible();
  await axe(a);
  await a.getByRole("button", { name: "Entkoppeln" }).click();
  await expect(a.getByRole("button", { name: "Ja, jetzt entkoppeln" })).toBeFocused();
  await axe(a);
  await a.getByRole("button", { name: "Ja, jetzt entkoppeln" }).click();

  // A: back to "Heute" in solo mode with the notice.
  await expect(a.getByRole("heading", { name: "Ihr seid entkoppelt" })).toBeVisible();
  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Heute");
  // B learns it live, neutrally, without anything about A.
  await expect(b.getByRole("heading", { name: "Die Kopplung besteht nicht mehr" })).toBeVisible();
  await axe(b);
  // Nothing shared is left: both tokens are gone, the look back shows no couple day.
  expect(await status(a, ta)).toBe(401);
  expect(await status(b, tb)).toBe(401);
  for (const p of [a, b]) {
    await p.goto("/review");
    await expect(p.locator("main")).not.toContainText("Geheimnis von Alex 4T");
    await expect(p.locator("main")).not.toContainText("Antwort von Sam 8W");
    await p.goto("/more");
    await expect(p.getByRole("heading", { name: "Euer Paar" })).toHaveCount(0);
  }
});

test("quick separation from the help page: short notice and one confirmation (F-45, F-90)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await a.getByRole("button", { name: "Menü öffnen" }).click();
  await a.getByRole("link", { name: "Hilfe" }).click();
  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Hilfe");
  await expect(a.getByRole("link", { name: /116 016/ })).toHaveAttribute("href", "tel:116016");
  await axe(a);
  const quick = a.locator(".card", { has: a.getByRole("heading", { name: "Schnelltrennung" }) });
  await expect(quick).toContainText("Beendet die Kopplung sofort");
  await quick.getByRole("button", { name: "Sofort entkoppeln" }).click();
  await quick.getByRole("button", { name: "Ja, jetzt entkoppeln" }).click();
  await expect(a.getByRole("heading", { name: "Ihr seid entkoppelt" })).toBeVisible();
  await expect(b.getByRole("heading", { name: "Die Kopplung besteht nicht mehr" })).toBeVisible();
});

test("export contains own content only, as JSON and as print view (F-44)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/question");
  await answerToday(a, "Geheimnis von Alex 4T");
  await b.goto("/question");
  await answerToday(b, "Antwort von Sam 8W");
  await b.goto("/export");
  await axe(b);
  const [download] = await Promise.all([b.waitForEvent("download"), b.getByRole("button", { name: "Als Datei speichern (JSON)" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^miteinander-export-\d{4}-\d{2}-\d{2}\.json$/);
  const text = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  const data = JSON.parse(text) as { couple: { me: { name: string }; answers: { question: string }[] } };
  expect(data.couple.me.name).toBe("Sam");
  expect(data.couple.answers).toHaveLength(1);
  expect(data.couple.answers[0]!.question.length).toBeGreaterThan(5);
  expect(text).not.toContain("Geheimnis von Alex 4T");
  expect(text).not.toContain("Alex");

  // PDF: the print dialog opens with a sheet of own answers.
  await b.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => void ((window as unknown as { printed: number }).printed += 1);
  });
  await b.getByRole("button", { name: "Als PDF speichern" }).click();
  await expect.poll(() => b.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  await expect(b.locator(".print-sheet")).toContainText("deine Inhalte");
  await expect(b.locator(".print-sheet")).not.toContainText("Geheimnis von Alex 4T");
});

test("quick exit leaves for the weather page without a way back; also with Esc three times (F-45, E-03)", async ({ browser }) => {
  const ctx = await newDevice(browser);
  // The weather page is replaced in tests: no call to a third party.
  await ctx.route("https://www.windy.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>Wetter</title><p>Wetter</p>" }));
  const page = await ctx.newPage();
  await onboard(page, "/more");
  await page.goto("/review");
  await page.getByRole("button", { name: /^Verlassen/ }).click();
  await page.waitForURL("https://www.windy.com/");
  await page.goBack();
  await page.waitForURL("https://www.windy.com/");
  await expect(page.locator("body")).toHaveText("Wetter");
  // A new tab opens the app normally.
  const fresh = await ctx.newPage();
  await fresh.goto("/");
  await expect(fresh.getByRole("heading", { level: 1 })).toHaveText("Heute");
  for (let i = 0; i < 3; i++) await fresh.keyboard.press("Escape");
  await fresh.waitForURL("https://www.windy.com/");
});

test("app lock with a PIN: nothing of the app is shown until it is entered (F-41)", async ({ page }) => {
  // As in the other tests: no entry animation while axe measures contrast.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await onboard(page, "/more");
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "App-Sperre" }) });
  await card.getByLabel("Neue PIN").fill("2468");
  await card.getByLabel("PIN wiederholen").fill("2467");
  await card.getByRole("button", { name: "Sperre einschalten" }).click();
  await expect(card.getByRole("alert")).toHaveText("Die beiden PINs sind verschieden.");
  await card.getByLabel("PIN wiederholen").fill("2468");
  await card.getByRole("button", { name: "Sperre einschalten" }).click();
  await expect(card.getByText("Die App-Sperre ist eingeschaltet.")).toBeVisible();
  // The PIN itself is not stored.
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("2468");

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gesperrt");
  await expect(page.getByRole("navigation", { name: "Hauptnavigation" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Verlassen/ })).toBeVisible();
  await axe(page);
  await page.getByLabel("PIN", { exact: true }).fill("1111");
  await page.getByRole("button", { name: "Entsperren" }).click();
  await expect(page.getByRole("alert")).toHaveText("Diese PIN stimmt nicht.");
  await page.getByLabel("PIN", { exact: true }).fill("2468");
  await page.getByRole("button", { name: "Entsperren" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mehr");
});

test("what is shared lists the real data; delete account removes everything on device and server (F-40, F-43)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/profile");
  await a.getByLabel("Spitzname (optional)").fill("Lexi");
  await a.locator(".card", { has: a.getByRole("heading", { name: "Wie heißt du?" }) }).getByRole("button", { name: "Speichern" }).click();
  await a.goto("/shared");
  await expect(a.getByRole("heading", { name: "Das sieht Sam" })).toBeVisible();
  await expect(a.getByText("Dein Spitzname: Lexi")).toBeVisible();
  await expect(a.getByText("Deinen Standort")).toBeVisible();
  await axe(a);

  const ta = await token(a);
  await a.goto("/delete");
  await axe(a);
  await a.getByRole("button", { name: "Konto löschen" }).click();
  await a.getByRole("button", { name: "Ja, alles löschen" }).click();
  // Back to the very start: age confirmation, nothing left on the device.
  await expect(a.getByLabel("Ich bestätige, dass ich 18 Jahre oder älter bin.")).toBeVisible();
  // Left out: the test setup's ritual flag, and the server's content mode (A-12), which the fresh
  // start reads again from /api/health. Neither says anything about the person. Same for the review
  // tool's decisions (M18f, catalogue texts from /api/content/overlay).
  expect(await a.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("mt.") && k !== "mt.ritualSeen" && k !== "mt.content" && k !== "mt.overlay"))).toEqual([]);
  expect(await a.evaluate(() => localStorage.getItem("mt.content"))).toMatch(/^(all|approved)$/);
  expect(await status(a, ta)).toBe(401);
  await expect(b.getByRole("heading", { name: "Die Kopplung besteht nicht mehr" })).toBeVisible();
});
