// M18e (F-100): the remote quiz. Same round on two devices; the other person's choices only after
// both are done (A-02, also in what the server sends); the result once, then the round is gone.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pairedCouple } from "./helpers";

test.use({ locale: "de-DE" });

const axe = async (page: Page) => {
  await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== "running"));
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const card = (page: Page, title: string | RegExp) => page.locator(".card", { has: page.getByRole("heading", { name: title }) });

/** Plays the whole round, always the option at `pick` (0 or the last one). */
async function play(page: Page, last: boolean) {
  for (let i = 0; i < 10; i++) {
    const options = page.locator(".pref-option input");
    await options.first().waitFor();
    await (last ? options.last() : options.first()).check();
    await page.getByRole("button", { name: i < 9 ? "Weiter" : "Abschicken" }).click();
  }
}

test("two devices, one round: hidden until both are done, then the result once", async ({ browser }) => {
  test.setTimeout(90_000);
  const { a, b } = await pairedCouple(browser);
  // Everything the server sends to B about the quiz, to check A-02 on the wire.
  const seenByB: string[] = [];
  b.on("response", async (r) => {
    if (r.url().includes("/api/quiz/remote")) seenByB.push(await r.text().catch(() => ""));
  });

  await a.goto("/quiz");
  const entry = card(a, "Jede Person am eigenen Gerät");
  await expect(entry).toBeVisible();
  await expect(card(a, "Zusammen an einem Gerät")).toBeVisible();
  await axe(a);
  await entry.getByRole("button", { name: "Runde starten" }).click();
  await expect(a.getByRole("heading", { name: "Eure Fernrunde" })).toBeVisible();
  await axe(a);
  await play(a, true);
  await expect(card(a, "Warten auf Sam")).toBeVisible();
  // A waits on "Heute": a finished round on one side needs no card there.
  await a.goto("/");
  await expect(card(a, "Die Frage des Tages")).toBeVisible();
  await expect(card(a, /Quizrunde|Quiz-Ergebnis/)).toHaveCount(0);

  // B finds the round on "Heute" and plays it.
  await b.goto("/");
  const waiting = card(b, "Eine Quizrunde wartet auf dich");
  await expect(waiting).toBeVisible();
  await waiting.getByRole("button", { name: "Mitspielen" }).click();
  await expect(b).toHaveURL(/\/quiz#fern$/);
  await expect(b.getByRole("heading", { name: "Eure Fernrunde" })).toBeVisible();
  // Before B is done, nothing the server sent holds A's choices.
  expect(seenByB.length).toBeGreaterThan(0);
  for (const body of seenByB) expect(body).not.toMatch(/"partner":\[/);
  await play(b, false);
  await expect(b.getByRole("heading", { name: "Euer Ergebnis" })).toBeVisible();
  await expect(b.getByText("Die Runde wird gelöscht, sobald ihr beide das Ergebnis gesehen habt.")).toBeVisible();
  await axe(b);

  // A gets the result live on "Heute", without reloading.
  const ready = card(a, "Euer Quiz-Ergebnis ist da");
  await expect(ready).toBeVisible();
  await ready.getByRole("button", { name: "Ergebnis ansehen" }).click();
  await expect(a.getByRole("heading", { name: "Euer Ergebnis" })).toBeVisible();
  // Both have seen it: the round is gone, a new one can start.
  await a.goto("/quiz");
  await expect(card(a, "Jede Person am eigenen Gerät").getByRole("button", { name: "Runde starten" })).toBeVisible();
  await b.goto("/");
  await expect(card(b, /Quiz-Ergebnis|Quizrunde/)).toHaveCount(0);
});

test("either person can end the round", async ({ browser }) => {
  test.setTimeout(60_000);
  const { a, b } = await pairedCouple(browser);
  await a.goto("/quiz");
  await card(a, "Jede Person am eigenen Gerät").getByRole("button", { name: "Runde starten" }).click();
  await expect(a.getByRole("heading", { name: "Eure Fernrunde" })).toBeVisible();
  await b.goto("/quiz");
  const waiting = card(b, "Eine Quizrunde wartet auf dich");
  await waiting.getByRole("button", { name: "Runde beenden" }).click();
  await expect(card(b, "Jede Person am eigenen Gerät")).toBeVisible();
  await a.goto("/quiz#fern");
  await expect(card(a, "Keine offene Runde")).toBeVisible();
});
