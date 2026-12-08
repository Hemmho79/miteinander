// M9: Google Play Billing inside the Android app (F-52) with the Play stand-in (MT_PLAY=fake).
// The page gets a stand-in for the Digital Goods API and Play's payment sheet, as in the app.
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pairedCouple } from "./helpers";

test.use({ locale: "de-DE", reducedMotion: "reduce", baseURL: "http://127.0.0.1:3199" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "desktop" && info.project.name !== "phone", "logic tested on two sizes"));

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
};

/** Stand-in for the Android app: Digital Goods API with prices, Play's sheet hands out a token. */
async function asAndroidApp(p: Page, opts: { cancel?: boolean } = {}) {
  await p.addInitScript((cancel) => {
    const prices: Record<string, string> = { plus_month: "3.99", plus_year: "29.99", plus_lifetime: "49.99" };
    (window as unknown as Record<string, unknown>)["getDigitalGoodsService"] = async () => ({
      getDetails: async (ids: string[]) => ids.map((itemId) => ({ itemId, price: { currency: "EUR", value: prices[itemId] } })),
    });
    class FakeRequest {
      constructor(private methods: { data: { sku: string } }[]) {}
      async show() {
        if (cancel) throw new DOMException("closed", "AbortError");
        const sku = this.methods[0]!.data.sku;
        const r = await fetch("/api/plus/fake-play-token", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("mt.session")}` },
          body: JSON.stringify({ productId: sku }),
        });
        const { purchaseToken } = (await r.json()) as { purchaseToken: string };
        (window as unknown as Record<string, unknown>)["__completed"] = null;
        return { details: { purchaseToken }, complete: async (s: string) => void ((window as unknown as Record<string, unknown>)["__completed"] = s) };
      }
    }
    (window as unknown as Record<string, unknown>)["PaymentRequest"] = FakeRequest;
  }, Boolean(opts.cancel));
  await p.reload();
}

test("in the Android app Plus is bought through Google Play and holds for both, also on the web (F-52)", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await asAndroidApp(a);
  await a.goto("/plus");
  // No Stripe, no email inside the Android app; prices come from Play.
  await expect(a.getByLabel("E-Mail-Adresse für Belege")).toHaveCount(0);
  await expect(a.getByText(/29,99\s€/).first()).toBeVisible();
  await a.getByRole("radio", { name: /Monatlich/ }).check();
  await axe(a);
  await a.getByRole("button", { name: "Weiter zu Google Play" }).click();
  await expect(a.getByRole("button", { name: "Abo kündigen" })).toBeVisible();
  expect(await a.evaluate(() => (window as unknown as Record<string, unknown>)["__completed"])).toBe("success");

  // The other person, in a plain browser, has Plus too.
  await b.goto("/plus");
  await expect(b.getByText("Alex zahlt Plus für euch beide.", { exact: false })).toBeVisible();

  // Cancelling in two clicks; resuming points to the Play Store.
  await a.getByRole("button", { name: "Abo kündigen" }).click();
  await a.getByRole("button", { name: "Ja, kündigen" }).click();
  await expect(a.getByRole("link", { name: "Im Play Store verwalten" })).toBeVisible();
  await axe(a);
});

test("closing Play's sheet buys nothing; the web keeps Stripe", async ({ browser }) => {
  const { a, b } = await pairedCouple(browser);
  await asAndroidApp(a, { cancel: true });
  await a.goto("/plus");
  await a.getByRole("button", { name: "Weiter zu Google Play" }).click();
  await expect(a.getByRole("button", { name: "Weiter zu Google Play" })).toBeEnabled();
  await expect(a.getByRole("button", { name: "Abo kündigen" })).toHaveCount(0);
  await b.goto("/plus");
  await expect(b.getByLabel("E-Mail-Adresse für Belege")).toBeVisible();
  await expect(b.getByRole("button", { name: "Weiter zu Google Play" })).toHaveCount(0);
});
