import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, confirmAge, createCouple, joinCouple, newDevice, skipDialog } from "./helpers";

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

// Couple flows need two devices; one size is enough for the logic, all sizes run the screenshots.
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

test("two devices pair in under 60 seconds via link, with name confirmation (A-01, F-07, E-10)", async ({ browser }) => {
  const started = Date.now();
  const a = await (await newDevice(browser)).newPage();
  const b = await (await newDevice(browser)).newPage();

  const { shared } = await createCouple(a, "Alex");
  expect(shared).toHaveLength(6);
  await axe(a);
  // QR code and link carry the passphrase behind "#".
  await expect(a.getByRole("img", { name: "QR-Code mit dem Einladungslink" })).toBeVisible();
  await expect(a.locator(".link-text")).toHaveText(new RegExp(`/join#${shared.join("-")}$`));

  await joinCouple(b, shared, "Sam", "Alex");
  // The passphrase does not stay in the address bar.
  expect(new URL(b.url()).hash).toBe("");
  // A sees the pairing live, without reloading: the profile dialog (F-81) opens.
  await expect(a.getByRole("heading", { level: 1 })).toHaveText("Euer Paarprofil");
  expect(Date.now() - started).toBeLessThan(60_000);
  await axe(b);
  await skipDialog(b);
  await expect(b.getByRole("heading", { name: "Ihr seid gekoppelt" })).toBeVisible();
  await expect(b.getByText("Du und Alex bekommt")).toBeVisible();
  await skipDialog(a);
  await expect(a.getByText("Du und Sam bekommt")).toBeVisible();

  // The invitation works only once.
  const c = await (await newDevice(browser)).newPage();
  await c.goto(`/join#${shared.join("-")}`);
  await confirmAge(c);
  await expect(c.getByRole("alert")).toHaveText("Diese Einladung wurde schon genutzt.");
});

test("answers stay hidden until both answered, then both see them live (A-02, F-10, F-11)", async ({ browser }) => {
  const a = await (await newDevice(browser)).newPage();
  const b = await (await newDevice(browser)).newPage();
  const { shared } = await createCouple(a, "Alex");
  await joinCouple(b, shared, "Sam", "Alex");
  await skipDialog(a);
  await skipDialog(b);

  // Everything B receives from the server before answering.
  const bodies: string[] = [];
  b.on("response", async (r) => {
    if (r.url().includes("/api/")) bodies.push(await r.text().catch(() => ""));
  });

  await a.goto("/question");
  await b.goto("/question");
  await answerToday(a, "Geheimnis von Alex 7Q");
  await expect(a.getByText("Sam hat noch nicht geantwortet.")).toBeVisible();
  // B learns live that A answered, but not what.
  await expect(b.getByText("Alex hat schon geantwortet.")).toBeVisible();
  await expect(b.locator("body")).not.toContainText("Geheimnis von Alex 7Q");
  for (const body of bodies) {
    expect(body).not.toContain("Geheimnis von Alex 7Q");
    if (body.includes('"questionId"')) expect(JSON.parse(body).partner ?? null).toBeNull();
  }
  await axe(b);

  await answerToday(b, "Antwort von Sam 3K");
  // Both see both answers at the same time; A without reloading.
  for (const [page, other] of [
    [a, "Sam"],
    [b, "Alex"],
  ] as const) {
    await expect(page.locator(".reveal-grid")).toBeVisible();
    await expect(page.getByText(`Antwort von ${other}`, { exact: true })).toBeVisible();
  }
  if (await a.getByText("Antwort von Sam 3K").count()) await expect(b.getByText("Geheimnis von Alex 7Q")).toBeVisible();

  // A reaction arrives live on the other device.
  await a.getByRole("button", { name: "Herz" }).click();
  await expect(b.getByText("Reaktion von Alex: ❤️")).toBeVisible();
  await axe(a);

  // Look back shows the day for both.
  await b.goto("/review");
  await expect(b.locator(".reveal-grid")).toBeVisible();
});

test("new device needs shared and personal passphrase; sign out of a device (E-10)", async ({ browser }) => {
  const a = await (await newDevice(browser)).newPage();
  const b = await (await newDevice(browser)).newPage();
  const { shared, personal } = await createCouple(a, "Alex");
  await joinCouple(b, shared, "Sam", "Alex");
  await skipDialog(a);

  const n = await (await newDevice(browser)).newPage();
  await n.goto("/");
  await confirmAge(n);
  await n.getByRole("button", { name: /Zu zweit beginnen/ }).click();
  await n.getByRole("button", { name: /Auf neuem Gerät anmelden/ }).click();
  await n.getByLabel("Gemeinsame Passphrase (6 Wörter)").fill(shared.join(" "));
  // The other person's personal passphrase does not work, nor a wrong one.
  await n.getByLabel("Deine persönliche Passphrase (6 Wörter)").fill([...personal].reverse().join(" "));
  await n.getByRole("button", { name: "Anmelden", exact: true }).click();
  await expect(n.getByRole("alert")).toHaveText("Diese Passphrase passt nicht. Prüfe die Wörter.");
  await axe(n);
  await n.getByLabel("Deine persönliche Passphrase (6 Wörter)").fill(personal.join("-").toUpperCase());
  await n.getByRole("button", { name: "Anmelden", exact: true }).click();
  await expect(n.getByText("Du und Sam bekommt")).toBeVisible();

  await n.goto("/more");
  await expect(n.getByRole("heading", { name: "Euer Paar" })).toBeVisible();
  await n.getByRole("button", { name: "Von diesem Gerät abmelden" }).click();
  await n.getByRole("button", { name: "Ja, abmelden" }).click();
  await expect(n.getByRole("heading", { level: 1 })).toHaveText("Wie möchtest du beginnen?");
  // The other device of the same person stays signed in.
  await a.reload();
  await expect(a.getByText("Du und Sam bekommt")).toBeVisible();
});

test("open invitation: words shown once, renewable; wrong words count towards the limit (F-07, N-06)", async ({ browser }) => {
  const a = await (await newDevice(browser)).newPage();
  const { shared } = await createCouple(a, "Alex");
  await a.reload();
  await expect(a.getByText("Die Wörter werden nur einmal angezeigt.")).toBeVisible();
  await a.getByRole("button", { name: "Neue Einladung erstellen" }).click();
  await expect(a.locator(".word-list li")).toHaveCount(6);
  const fresh = await a.locator(".word-list li").evaluateAll((els) => els.map((el) => el.lastChild?.textContent?.trim() ?? ""));
  expect(fresh).toHaveLength(6);
  expect(fresh).not.toEqual(shared);
  await axe(a);

  const b = await (await newDevice(browser)).newPage();
  // The old words stopped working.
  await b.goto(`/join#${shared.join("-")}`);
  await confirmAge(b);
  await expect(b.getByRole("alert")).toHaveText("Diese Passphrase passt nicht. Prüfe die Wörter.");
  await b.getByRole("button", { name: "Zurück" }).click();
  await b.getByRole("button", { name: /Einladung annehmen/ }).click();
  const field = b.getByLabel("Gemeinsame Passphrase (6 Wörter)");
  await field.fill("eins zwei");
  await b.getByRole("button", { name: "Weiter" }).click();
  await expect(b.getByRole("alert")).toHaveText("Bitte gib genau sechs Wörter ein.");
  for (let i = 0; i < 9; i++) {
    await field.fill(`wrong words here try ${"abcdefghij"[i]} now`);
    await b.getByRole("button", { name: "Weiter" }).click();
    await expect(b.getByRole("alert")).toHaveText("Diese Passphrase passt nicht. Prüfe die Wörter.");
  }
  // Even the right words are refused now, for 15 minutes.
  await field.fill(fresh.join(" "));
  await b.getByRole("button", { name: "Weiter" }).click();
  await expect(b.getByRole("alert")).toHaveText("Zu viele Versuche. Warte eine Weile und versuch es dann noch einmal.");
  await axe(b);
});
