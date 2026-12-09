// M18d (F-94): seasonal packs. Chosen together (F-82), offered on Today around the season,
// a quiet line above the question, and a card to catch up an open seasonal day.
// The server has no test clock: the in-season flow runs only in a season; the catch-up rules
// themselves are covered with a fixed clock in server/src/seasons.test.ts.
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

function inAdvent(d = new Date()): number | null {
  return d.getMonth() === 11 && d.getDate() <= 24 ? d.getDate() : null;
}

test("both choose the seasonal packs in the settings; either can end them", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/profile");
  const ca = card(a, "Saisonale Pakete");
  await ca.getByLabel(/Valentinswoche/).check();
  await ca.getByRole("button", { name: "Vorschlagen" }).click();
  await expect(ca.getByText(/wartet auf die Zustimmung von Sam/)).toBeVisible();

  await b.goto("/profile");
  const cb = card(b, "Saisonale Pakete");
  await expect(cb.getByText(/Alex schlägt vor: „Valentinswoche“/)).toBeVisible();
  await axe(b);
  await cb.getByRole("button", { name: "Zustimmen" }).click();
  await expect(cb.getByText("Valentinswoche").first()).toBeVisible();
  await a.reload();
  await expect(card(a, "Saisonale Pakete").getByText("Gilt für euch beide")).toBeVisible();
});

test("in Advent: Today offers the calendar, the other person agrees there, the question shows its door", async ({ browser }) => {
  const day = inAdvent();
  test.skip(day === null, "runs only from 1 to 24 December (no test clock on the server)");
  const { a, b } = await pairedCouple(browser);
  await a.goto("/");
  const offer = card(a, "Ein Adventskalender für euch zwei?");
  await expect(offer).toBeVisible();
  await axe(a);
  await offer.getByRole("button", { name: "Adventskalender vorschlagen" }).click();
  await expect(offer.getByText(/wartet auf die Zustimmung von Sam/)).toBeVisible();

  await b.goto("/");
  const offerB = card(b, "Ein Adventskalender für euch zwei?");
  await offerB.getByRole("button", { name: "Zustimmen" }).click();
  await expect(b.getByText(`Adventskalender, Türchen ${day}`)).toBeVisible();
  await expect(card(b, "Ein Adventskalender für euch zwei?")).toHaveCount(0);
  await b.goto("/question");
  await expect(b.getByText(`Adventskalender, Türchen ${day}`)).toBeVisible();
  await axe(b);
});

test("the catch-up card answers the open day and then says where it goes", async ({ browser }) => {
  const { b } = await pairedCouple(browser);
  // The server decides what is open; here its answer is given, so the card is tested any day.
  const open = { date: "2026-12-04", questionId: "adv0004", variant: "a", season: { name: "advent", day: 4 } };
  let sent: unknown = null;
  await b.route("**/api/today", async (route) => {
    const res = await route.fetch();
    const json = (await res.json()) as Record<string, unknown>;
    await route.fulfill({ response: res, json: { ...json, catchUp: sent ? null : open } });
  });
  await b.route("**/api/catchup/answer", async (route) => {
    sent = route.request().postDataJSON();
    const res = await b.request.get("/api/today", { headers: route.request().headers() });
    await route.fulfill({ status: 200, json: { ...(await res.json()), catchUp: null } });
  });
  await b.goto("/");
  const c = card(b, "Noch offen: Türchen 4");
  await expect(c).toBeVisible();
  await expect(c.getByText(/bleibt für dich bis/)).toBeVisible();
  await axe(b);
  const text = c.locator("textarea");
  if (await text.count()) await text.fill("Nachgeholt 4D");
  else await c.locator(".option").first().click();
  await c.getByRole("button", { name: "Antwort speichern" }).click();
  await expect(card(b, "Nachgeholt")).toBeVisible();
  expect(sent).toMatchObject({ date: "2026-12-04" });
});
