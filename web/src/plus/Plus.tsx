// Plus per couple (M6): status, fair purchase with the price shown first, cancellation in two
// clicks, and the hints around the end of the trial (F-50 to F-55, A-05, A-21).
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton } from "../components/ui";
import { useCouple } from "../couple/CoupleContext";
import { api, ApiFailure, type Plan, type PlusState } from "../couple/api";
import { useCouplePartnerName } from "../couple/ui";
import { PRODUCT as PRODUCT_IDS, playBuy, playPrices, playService } from "./play";
import { normalizeGift } from "../../../server/src/shared/gift";

export function useFormat() {
  const { i18n } = useTranslation();
  const date = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long", year: "numeric" });
  return {
    date: (ms: number) => date.format(new Date(ms)),
    money: (cents: number, currency: string) => new Intl.NumberFormat(i18n.language, { style: "currency", currency: currency.toUpperCase() }).format(cents / 100),
  };
}

/** Shown on "Heute" from 2 days before the end (F-51). */
export function PlusReminder() {
  const { t } = useTranslation();
  const { plus } = useCouple();
  const f = useFormat();
  if (!plus?.reminder || plus.endsAt === null) return null;
  const date = f.date(plus.endsAt);
  return (
    <div className="separation-notice">
      <Card title={plus.reminder === "renewing" ? t("plus.reminder.renewingTitle") : t(`plus.reminder.ending_${plus.via ?? "trial"}`)} icon="⏰">
        <p>{plus.reminder === "renewing" ? t("plus.reminder.renewingBody", { date }) : t("plus.reminder.endingBody", { date })}</p>
        <div className="actions">
          <LinkButton href="/plus" label={t("plus.reminder.open")} secondary />
        </div>
      </Card>
    </div>
  );
}

/** Instead of the answer form once the trial is over (A-21). Reading stays free. */
export function PlusRequired() {
  const { t } = useTranslation();
  const partner = useCouplePartnerName();
  return (
    <Card title={t("plus.required.title")} icon="✨">
      <p>{t("plus.required.body", { name: partner })}</p>
      <div className="actions">
        <LinkButton href="/plus" label={t("plus.required.open")} />
      </div>
      <p className="muted">{t("plus.free")}</p>
    </Card>
  );
}

/** Entry card under "Mehr". */
export function PlusCard() {
  const { t } = useTranslation();
  const { plus } = useCouple();
  if (!plus?.paired) return null;
  return (
    <Card title={t("plus.title")} icon="✨" chip={plus.plus ? t(`plus.chip.${plus.via ?? "trial"}`) : undefined}>
      <StatusLine state={plus} />
      <div className="actions">
        <LinkButton href="/plus" label={t("plus.open")} secondary />
      </div>
    </Card>
  );
}

function StatusLine(props: { state: PlusState }) {
  const { t } = useTranslation();
  const partner = useCouplePartnerName();
  const f = useFormat();
  const s = props.state;
  const date = s.endsAt !== null ? f.date(s.endsAt) : "";
  if (s.via === "trial") return <p>{t("plus.status.trial", { date })}</p>;
  if (s.via === "grace") return <p>{t("plus.status.grace", { date })}</p>;
  if (s.via === "license" && s.license) {
    const gift = s.source === "gift";
    const who = gift
      ? s.license.mine
        ? t("plus.status.giftMine")
        : t("plus.status.giftPartner", { name: partner })
      : s.license.mine
        ? t("plus.status.youPay")
        : t("plus.status.partnerPays", { name: partner });
    const when =
      s.license.plan === "lifetime"
        ? t(gift ? "plus.status.giftLifetime" : "plus.status.lifetime")
        : gift
          ? t("plus.status.giftEnds", { date })
          : s.renews
            ? t("plus.status.renews", { date })
            : t("plus.status.endsOn", { date });
    return (
      <p>
        {who} {when}
      </p>
    );
  }
  return <p>{t("plus.status.none")}</p>;
}

/** Inside the Android app with Play Billing set up: the Play service; elsewhere null (Stripe). */
function usePlay(enabled: boolean) {
  const [service, setService] = useState<Awaited<ReturnType<typeof playService>> | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (!enabled) setService(null);
    else void playService().then((x) => alive && setService(x));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return service;
}

export function PlusPage() {
  const { t } = useTranslation();
  const couple = useCouple();
  const s = couple.plus;
  const play = usePlay(Boolean(s?.play));
  if (!couple.active || !s?.paired) {
    return (
      <div className="grid grid-single">
        <Card title={t("plus.title")} icon="✨">
          <p>{t("plus.notPaired")}</p>
          <p className="muted">{t("plus.free")}</p>
        </Card>
      </div>
    );
  }
  return (
    <div className="grid grid-single">
      <Card title={t("plus.statusTitle")} icon="✨" chip={s.plus ? t(`plus.chip.${s.via ?? "trial"}`) : undefined}>
        <StatusLine state={s} />
        {s.license?.mine && s.license.plan !== "lifetime" && s.source !== "gift" && <CancelBox state={s} />}
        <p className="muted">{t("plus.free")}</p>
      </Card>
      {s.via !== "license" && (play === undefined ? null : play ? <PlayOffer service={play} /> : <Offer state={s} />)}
      {s.via !== "license" && <RedeemCard />}
      {!play && (
        <Card title={t("gift.plusTitle")} icon="💝">
          <p>{t("gift.plusBody")}</p>
          <div className="actions">
            <LinkButton href="/schenken" label={t("gift.plusLink")} secondary />
          </div>
        </Card>
      )}
    </div>
  );
}

/** A-05: "Abo kündigen", then "Ja, kündigen". Undo stays possible until the end. */
function CancelBox(props: { state: PlusState }) {
  const { t } = useTranslation();
  const { setPlus } = useCouple();
  const f = useFormat();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirm) yes.current?.focus();
  }, [confirm]);
  const run = (cancel: boolean) => {
    setBusy(true);
    setError(null);
    api.cancelPlus(cancel).then(
      (p) => {
        setPlus(p);
        setConfirm(false);
        setBusy(false);
      },
      () => {
        setBusy(false);
        setError(t("plus.error"));
      },
    );
  };
  const end = props.state.endsAt !== null ? f.date(props.state.endsAt) : "";
  return (
    <>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {props.state.license?.cancelAtPeriodEnd && props.state.source === "play" ? (
        // Google's API cannot restart a cancelled Play subscription; the Play Store can.
        <>
          <p>{t("plus.playResume")}</p>
          <div className="actions">
            <a className="button-secondary" href="https://play.google.com/store/account/subscriptions" target="_blank" rel="noopener noreferrer">
              {t("plus.playManage")}
            </a>
          </div>
        </>
      ) : props.state.license?.cancelAtPeriodEnd ? (
        <div className="actions">
          <button type="button" className="button-secondary" disabled={busy} onClick={() => run(false)}>
            {t("plus.resume")}
          </button>
        </div>
      ) : !confirm ? (
        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => setConfirm(true)}>
            {t("plus.cancel")}
          </button>
        </div>
      ) : (
        <div className="confirm-box" role="group" aria-label={t("plus.cancel")}>
          <p>{t("plus.cancelConfirmBody", { date: end })}</p>
          <div className="actions">
            <button ref={yes} type="button" className="button-danger" disabled={busy} aria-busy={busy || undefined} onClick={() => run(true)}>
              {t("plus.cancelConfirm")}
            </button>
            <button type="button" className="button-secondary" onClick={() => setConfirm(false)}>
              {t("plus.keep")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function Offer(props: { state: PlusState }) {
  const { t } = useTranslation();
  const { setPlus } = useCouple();
  const f = useFormat();
  const offer = props.state.offer;
  const [plan, setPlan] = useState<Plan>("year");
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<{ clientSecret: string; ref: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!offer) {
    return (
      <Card title={t("plus.offerTitle")} icon="🛒">
        <p>{t("plus.unavailable")}</p>
      </Card>
    );
  }
  const price = (p: Plan) => offer.prices.find((x) => x.plan === p)!;
  const chosen = price(plan);

  const start = () => {
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError(t("plus.emailInvalid"));
    setBusy(true);
    api.checkout(plan, email.trim()).then(
      (r) => {
        setStep({ clientSecret: r.clientSecret, ref: r.ref });
        setBusy(false);
      },
      (e) => {
        setBusy(false);
        setError(e instanceof ApiFailure && e.code === "network" ? t("plus.network") : t("plus.error"));
      },
    );
  };

  return (
    <Card title={t("plus.offerTitle")} icon="🛒">
      <p>{t("plus.offerBody")}</p>
      {!step ? (
        <form
          className="answer-form"
          onSubmit={(e) => {
            e.preventDefault();
            start();
          }}
        >
          <fieldset className="plan-list">
            <legend className="field-label">{t("plus.planLegend")}</legend>
            {(["month", "year", "lifetime"] as const).map((p) => {
              const pr = price(p);
              return (
                <label key={p} className={`plan${plan === p ? " plan-selected" : ""}`}>
                  <input type="radio" name="plan" value={p} checked={plan === p} onChange={() => setPlan(p)} />
                  <span className="plan-name">{t(`plus.plan.${p}`)}</span>
                  <span className="plan-price">{t(`plus.per.${p}`, { price: f.money(pr.amount, pr.currency) })}</span>
                  {p === "year" && <span className="plan-note">{t("plus.yearNote", { price: f.money(Math.round(pr.amount / 12), pr.currency) })}</span>}
                </label>
              );
            })}
          </fieldset>
          <div className="field">
            <label className="field-label" htmlFor="plus-email">
              {t("plus.emailLabel")}
            </label>
            <p className="muted field-hint" id="plus-email-hint">
              {t("plus.emailHint")}
            </p>
            <input
              id="plus-email"
              className="input"
              type="email"
              autoComplete="email"
              aria-describedby="plus-email-hint"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <p className="plan-summary">
            {t(`plus.summary.${plan}`, { price: f.money(chosen.amount, chosen.currency) })}
          </p>
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="button-primary" disabled={busy} aria-busy={busy || undefined}>
              {t("plus.continue")}
            </button>
          </div>
          <p className="muted">{t("plus.legalNote")}</p>
        </form>
      ) : (
        <>
          {/* F-51: the price stays in view right up to the payment. */}
          <p className="plan-summary">{t(`plus.summary.${plan}`, { price: f.money(chosen.amount, chosen.currency) })}</p>
          {offer.mode === "fake" ? (
            <FakePayment refId={step.ref} onPaid={setPlus} />
          ) : (
            <StripePayment publishableKey={offer.publishableKey ?? ""} clientSecret={step.clientSecret} onPaid={setPlus} />
          )}
          <div className="actions">
            <button type="button" className="button-text" onClick={() => setStep(null)}>
              {t("plus.back")}
            </button>
          </div>
        </>
      )}
    </Card>
  );
}

/** Inside the Android app: Google Play's own payment sheet (F-52). No email needed here. */
function PlayOffer(props: { service: NonNullable<Awaited<ReturnType<typeof playService>>> }) {
  const { t } = useTranslation();
  const { setPlus } = useCouple();
  const f = useFormat();
  const [prices, setPrices] = useState<Awaited<ReturnType<typeof playPrices>> | null>(null);
  const [plan, setPlan] = useState<Plan>("year");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    playPrices(props.service).then(
      (p) => alive && setPrices(p),
      () => alive && setPrices({}),
    );
    return () => {
      alive = false;
    };
  }, [props.service]);

  if (!prices) return null;
  const plans = (["month", "year", "lifetime"] as const).filter((p) => prices[p]);
  if (plans.length === 0) {
    return (
      <Card title={t("plus.offerTitle")} icon="🛒">
        <p>{t("plus.unavailable")}</p>
      </Card>
    );
  }
  const chosen = prices[plan] ?? prices[plans[0]!]!;
  const current = prices[plan] ? plan : plans[0]!;

  const buy = async () => {
    setBusy(true);
    setError(null);
    let sheet;
    try {
      sheet = await playBuy(current, t("plus.title"));
    } catch {
      setBusy(false);
      return; // closed by the person, or Play refused: nothing was bought
    }
    try {
      const p = await api.playPurchase(PRODUCT_IDS[current], sheet.token);
      await sheet.done(true);
      setPlus(p);
    } catch (e) {
      await sheet.done(false);
      setBusy(false);
      setError(e instanceof ApiFailure && e.code === "network" ? t("plus.network") : t("plus.error"));
    }
  };

  return (
    <Card title={t("plus.offerTitle")} icon="🛒">
      <p>{t("plus.offerBody")}</p>
      <form
        className="answer-form"
        onSubmit={(e) => {
          e.preventDefault();
          void buy();
        }}
      >
        <fieldset className="plan-list">
          <legend className="field-label">{t("plus.planLegend")}</legend>
          {plans.map((p) => {
            const pr = prices[p]!;
            return (
              <label key={p} className={`plan${current === p ? " plan-selected" : ""}`}>
                <input type="radio" name="plan" value={p} checked={current === p} onChange={() => setPlan(p)} />
                <span className="plan-name">{t(`plus.plan.${p}`)}</span>
                <span className="plan-price">{t(`plus.per.${p}`, { price: f.money(pr.amount, pr.currency) })}</span>
                {p === "year" && <span className="plan-note">{t("plus.yearNote", { price: f.money(Math.round(pr.amount / 12), pr.currency) })}</span>}
              </label>
            );
          })}
        </fieldset>
        <p className="plan-summary">{t(`plus.summary.${current}`, { price: f.money(chosen.amount, chosen.currency) })}</p>
        <p className="muted">{t("plus.playNote")}</p>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy} aria-busy={busy || undefined}>
            {t("plus.playContinue")}
          </button>
        </div>
        <p className="muted">{t("plus.legalNote")}</p>
      </form>
    </Card>
  );
}


/** Development and tests: stands in for the payment form. Nothing is charged. */
function FakePayment(props: { refId: string; onPaid: (p: PlusState) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <div className="notice-box">
      <p>
        <span className="chip chip-inline">{t("plus.fake.chip")}</span> {t("plus.fake.body")}
      </p>
      <div className="actions">
        <button
          type="button"
          className="button-primary"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void api.fakePay(props.refId).then(props.onPaid, () => setBusy(false));
          }}
        >
          {t("plus.fake.pay")}
        </button>
      </div>
    </div>
  );
}

/**
 * Stripe Payment Element, embedded in the page (F-52). Stripe.js is loaded only here, from
 * Stripe itself, as Stripe requires. Not yet run against Stripe (keys follow later).
 */
function StripePayment(props: { publishableKey: string; clientSecret: string; onPaid: (p: PlusState) => void }) {
  return (
    <StripeBox
      publishableKey={props.publishableKey}
      clientSecret={props.clientSecret}
      returnPath="/plus"
      check={async () => {
        const p = await api.plus();
        if (p.via !== "license") return false;
        props.onPaid(p);
        return true;
      }}
    />
  );
}

/**
 * The embedded payment form, shared by Plus and gifts (M18b). `check` asks the server whether the
 * webhook arrived and returns true once it did.
 */
export function StripeBox(props: { publishableKey: string; clientSecret: string; returnPath: string; check: () => Promise<boolean> }) {
  const { t, i18n } = useTranslation();
  const mount = useRef<HTMLDivElement>(null);
  const ctx = useRef<{ stripe: import("@stripe/stripe-js").Stripe; elements: import("@stripe/stripe-js").StripeElements } | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void import("@stripe/stripe-js").then(async ({ loadStripe }) => {
      const stripe = await loadStripe(props.publishableKey, { locale: i18n.language === "en" || i18n.language === "fr" ? i18n.language : "de" });
      if (!stripe || !alive || !mount.current) return;
      const dark = document.documentElement.dataset["theme"] === "dark" || matchMedia("(prefers-color-scheme: dark)").matches;
      const elements = stripe.elements({ clientSecret: props.clientSecret, appearance: { theme: dark ? "night" : "stripe" } });
      elements.create("payment").mount(mount.current);
      ctx.current = { stripe, elements };
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, [props.publishableKey, props.clientSecret, i18n.language]);

  const pay = async () => {
    if (!ctx.current) return;
    setBusy(true);
    setError(null);
    const { stripe, elements } = ctx.current;
    // Payment methods that need the bank or provider return to this page (3-D Secure, PayPal).
    const result = await stripe.confirmPayment({ elements, confirmParams: { return_url: `${location.origin}${props.returnPath}` }, redirect: "if_required" });
    if (result.error) {
      setBusy(false);
      setError(result.error.message ?? t("plus.error"));
      return;
    }
    // The license switches on with Stripe's webhook; ask a few times.
    for (let i = 0; i < 10; i++) {
      if (await props.check().catch(() => false)) return;
      await new Promise((r) => setTimeout(r, 1500));
    }
    setBusy(false);
    setError(t("plus.pending"));
  };

  return (
    <div className="stripe-box">
      <div ref={mount} aria-busy={!ready || undefined} />
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button-primary" disabled={!ready || busy} aria-busy={busy || undefined} onClick={() => void pay()}>
          {t("plus.pay")}
        </button>
      </div>
    </div>
  );
}

/** M18b (F-94): redeem a gift code. Plus then counts for the couple like a purchase. */
function RedeemCard() {
  const { t } = useTranslation();
  const { setPlus } = useCouple();
  const id = useId();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!normalizeGift(code)) return setError(t("plus.gift.format"));
    setBusy(true);
    api.redeemGift(normalizeGift(code)!).then(
      (p) => {
        setBusy(false);
        setCode("");
        setPlus(p);
      },
      (err) => {
        setBusy(false);
        const c = err instanceof ApiFailure ? err.code : "network";
        setError(t(c === "rate_limited" ? "plus.gift.tooMany" : c === "network" ? "plus.network" : c === "already" ? "plus.gift.already" : "plus.gift.invalid"));
      },
    );
  };
  return (
    <Card title={t("plus.gift.redeemTitle")} icon="🎁">
      <p>{t("plus.gift.redeemBody")}</p>
      <form className="answer-form" noValidate onSubmit={submit}>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-code`}>
            {t("plus.gift.codeLabel")}
          </label>
          <input
            id={`${id}-code`}
            className="input gift-input"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={24}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            value={code}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-err` : undefined}
            onChange={(e) => {
              setCode(e.target.value);
              setError(null);
            }}
          />
          {error && (
            <p id={`${id}-err`} className="field-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy} aria-busy={busy || undefined}>
            {t("plus.gift.redeem")}
          </button>
        </div>
      </form>
    </Card>
  );
}
