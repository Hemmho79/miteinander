// Google Play Billing for the Android app (F-52, Entscheidung M9-B). The app buys inside the
// Trusted Web Activity (Digital Goods API + Payment Request); the server checks every purchase
// token with the Google Play Developer API, acknowledges it and keeps the license, which then
// holds on the web too. "fake" stands in for Play in development and tests.
// Privacy: Google sees the purchase in the Play account anyway; the server stores only the
// purchase token (needed for later checks), nothing about the Google account. Nothing logs.
import { createSign, randomBytes } from "node:crypto";
import type { Plan } from "./payments.js";

export type PlayMode = "off" | "fake" | "google";

/** Product ids in the Play Console. */
export const PLAY_PRODUCTS: Record<string, Plan> = { plus_month: "month", plus_year: "year", plus_lifetime: "lifetime" };

export interface PlayPurchase {
  /** End of the paid period; null for the lifetime product. */
  periodEnd: number | null;
  autoRenewing: boolean;
  acknowledged: boolean;
}

export interface PlayVerifier {
  readonly mode: "fake" | "google";
  /** null: not a valid, paid purchase of this product. */
  verify(productId: string, token: string): Promise<PlayPurchase | null>;
  acknowledge(productId: string, token: string): Promise<void>;
  /** Ends renewal; the paid period stays. */
  cancel(productId: string, token: string): Promise<void>;
}

export interface PlayConfig {
  mode: PlayMode;
  packageName?: string;
  /** Service account key (JSON) with access to the Play Developer API. */
  serviceAccount?: { client_email: string; private_key: string };
}

const API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";
const DAY = 86_400_000;

export class GooglePlay implements PlayVerifier {
  readonly mode = "google" as const;
  private token: { value: string; until: number } | null = null;

  constructor(
    private pkg: string,
    private account: { client_email: string; private_key: string },
    private now: () => number,
  ) {}

  /** OAuth 2.0 access token for the service account (JWT bearer grant, RS256). */
  private async accessToken(): Promise<string> {
    if (this.token && this.token.until > this.now() + 60_000) return this.token.value;
    const iat = Math.floor(this.now() / 1000);
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const unsigned = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({
      iss: this.account.client_email,
      scope: "https://www.googleapis.com/auth/androidpublisher",
      aud: "https://oauth2.googleapis.com/token",
      iat,
      exp: iat + 3600,
    })}`;
    const sig = createSign("RSA-SHA256").update(unsigned).sign(this.account.private_key).toString("base64url");
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error("play auth");
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: body.access_token, until: this.now() + body.expires_in * 1000 };
    return body.access_token;
  }

  private async call(method: "GET" | "POST", path: string): Promise<Response> {
    return fetch(`${API}/${encodeURIComponent(this.pkg)}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${await this.accessToken()}` },
      signal: AbortSignal.timeout(10_000),
    });
  }

  async verify(productId: string, token: string): Promise<PlayPurchase | null> {
    const plan = PLAY_PRODUCTS[productId];
    if (!plan) return null;
    if (plan === "lifetime") {
      const res = await this.call("GET", `purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(token)}`);
      if (!res.ok) return null;
      const p = (await res.json()) as { purchaseState?: number; acknowledgementState?: number };
      return p.purchaseState === 0 ? { periodEnd: null, autoRenewing: false, acknowledged: p.acknowledgementState === 1 } : null;
    }
    const res = await this.call("GET", `purchases/subscriptionsv2/tokens/${encodeURIComponent(token)}`);
    if (!res.ok) return null;
    const s = (await res.json()) as {
      subscriptionState?: string;
      acknowledgementState?: string;
      lineItems?: { productId: string; expiryTime?: string; autoRenewingPlan?: { autoRenewEnabled?: boolean } }[];
    };
    const item = s.lineItems?.find((l) => l.productId === productId);
    const valid = ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"].includes(s.subscriptionState ?? "");
    const end = item?.expiryTime ? Date.parse(item.expiryTime) : NaN;
    if (!item || !valid || !(end > this.now())) return null;
    return { periodEnd: end, autoRenewing: Boolean(item.autoRenewingPlan?.autoRenewEnabled), acknowledged: s.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED" };
  }

  async acknowledge(productId: string, token: string): Promise<void> {
    const kind = PLAY_PRODUCTS[productId] === "lifetime" ? "products" : "subscriptions";
    const res = await this.call("POST", `purchases/${kind}/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(token)}:acknowledge`);
    if (!res.ok) throw new Error("play acknowledge");
  }

  async cancel(productId: string, token: string): Promise<void> {
    const res = await this.call("POST", `purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(token)}:cancel`);
    if (!res.ok) throw new Error("play cancel");
  }
}

/** Stand-in for Play: tokens "fake-play.<product>.<random>" are paid purchases. */
export class FakePlay implements PlayVerifier {
  readonly mode = "fake" as const;
  private state = new Map<string, PlayPurchase>();
  constructor(private now: () => number) {}

  /** What the Play billing sheet hands the app after paying. */
  static token(productId: string): string {
    return `fake-play.${productId}.${randomBytes(12).toString("base64url")}`;
  }

  async verify(productId: string, token: string): Promise<PlayPurchase | null> {
    const plan = PLAY_PRODUCTS[productId];
    if (!plan || !token.startsWith(`fake-play.${productId}.`)) return null;
    let p = this.state.get(token);
    if (!p) {
      p = { periodEnd: plan === "lifetime" ? null : this.now() + (plan === "month" ? 30 : 365) * DAY, autoRenewing: plan !== "lifetime", acknowledged: false };
      this.state.set(token, p);
    }
    if (p.periodEnd !== null && p.periodEnd <= this.now()) return null;
    return { ...p };
  }

  async acknowledge(_productId: string, token: string): Promise<void> {
    const p = this.state.get(token);
    if (p) p.acknowledged = true;
  }

  async cancel(_productId: string, token: string): Promise<void> {
    const p = this.state.get(token);
    if (p) p.autoRenewing = false;
  }

  /** Tests: the subscription renewed (or not) at Play. */
  renew(token: string, periodEnd: number): void {
    const p = this.state.get(token);
    if (p) p.periodEnd = periodEnd;
  }
}

export function createPlay(cfg: PlayConfig, now: () => number = Date.now): PlayVerifier | null {
  if (cfg.mode === "fake") return new FakePlay(now);
  if (cfg.mode === "google") {
    if (!cfg.packageName || !cfg.serviceAccount) throw new Error("MT_PLAY=google needs MT_ANDROID_PACKAGE and MT_PLAY_SERVICE_ACCOUNT");
    return new GooglePlay(cfg.packageName, cfg.serviceAccount, now);
  }
  return null;
}
