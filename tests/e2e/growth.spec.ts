// M18a (F-94): first question as invitation, public bridge day calculator, couple quiz.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, confirmAge, createCouple, newDevice, skipDialog } from "./helpers";

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

test("the invited person answers the first question before joining; it stays hidden until both answered (F-94, A-02)", async ({ browser }) => {
  const a = await (await newDevice(browser)).newPage();
  const b = await (await newDevice(browser)).newPage();
  const { shared } = await createCouple(a, "Alex");

  // Everything B sends before pairing, and everything A receives.
  const sent: string[] = [];
  b.on("request", (r) => {
    if (r.url().includes("/api/")) sent.push(`${r.url()} ${r.postData() ?? ""}`);
  });
  const received: string[] = [];
  a.on("response", async (r) => {
    if (r.url().includes("/api/")) received.push(await r.text().catch(() => ""));
  });

  await b.goto(`/join#${shared.join("-")}`);
  await confirmAge(b);
  await expect(b.getByRole("heading", { level: 1 })).toHaveText("Du koppelst dich mit Alex");
  await expect(b.getByRole("heading", { name: "Die Frage von heute" })).toBeVisible();
  await axe(b);
  await answerToday(b, "Erste Antwort von Sam 5Z");
  await expect(b.getByText("Deine Antwort ist bereit.")).toBeVisible();
  await axe(b);
  // Until the join, the answer stays on the device.
  expect(sent.join("\n")).not.toContain("5Z");
  expect(sent.join("\n")).not.toContain('"value"');
  await b.getByLabel("Dein Name").fill("Sam");
  await b.getByRole("button", { name: "Koppeln" }).click();
  await expect(b.getByRole("heading", { level: 1 })).toHaveText("Deine persönliche Passphrase", { timeout: 15_000 });
  // The answer (text or choice) leaves the device only with the join.
  expect(sent.filter((s) => s.includes('"first"')).map((s) => s.split(" ")[0]!.replace(/^https?:\/\/[^/]+/, ""))).toEqual(["/api/pair/join"]);
  await b.getByLabel("Ich habe meine persönliche Passphrase notiert.").check();
  await b.getByRole("button", { name: "Weiter" }).click();
  await skipDialog(b);
  await skipDialog(a);

  await a.goto("/question");
  await b.goto("/question");
  await expect(a.getByText("Sam hat schon geantwortet.")).toBeVisible();
  await expect(a.locator("body")).not.toContainText("5Z");
  await expect(b.getByText("Alex hat noch nicht geantwortet.")).toBeVisible();
  for (const body of received) expect(body).not.toContain("5Z");

  await answerToday(a, "Antwort von Alex 8W");
  for (const page of [a, b]) await expect(page.locator(".reveal-grid")).toBeVisible();
});

test("an invitation without an answer works as before; a discarded answer is not sent", async ({ browser }) => {
  const a = await (await newDevice(browser)).newPage();
  const b = await (await newDevice(browser)).newPage();
  const { shared } = await createCouple(a, "Alex");
  const sent: string[] = [];
  b.on("request", (r) => {
    if (r.url().includes("/api/")) sent.push(r.postData() ?? "");
  });
  await b.goto(`/join#${shared.join("-")}`);
  await confirmAge(b);
  await answerToday(b, "Verworfen 2R");
  await b.getByRole("button", { name: "Antwort verwerfen" }).click();
  await expect(b.getByRole("button", { name: "Antwort speichern" })).toBeVisible();
  await b.getByLabel("Dein Name").fill("Sam");
  await b.getByRole("button", { name: "Koppeln" }).click();
  await expect(b.getByRole("heading", { level: 1 })).toHaveText("Deine persönliche Passphrase", { timeout: 15_000 });
  expect(sent.join("\n")).not.toContain("2R");
  expect(sent.join("\n")).not.toContain('"first"');
});

test("public bridge day calculator: no account, nothing stored, works before the start (F-94)", async ({ browser }) => {
  const page = await (await newDevice(browser)).newPage();
  const hosts = new Set<string>();
  page.on("request", (r) => hosts.add(new URL(r.url()).host));
  await page.goto("/");
  await page.getByRole("link", { name: "Brückentage-Rechner" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Brückentage-Rechner");
  await expect(page.getByRole("navigation", { name: "Hauptnavigation" })).toHaveCount(0);
  const year = String(new Date().getFullYear() + 1);
  await page.getByLabel("Region").selectOption("DE-BY");
  await page.getByRole("radio", { name: year }).click();
  await expect(page.getByRole("heading", { name: `Brückentage ${year} · Bayern` })).toBeVisible();
  await expect(page.locator(".bridge").first()).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Vorschläge" })).toBeVisible();
  await axe(page);
  // Nothing is kept: no storage entries, and after a reload the default region is back.
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /region|bridge|brueck/i.test(k)))).toEqual([]);
  await page.reload();
  await expect(page.getByLabel("Region")).toHaveValue("DE");
  expect([...hosts].every((h) => h.startsWith("127.0.0.1") || h.startsWith("localhost"))).toBe(true);
  await page.getByRole("link", { name: "miteinander ausprobieren" }).click();
  await expect(page.getByLabel("Ich bestätige, dass ich 18 Jahre oder älter bin.")).toBeVisible();
});

test("couple quiz: two turns at one device, result without ranking, gone after reload (F-94)", async ({ browser }) => {
  const page = await (await newDevice(browser)).newPage();
  await page.goto("/quiz");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Paar-Quiz");
  await page.getByRole("button", { name: "Quiz starten" }).click();
  await expect(page.getByRole("alert")).toHaveText("Bitte bestätigt zuerst euer Alter.");
  await page.getByLabel("Name von Person 1 (freiwillig)").fill("Kim");
  await page.getByLabel("Name von Person 2 (freiwillig)").fill("Noa");
  await page.getByLabel("Wir bestätigen, dass wir beide 18 Jahre oder älter sind.").check();
  await axe(page);
  await page.getByRole("button", { name: "Quiz starten" }).click();

  let facts = 0;
  const answer = async (person: string, choice: (i: number) => number) => {
    for (let i = 0; i < 10; i++) {
      await expect(page.getByRole("heading", { name: `${person} ist dran` })).toBeVisible();
      await expect(page.getByText(`Frage ${i + 1} von 10`)).toBeVisible();
      facts += await page.getByText("Kurioser Fakt: Ratet mal!").count();
      // "Which of you" questions offer the two names.
      if (/^Wer von euch/.test((await page.locator(".question-hero").textContent()) ?? "")) {
        await expect(page.locator(".pref-option")).toHaveText(["Kim", "Noa"]);
      }
      if (i === 0) await axe(page);
      await page.locator(".pref-option input").nth(choice(i)).check();
      await page.getByRole("button", { name: i < 9 ? "Weiter" : "Fertig" }).click();
    }
  };
  await answer("Kim", () => 0);
  await expect(page.getByText("Gib das Gerät jetzt an Noa weiter.")).toBeVisible();
  await axe(page);
  await page.getByRole("button", { name: "Noa ist bereit" }).click();
  // Noa starts without Kim's choice preselected.
  await expect(page.locator(".pref-option.is-checked")).toHaveCount(0);
  await answer("Noa", (i) => (i < 4 ? 0 : 1));
  await expect(page.getByText("Bei 4 von 10 Fragen habt ihr gleich gewählt.")).toBeVisible();
  await expect(page.locator(".quiz-item.is-same")).toHaveCount(4);
  // Three curious facts per round, each with the answer resolved; no points.
  expect(facts).toBe(6);
  await expect(page.locator(".quiz-fact")).toHaveCount(3);
  for (const f of await page.locator(".quiz-fact").all()) await expect(f).toContainText("Richtig:");
  await axe(page);
  await page.reload();
  await expect(page.getByRole("button", { name: "Quiz starten" })).toBeVisible();
  await expect(page.getByLabel("Name von Person 1 (freiwillig)")).toHaveValue("");
});
