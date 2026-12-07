import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, createCouple, joinCouple, newDevice, onboard, skipDialog } from "./helpers";

test.use({ locale: "de-DE" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => v.id)).toEqual([]);
};

async function record(page: Page, ms = 1500) {
  await page.getByRole("button", { name: /Aufnahme starten|Neu aufnehmen/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Aufnahme läuft" })).toBeVisible();
  await page.waitForTimeout(ms);
  await page.getByRole("button", { name: "Aufnahme beenden" }).click();
  await expect(page.getByRole("button", { name: /Abspielen: deine Sprachnotiz/ })).toBeVisible();
}

test("solo: voice note in addition to the answer, stays on the device (F-11)", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => r.url().includes("/api/") && sent.push(r.url()));
  await onboard(page, "/question");
  await expect(page.getByRole("heading", { name: "Sprachnotiz" })).toBeVisible();
  await record(page);
  await axe(page);
  // Replace and delete.
  await record(page, 800);
  await page.getByRole("button", { name: "Sprachnotiz löschen" }).click();
  await expect(page.getByRole("button", { name: "Aufnahme starten" })).toBeVisible();
  await record(page);
  await page.reload();
  await expect(page.getByRole("button", { name: /Abspielen: deine Sprachnotiz/ })).toBeVisible();

  await answerToday(page);
  await page.getByRole("button", { name: "Gemeinsam aufdecken" }).click();
  await expect(page.getByRole("heading", { name: "Sprachnotiz" })).toHaveCount(0);
  await page.locator(".reveal-grid").getByRole("button", { name: /Abspielen: deine Sprachnotiz/ }).click();
  await expect(page.locator(".reveal-grid audio")).toBeVisible();
  expect(sent.filter((u) => u.includes("voice"))).toEqual([]);
});

test("couple: partner hears the note only after the reveal (F-11, A-02)", async ({ browser }) => {
  const a = await (await newDevice(browser)).newPage();
  const b = await (await newDevice(browser)).newPage();
  const { shared } = await createCouple(a, "Alex");
  await joinCouple(b, shared, "Sam", "Alex");
  await skipDialog(a);
  await skipDialog(b);

  const voiceRequestsB: { url: string; status: number }[] = [];
  b.on("response", (r) => r.url().includes("/api/voice/") && voiceRequestsB.push({ url: r.url(), status: r.status() }));

  await a.goto("/question");
  await record(a);
  await answerToday(a, "Mit Sprachnotiz");
  await b.goto("/question");
  await expect(b.getByText("Alex hat schon geantwortet.")).toBeVisible();
  await expect(b.getByRole("button", { name: /Sprachnotiz von Alex/ })).toHaveCount(0);
  const before = (await (await b.request.get("/api/today", { headers: { authorization: `Bearer ${await b.evaluate(() => localStorage.getItem("mt.session"))}` } })).json()) as {
    partnerVoiceMs: unknown;
    date: string;
  };
  expect(before.partnerVoiceMs).toBeNull();

  await answerToday(b, "Ohne Sprachnotiz");
  const play = b.getByRole("button", { name: /Abspielen: Sprachnotiz von Alex/ });
  await expect(play).toBeVisible();
  await play.click();
  await expect(b.locator(".answer-tile-partner audio")).toBeVisible();
  expect(voiceRequestsB.at(-1)?.status).toBe(200);
  await axe(b);
  // A sees the own note in the reveal too, and can no longer change it.
  await expect(a.locator(".reveal-grid").getByRole("button", { name: /Abspielen: deine Sprachnotiz/ })).toBeVisible();
  await expect(a.getByRole("button", { name: /Aufnahme starten|Neu aufnehmen/ })).toHaveCount(0);
});
