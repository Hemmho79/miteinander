// M27: wish lists (F-104). The other person reserves covertly; the own list never shows it, not
// even after a reload. Gift ideas stay on the device and never reach the server in readable form.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce" });

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

test("wish list: covert reservation, private gift ideas", async ({ browser }, info) => {
  const { a, b } = await pairedCouple(browser);
  await a.goto("/more");
  await a.getByRole("link", { name: "Wunschliste öffnen" }).click();
  const mine = a.locator(".card", { has: a.getByRole("heading", { name: "Meine Wünsche" }) });
  await mine.getByLabel("Was wünschst du dir?").fill("Kletterkurs");
  await mine.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(mine.getByText("Kletterkurs")).toBeVisible();

  await b.goto("/wuensche");
  await b.getByRole("button", { name: "„Kletterkurs“ reservieren" }).click();
  await expect(b.getByText("Von dir reserviert")).toBeVisible();
  if (info.project.name === "phone" || info.project.name === "desktop") await axe(b);

  // Gift idea: only on Sam's device; the network never carries it in readable form.
  const sent: string[] = [];
  b.on("request", (r) => sent.push(r.postData() ?? ""));
  const gifts = b.locator(".card", { has: b.getByRole("heading", { name: "Meine Geschenkideen für Alex" }) });
  await gifts.getByLabel("Idee").fill("Konzertkarten-geheim");
  await gifts.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(gifts.getByText("Konzertkarten-geheim")).toBeVisible();
  await expect(gifts.getByLabel("Idee")).toHaveValue("");
  await b.reload();
  await expect(b.getByText("Konzertkarten-geheim")).toBeVisible();
  await expect(b.getByText("Von dir reserviert")).toBeVisible();
  expect(sent.join("\n")).not.toContain("Konzertkarten-geheim");
  expect(await b.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Alex: the own list shows nothing of the reservation, also after a reload and in the response.
  const res = a.waitForResponse((r) => r.url().endsWith("/api/wishes") && r.request().method() === "GET");
  await a.reload();
  expect(await (await res).text()).not.toContain("reserv");
  await expect(a.getByText("Kletterkurs")).toBeVisible();
  await expect(a.getByText("Von dir reserviert")).toHaveCount(0);
  await expect(a.getByRole("button", { name: /Reservierung/ })).toHaveCount(0);
  await expect(a.getByText("Konzertkarten-geheim")).toHaveCount(0);

  // Alex removes the wish; it disappears for Sam live.
  await a.getByRole("button", { name: "„Kletterkurs“ entfernen" }).click();
  await expect(b.getByText("Kletterkurs")).toHaveCount(0);
});
