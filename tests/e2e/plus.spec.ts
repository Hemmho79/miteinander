// M6: Plus per couple with the payment stand-in (MT_PAYMENTS=fake). Three servers differ only in
// the trial length (playwright.config.ts): 14 days, 0 days (over at once) and 1 day (reminder).
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { answerToday, pairedCouple } from "./helpers";

const port = 3198;
test.use({ locale: "de-DE" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

test.describe("trial running", () => {
  test.use({ baseURL: `http://127.0.0.1:${port}` });

  test("shared use is free during the trial; the offer shows all prices (F-55, F-51)", async ({ browser }) => {
    const { a } = await pairedCouple(browser);
    await a.goto("/more");
    await a.getByRole("link", { name: "Plus ansehen" }).click();
    await expect(a.getByRole("heading", { level: 1 })).toHaveText("Plus");
    await expect(a.getByText(/in der Testzeit, kostenlos bis/)).toBeVisible();
    await expect(a.getByText(/^3,49\s€ im Monat$/)).toBeVisible();
    await expect(a.getByText(/^27,99\s€ im Jahr$/)).toBeVisible();
    await expect(a.getByText(/^44,00\s€ einmalig$/)).toBeVisible();
    await expect(a.getByText(/bleiben kostenlos/)).toBeVisible();
    await axe(a);
    await a.goto("/question");
    await answerToday(a, "In der Testzeit");
  });
});

test.describe("trial over", () => {
  test.use({ baseURL: `http://127.0.0.1:${port + 1}` });

  test("after the trial answering needs Plus; one person pays for both, cancel and resume in two clicks (F-50, F-52, F-53, A-05)", async ({ browser }) => {
    const { a, b } = await pairedCouple(browser);
    await a.goto("/question");
    await expect(a.getByRole("heading", { name: "Gemeinsam weitermachen mit Plus" })).toBeVisible();
    await expect(a.getByRole("button", { name: "Antwort speichern" })).toHaveCount(0);
    await axe(a);
    // The server refuses too, not only the interface.
    const status = await a.evaluate(async () => {
      const t = localStorage.getItem("mt.session");
      const r = await fetch("/api/today/answer", { method: "PUT", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" }, body: JSON.stringify({ value: "x" }) });
      return r.status;
    });
    expect(status).toBe(402);

    await a.getByRole("link", { name: "Plus ansehen" }).click();
    await expect(a.getByText(/Die Testzeit zu zweit ist vorbei/)).toBeVisible();
    await a.getByRole("radio", { name: /Jährlich/ }).check();
    await expect(a.getByText(/Du zahlst 27,99\s€ jedes Jahr für euch beide/)).toBeVisible();
    await a.getByRole("button", { name: "Weiter zur Zahlung" }).click();
    await expect(a.getByText("Bitte gib eine gültige E-Mail-Adresse ein.")).toBeVisible();
    await a.getByLabel("E-Mail-Adresse für Belege").fill("test@example.org");
    await a.getByRole("button", { name: "Weiter zur Zahlung" }).click();
    await expect(a.getByText("Testmodus", { exact: true })).toBeVisible();
    await axe(a);
    await a.getByRole("button", { name: "Testzahlung ausführen" }).click();
    await expect(a.getByText("Du zahlst Plus für euch beide.")).toBeVisible();
    await expect(a.getByText(/Es verlängert sich am/)).toBeVisible();
    await axe(a);

    // B can answer again and sees who pays, nothing about the payment itself.
    await b.goto("/plus");
    await expect(b.getByText("Alex zahlt Plus für euch beide.")).toBeVisible();
    await expect(b.getByRole("button", { name: "Abo kündigen" })).toHaveCount(0);
    await b.goto("/question");
    await answerToday(b, "Nach dem Kauf");
    await expect(b.getByRole("button", { name: "Antwort speichern" })).toHaveCount(0);

    // A-05: cancel in two clicks, resume in one.
    await a.getByRole("button", { name: "Abo kündigen" }).click();
    await expect(a.getByRole("button", { name: "Ja, kündigen" })).toBeFocused();
    await axe(a);
    await a.getByRole("button", { name: "Ja, kündigen" }).click();
    await expect(a.getByText(/Es ist gekündigt und endet am/)).toBeVisible();
    await a.getByRole("button", { name: "Kündigung zurücknehmen" }).click();
    await expect(a.getByText(/Es verlängert sich am/)).toBeVisible();
  });
});

test.describe("trial ending", () => {
  test.use({ baseURL: `http://127.0.0.1:${port + 2}` });

  test("two days before the end the couple sees a reminder on Heute (F-51)", async ({ browser }) => {
    const { a } = await pairedCouple(browser);
    await a.goto("/");
    await expect(a.getByRole("heading", { name: "Die Testzeit zu zweit endet bald" })).toBeVisible();
    await expect(a.getByText(/Es wird nichts automatisch gebucht/)).toBeVisible();
    await axe(a);
  });
});
