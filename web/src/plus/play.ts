// Google Play Billing inside the Android app (M9, F-52): Digital Goods API for products and
// prices, Payment Request for the purchase. Outside the Android app none of this exists, and the
// web keeps Stripe. The server checks every purchase token with Google before Plus starts.
import type { Plan } from "../couple/api";

const BILLING = "https://play.google.com/billing";
export const PRODUCT: Record<Plan, string> = { month: "plus_month", year: "plus_year", lifetime: "plus_lifetime" };

interface ItemDetails {
  itemId: string;
  price: { currency: string; value: string };
}
interface DigitalGoodsService {
  getDetails(ids: string[]): Promise<ItemDetails[]>;
}
type WithDgs = Window & { getDigitalGoodsService?: (provider: string) => Promise<DigitalGoodsService> };

let service: Promise<DigitalGoodsService | null> | null = null;

/** The Play billing service, only inside the Android app with Play Billing turned on. */
export function playService(): Promise<DigitalGoodsService | null> {
  const w = window as WithDgs;
  if (!w.getDigitalGoodsService || !("PaymentRequest" in window)) return Promise.resolve(null);
  service ??= w.getDigitalGoodsService(BILLING).catch(() => null);
  return service;
}

/** Prices as Play shows them to this person (currency and taxes of their country). */
export async function playPrices(s: DigitalGoodsService): Promise<Partial<Record<Plan, { amount: number; currency: string }>>> {
  const items = await s.getDetails(Object.values(PRODUCT));
  const out: Partial<Record<Plan, { amount: number; currency: string }>> = {};
  for (const [plan, id] of Object.entries(PRODUCT) as [Plan, string][]) {
    const it = items.find((i) => i.itemId === id);
    if (it) out[plan] = { amount: Math.round(Number(it.price.value) * 100), currency: it.price.currency };
  }
  return out;
}

/** Opens Play's own payment sheet; returns the purchase token and a way to close the sheet. */
export async function playBuy(plan: Plan, label: string): Promise<{ token: string; done: (ok: boolean) => Promise<void> }> {
  // Play ignores the total; the request needs one all the same.
  const req = new PaymentRequest([{ supportedMethods: BILLING, data: { sku: PRODUCT[plan] } }], { total: { label, amount: { currency: "EUR", value: "0" } } });
  const res = await req.show();
  const token = (res.details as { purchaseToken?: string }).purchaseToken;
  if (!token) {
    await res.complete("fail");
    throw new Error("no token");
  }
  return { token, done: (ok) => res.complete(ok ? "success" : "fail") };
}

/**
 * Inside the Android app (Trusted Web Activity), whether or not Play Billing is on. The app opens
 * the page with an android-app:// referrer; the answer is kept for this tab only.
 */
export async function inAndroidApp(): Promise<boolean> {
  try {
    if (document.referrer.startsWith("android-app://")) sessionStorage.setItem("mt.androidApp", "1");
    if (sessionStorage.getItem("mt.androidApp") === "1") return true;
  } catch {
    // storage blocked: fall back to the billing check
  }
  return (await playService()) !== null;
}
