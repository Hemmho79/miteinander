// Payment provider behind one small interface (F-52). Two implementations:
// - StripePayments: the real Stripe API (test or live keys from secrets.env). Not yet run
//   against Stripe: the keys follow later (open point M6).
// - FakePayments: an in-memory stand-in for development and tests. It never calls a third
//   party and is only active with MT_PAYMENTS=fake.
// Stripe only ever receives the email address for receipts and a random license id: no
// names, no answers, nothing about the relationship (N-02).
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import Stripe from "stripe";

export type Plan = "month" | "year" | "lifetime";
export const PLANS: Plan[] = ["month", "year", "lifetime"];

export interface Price {
  plan: Plan;
  amount: number; // smallest currency unit
  currency: string;
}

export interface Checkout {
  ref: string; // subscription id or payment intent id
  customer: string;
  clientSecret: string;
}

/** What a webhook tells us, already verified and reduced to what the license needs. */
export type PaymentEvent =
  | { kind: "paid"; licenseId: string; ref: string; periodEnd: number | null; cancelAtPeriodEnd?: boolean }
  | { kind: "ended"; ref: string }
  | { kind: "failed"; licenseId: string | null; ref: string }
  | { kind: "gift_paid"; giftId: string; ref: string }
  | { kind: "ignored" };

export interface Payments {
  readonly mode: "stripe" | "fake";
  readonly publishableKey: string | null;
  prices(): Promise<Price[]>;
  checkout(plan: Plan, email: string, licenseId: string): Promise<Checkout>;
  /** M18b: a one-time payment for a gift (the price of a year or of lifetime); no customer is created. */
  giftCheckout(plan: "year" | "lifetime", email: string, giftId: string): Promise<{ ref: string; clientSecret: string }>;
  /** Cancels a subscription at the end of the paid period (or resumes it). */
  setCancelAtPeriodEnd(ref: string, cancel: boolean): Promise<{ periodEnd: number; cancelAtPeriodEnd: boolean }>;
  /** Ends a subscription at once (account deletion, F-43). */
  cancelNow(ref: string): Promise<void>;
  /** Verifies the signature and maps the event. Throws on a bad signature. */
  parseWebhook(raw: Buffer, signature: string | undefined): PaymentEvent;
}

export interface PaymentsConfig {
  mode: "stripe" | "fake" | "off";
  secretKey?: string;
  publishableKey?: string;
  webhookSecret?: string;
  priceIds?: Partial<Record<Plan, string>>;
  /** Display and fake prices in cents. */
  fakePrices?: Record<Plan, number>;
}

export const DEFAULT_PRICES: Record<Plan, number> = { month: 349, year: 2799, lifetime: 4400 };

// ---------- Stripe ----------

export class StripePayments implements Payments {
  readonly mode = "stripe" as const;
  private stripe: Stripe;
  private cached: { at: number; prices: Price[] } | null = null;

  constructor(private cfg: Required<Pick<PaymentsConfig, "secretKey" | "publishableKey" | "webhookSecret">> & { priceIds: Record<Plan, string> }) {
    this.stripe = new Stripe(cfg.secretKey);
  }

  get publishableKey(): string {
    return this.cfg.publishableKey;
  }

  /** Prices come from Stripe itself, so what the app shows is what is charged (F-51). */
  async prices(): Promise<Price[]> {
    if (this.cached && Date.now() - this.cached.at < 10 * 60_000) return this.cached.prices;
    const prices = await Promise.all(
      PLANS.map(async (plan) => {
        const p = await this.stripe.prices.retrieve(this.cfg.priceIds[plan]);
        return { plan, amount: p.unit_amount ?? 0, currency: p.currency };
      }),
    );
    this.cached = { at: Date.now(), prices };
    return prices;
  }

  async checkout(plan: Plan, email: string, licenseId: string): Promise<Checkout> {
    const metadata = { license: licenseId };
    const customer = await this.stripe.customers.create({ email, metadata });
    if (plan === "lifetime") {
      const price = (await this.prices()).find((p) => p.plan === "lifetime")!;
      const pi = await this.stripe.paymentIntents.create({
        amount: price.amount,
        currency: price.currency,
        customer: customer.id,
        receipt_email: email,
        automatic_payment_methods: { enabled: true },
        metadata,
      });
      return { ref: pi.id, customer: customer.id, clientSecret: pi.client_secret ?? "" };
    }
    const sub = await this.stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: this.cfg.priceIds[plan] }],
      payment_behavior: "default_incomplete",
      payment_settings: { save_default_payment_method: "on_subscription" },
      expand: ["latest_invoice.confirmation_secret"],
      metadata,
    });
    const invoice = sub.latest_invoice as Stripe.Invoice | null;
    return { ref: sub.id, customer: customer.id, clientSecret: invoice?.confirmation_secret?.client_secret ?? "" };
  }

  async giftCheckout(plan: "year" | "lifetime", email: string, giftId: string) {
    const price = (await this.prices()).find((p) => p.plan === plan)!;
    const pi = await this.stripe.paymentIntents.create({
      amount: price.amount,
      currency: price.currency,
      receipt_email: email,
      description: plan === "year" ? "miteinander Plus, gift for one year" : "miteinander Plus, gift without end",
      automatic_payment_methods: { enabled: true },
      metadata: { gift: giftId },
    });
    return { ref: pi.id, clientSecret: pi.client_secret ?? "" };
  }

  async setCancelAtPeriodEnd(ref: string, cancel: boolean) {
    const sub = await this.stripe.subscriptions.update(ref, { cancel_at_period_end: cancel });
    return { periodEnd: (sub.items.data[0]?.current_period_end ?? 0) * 1000, cancelAtPeriodEnd: sub.cancel_at_period_end };
  }

  async cancelNow(ref: string): Promise<void> {
    if (ref.startsWith("sub_")) await this.stripe.subscriptions.cancel(ref);
  }

  parseWebhook(raw: Buffer, signature: string | undefined): PaymentEvent {
    const event = this.stripe.webhooks.constructEvent(raw, signature ?? "", this.cfg.webhookSecret);
    const o = event.data.object as unknown as Record<string, unknown>;
    switch (event.type) {
      case "payment_intent.succeeded": {
        const pi = o as unknown as Stripe.PaymentIntent;
        if (pi.metadata?.["gift"]) return { kind: "gift_paid", giftId: pi.metadata["gift"], ref: pi.id };
        // Subscription invoices also create payment intents; only the one-time purchase carries our metadata.
        if (!pi.metadata?.["license"]) return { kind: "ignored" };
        return { kind: "paid", licenseId: pi.metadata["license"], ref: pi.id, periodEnd: null };
      }
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const sub = o as unknown as Stripe.Subscription;
        const periodEnd = (sub.items.data[0]?.current_period_end ?? 0) * 1000;
        if (sub.status === "active" || sub.status === "trialing")
          return { kind: "paid", licenseId: sub.metadata?.["license"] ?? "", ref: sub.id, periodEnd, cancelAtPeriodEnd: sub.cancel_at_period_end };
        if (sub.status === "canceled" || sub.status === "unpaid" || sub.status === "incomplete_expired") return { kind: "ended", ref: sub.id };
        return { kind: "ignored" };
      }
      case "customer.subscription.deleted":
        return { kind: "ended", ref: (o as unknown as Stripe.Subscription).id };
      case "payment_intent.payment_failed": {
        const pi = o as unknown as Stripe.PaymentIntent;
        return { kind: "failed", licenseId: pi.metadata?.["license"] ?? null, ref: pi.id };
      }
      default:
        return { kind: "ignored" };
    }
  }
}

// ---------- fake ----------

interface FakeSub {
  plan: Plan;
  licenseId: string;
  periodEnd: number | null;
  cancelAtPeriodEnd: boolean;
  status: "incomplete" | "active" | "canceled";
}

/** In-memory stand-in with the same lifecycle; webhooks are signed with a local secret. */
export class FakePayments implements Payments {
  readonly mode = "fake" as const;
  readonly publishableKey = null;
  readonly secret = randomBytes(32);
  readonly subs = new Map<string, FakeSub>();
  readonly emails: string[] = [];

  constructor(
    private amounts: Record<Plan, number> = DEFAULT_PRICES,
    private now: () => number = Date.now,
  ) {}

  async prices(): Promise<Price[]> {
    return PLANS.map((plan) => ({ plan, amount: this.amounts[plan], currency: "eur" }));
  }

  async checkout(plan: Plan, email: string, licenseId: string): Promise<Checkout> {
    this.emails.push(email);
    const ref = `${plan === "lifetime" ? "pi" : "sub"}_fake_${randomBytes(6).toString("hex")}`;
    this.subs.set(ref, { plan, licenseId, periodEnd: null, cancelAtPeriodEnd: false, status: "incomplete" });
    return { ref, customer: `cus_fake_${randomBytes(4).toString("hex")}`, clientSecret: `${ref}_secret_fake` };
  }

  readonly gifts = new Map<string, string>(); // ref -> gift id

  async giftCheckout(_plan: "year" | "lifetime", email: string, giftId: string) {
    this.emails.push(email);
    const ref = `pi_fake_gift_${randomBytes(6).toString("hex")}`;
    this.gifts.set(ref, giftId);
    return { ref, clientSecret: `${ref}_secret_fake` };
  }

  /** What Stripe would send after a gift was paid. */
  payGift(ref: string): { body: Buffer; signature: string } {
    const giftId = this.gifts.get(ref);
    if (!giftId) throw new Error("unknown payment");
    return this.sign({ kind: "gift_paid", giftId, ref });
  }

  async setCancelAtPeriodEnd(ref: string, cancel: boolean) {
    const s = this.subs.get(ref);
    if (!s || s.periodEnd === null) throw new Error("no subscription");
    s.cancelAtPeriodEnd = cancel;
    return { periodEnd: s.periodEnd, cancelAtPeriodEnd: cancel };
  }

  async cancelNow(ref: string): Promise<void> {
    const s = this.subs.get(ref);
    if (s) s.status = "canceled";
  }

  /** What Stripe would send after a successful payment, signed like a webhook. */
  pay(ref: string): { body: Buffer; signature: string } {
    const s = this.subs.get(ref);
    if (!s) throw new Error("unknown payment");
    s.status = "active";
    const periodDays = s.plan === "month" ? 30 : 365;
    s.periodEnd = s.plan === "lifetime" ? null : this.now() + periodDays * 86_400_000;
    return this.sign({ kind: "paid", licenseId: s.licenseId, ref, periodEnd: s.periodEnd });
  }

  /** The period ran out without renewal (cancelled at period end). */
  expire(ref: string): { body: Buffer; signature: string } {
    const s = this.subs.get(ref);
    if (s) s.status = "canceled";
    return this.sign({ kind: "ended", ref });
  }

  sign(event: PaymentEvent): { body: Buffer; signature: string } {
    const body = Buffer.from(JSON.stringify(event));
    return { body, signature: createHmac("sha256", this.secret).update(body).digest("hex") };
  }

  parseWebhook(raw: Buffer, signature: string | undefined): PaymentEvent {
    const expected = createHmac("sha256", this.secret).update(raw).digest();
    const given = Buffer.from(signature ?? "", "hex");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error("bad signature");
    return JSON.parse(raw.toString("utf8")) as PaymentEvent;
  }
}

export function createPayments(cfg: PaymentsConfig, now?: () => number): Payments | null {
  if (cfg.mode === "fake") return new FakePayments(cfg.fakePrices ?? DEFAULT_PRICES, now);
  if (cfg.mode === "stripe") {
    const ids = cfg.priceIds ?? {};
    if (!cfg.secretKey || !cfg.publishableKey || !cfg.webhookSecret || !ids.month || !ids.year || !ids.lifetime)
      throw new Error("MT_PAYMENTS=stripe needs MT_STRIPE_SECRET_KEY, MT_STRIPE_PUBLISHABLE_KEY, MT_STRIPE_WEBHOOK_SECRET and three price ids");
    return new StripePayments({
      secretKey: cfg.secretKey,
      publishableKey: cfg.publishableKey,
      webhookSecret: cfg.webhookSecret,
      priceIds: { month: ids.month, year: ids.year, lifetime: ids.lifetime },
    });
  }
  return null;
}
