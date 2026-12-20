// M27: important days (F-104). Each person sets only their own birthday; a proposed day applies
// once the other person agrees (F-82); either person removes it for both.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

test("important days: own birthday, a proposed day applies once the other agrees", async ({ browser }, info) => {
  const { a, b } = await pairedCouple(browser);
  const tomorrow = new Date(Date.now() + 86_400_000);
  const inFive = new Date(Date.now() + 5 * 86_400_000);

  await a.goto("/tage");
  await expect(a.getByRole("heading", { name: "Wichtige Tage", level: 2 })).toBeVisible();
  const mine = a.locator(".card", { has: a.getByRole("heading", { name: "Mein Geburtstag" }) });
  await mine.getByLabel("Datum").fill(`1990-${iso(tomorrow).slice(5)}`);
  await mine.getByLabel("Ohne Jahr speichern").check();
  await mine.getByRole("button", { name: "Speichern" }).click();
  await expect(mine.getByRole("status")).toHaveText("Gespeichert.");

  const propose = a.locator(".card", { has: a.getByRole("heading", { name: "Tag vorschlagen" }) });
  await propose.getByRole("button", { name: "Vorschlagen" }).click();
  await expect(propose.getByRole("alert")).toHaveText("Bitte Titel und Datum angeben.");
  await propose.getByLabel("Wofür steht der Tag?").fill("Kennenlerntag");
  await propose.getByLabel("Datum").fill(`2019-${iso(inFive).slice(5)}`);
  await propose.getByRole("button", { name: "Vorschlagen" }).click();
  await expect(a.getByText("wartet auf Zustimmung von Sam")).toBeVisible();

  // Sam: Alex's birthday tomorrow and the waiting proposal on "Heute"; the day does not count yet.
  await b.goto("/");
  const today = b.locator(".card", { has: b.getByRole("heading", { name: "Wichtige Tage" }) });
  await expect(today.getByText("Geburtstag von Alex")).toBeVisible();
  await expect(today.getByText("morgen", { exact: false })).toBeVisible();
  await expect(today.getByText("Kennenlerntag")).toHaveCount(0);
  await expect(today.getByText("1 Tag wartet auf deine Zustimmung.")).toBeVisible();
  // The day reminder's text lies on Sam's device only, ready for a push without payload.
  await expect
    .poll(() =>
      b.evaluate(async () => {
        const r = await (await caches.open("mt-push")).match("/push-days");
        return r ? ((await r.json()) as { on: string; title: string; body: string }[]) : [];
      }),
    )
    .toContainEqual({ on: iso(new Date()), title: "Geburtstag von Alex", body: "Morgen ist es so weit." });
  await today.getByRole("link", { name: "Tage ansehen" }).click();
  if (info.project.name === "phone" || info.project.name === "desktop") await axe(b);
  await b.getByRole("button", { name: "„Kennenlerntag“ zustimmen" }).click();
  await expect(b.getByText("Kennenlerntag", { exact: true }).first()).toBeVisible();
  await expect(b.getByText(`${inFive.getFullYear() - 2019}. Mal`, { exact: false })).toBeVisible();
  expect(await b.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Alex sees it under "Eure Tage" live; Sam removes it for both.
  await expect(a.getByRole("heading", { name: "Eure Tage" })).toBeVisible();
  await b.getByRole("button", { name: "„Kennenlerntag“ für euch beide entfernen" }).click();
  await expect(a.getByRole("heading", { name: "Eure Tage" })).toHaveCount(0);
});
