// Plus as a gift (F-94, M18b): bought without an account, paid in the embedded form, the code is
// shown right after payment. Only the purchase id and its secret are kept, in the address after
// "#" (never sent to the server's logs) and for this tab, so the code can be fetched again.
// Inside the Android app, gifts can only be redeemed: buying goes through the website.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton, Skeleton } from "../components/ui";
import { api, ApiFailure, type GiftOffer, type GiftPlan, type GiftStatus } from "../couple/api";
import { inAndroidApp } from "./play";
import { StripeBox, useFormat } from "./Plus";

const KEY = "mt.gift";

function readKey(): { id: string; secret: string } | null {
  let raw = location.hash.slice(1);
  try {
    raw ||= sessionStorage.getItem(KEY) ?? "";
  } catch {
    // storage blocked: only the address counts
  }
  const m = /^([A-Za-z0-9_-]{8,64})\.([A-Za-z0-9_-]{16,100})$/.exec(raw);
  return m ? { id: m[1]!, secret: m[2]! } : null;
}

function keepKey(k: { id: string; secret: string } | null) {
  const v = k ? `${k.id}.${k.secret}` : "";
  history.replaceState(null, "", v ? `/schenken#${v}` : "/schenken");
  try {
    if (v) sessionStorage.setItem(KEY, v);
    else sessionStorage.removeItem(KEY);
  } catch {
    // storage blocked
  }
}

export function GiftPage(props: { onboarded: boolean }) {
  const { t } = useTranslation();
  const [android, setAndroid] = useState<boolean | null>(null);
  const [key, setKey] = useState(readKey);
  const [cs, setCs] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void inAndroidApp().then((a) => alive && setAndroid(a));
    return () => {
      alive = false;
    };
  }, []);

  if (android === null) return <Skeleton lines={4} label={t("common.loading")} />;
  return (
    <div className="grid grid-single">
      {key ? (
        <Purchase
          k={key}
          clientSecret={cs}
          onNew={() => {
            keepKey(null);
            setKey(null);
          }}
        />
      ) : android ? (
        <Card title={t("gift.androidTitle")} icon="🎁">
          <p>{t("gift.androidBody")}</p>
        </Card>
      ) : (
        <Buy
          onStarted={(k, clientSecret) => {
            setCs(clientSecret);
            keepKey(k);
            setKey(k);
          }}
        />
      )}
      <div className="no-print">
      <Card title={t("gift.howTitle")} icon="💡">
        <ol className="steps-list">
          <li>{t("gift.how1")}</li>
          <li>{t("gift.how2")}</li>
          <li>{t("gift.how3")}</li>
        </ol>
        <p className="muted small">{t("gift.validNote")}</p>
        <div className="actions">
          <LinkButton href={props.onboarded ? "/plus" : "/"} label={t(props.onboarded ? "gift.toPlus" : "gift.appTry")} secondary />
        </div>
      </Card>
      </div>
    </div>
  );
}

function Buy(props: { onStarted: (k: { id: string; secret: string }, clientSecret: string) => void }) {
  const { t } = useTranslation();
  const f = useFormat();
  const id = useId();
  const [offer, setOffer] = useState<GiftOffer | null | undefined>(undefined);
  const [plan, setPlan] = useState<GiftPlan>("year");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api.giftOffer().then(
      (r) => alive && setOffer(r.offer),
      () => alive && setOffer(null),
    );
    return () => {
      alive = false;
    };
  }, []);

  if (offer === undefined) return <Skeleton lines={5} label={t("common.loading")} />;
  if (offer === null) {
    return (
      <Card title={t("gift.buyTitle")} icon="💝">
        <p>{t("gift.unavailable")}</p>
      </Card>
    );
  }
  const price = (p: GiftPlan) => offer.prices.find((x) => x.plan === p);
  const plans = (["year", "lifetime"] as const).filter((p) => price(p));
  const current = price(plan) ? plan : plans[0]!;
  const chosen = price(current)!;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError(t("plus.emailInvalid"));
    setBusy(true);
    api.giftCheckout(current, email.trim()).then(
      (r) => {
        try {
          sessionStorage.setItem(`${KEY}.cs`, r.clientSecret);
        } catch {
          // without storage the payment form is shown once only
        }
        props.onStarted({ id: r.id, secret: r.secret }, r.clientSecret);
      },
      (err) => {
        setBusy(false);
        const c = err instanceof ApiFailure ? err.code : "network";
        setError(t(c === "rate_limited" ? "gift.tooMany" : c === "network" ? "plus.network" : "plus.error"));
      },
    );
  };

  return (
    <Card title={t("gift.buyTitle")} icon="💝">
      <p>{t("gift.buyBody")}</p>
      <form className="answer-form" noValidate onSubmit={submit}>
        <fieldset className="plan-list">
          <legend className="field-label">{t("gift.planLegend")}</legend>
          {plans.map((p) => {
            const pr = price(p)!;
            return (
              <label key={p} className={`plan${current === p ? " plan-selected" : ""}`}>
                <input type="radio" name={`${id}-plan`} value={p} checked={current === p} onChange={() => setPlan(p)} />
                <span className="plan-name">{t(`gift.plan.${p}`)}</span>
                <span className="plan-price">{f.money(pr.amount, pr.currency)}</span>
                <span className="plan-note">{t(`gift.planNote.${p}`)}</span>
              </label>
            );
          })}
        </fieldset>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-email`}>
            {t("plus.emailLabel")}
          </label>
          <p className="muted field-hint" id={`${id}-email-hint`}>
            {t("gift.emailHint")}
          </p>
          <input
            id={`${id}-email`}
            className="input"
            type="email"
            autoComplete="email"
            aria-describedby={`${id}-email-hint`}
            aria-invalid={error === t("plus.emailInvalid") || undefined}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <p className="plan-summary">{t(`gift.summary.${current}`, { price: f.money(chosen.amount, chosen.currency) })}</p>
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
        <p className="muted">{t("gift.legalNote")}</p>
      </form>
    </Card>
  );
}

function Purchase(props: { k: { id: string; secret: string }; clientSecret: string | null; onNew: () => void }) {
  const { t } = useTranslation();
  const f = useFormat();
  const [status, setStatus] = useState<GiftStatus | null | undefined>(undefined);
  const [offer, setOffer] = useState<GiftOffer | null>(null);
  const [copied, setCopied] = useState(false);
  const heading = useRef<HTMLParagraphElement>(null);
  let clientSecret = props.clientSecret;
  try {
    clientSecret ??= sessionStorage.getItem(`${KEY}.cs`);
  } catch {
    // storage blocked
  }

  const load = async () => {
    try {
      const s = await api.giftStatus(props.k.id, props.k.secret);
      setStatus(s);
      return s.status !== "pending";
    } catch (e) {
      if (e instanceof ApiFailure && e.code !== "network") setStatus(null);
      return false;
    }
  };

  useEffect(() => {
    let alive = true;
    void load();
    api.giftOffer().then(
      (r) => alive && setOffer(r.offer),
      () => undefined,
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.k.id, props.k.secret]);

  useEffect(() => {
    if (status?.code) heading.current?.focus();
  }, [status?.code]);

  if (status === undefined) return <Skeleton lines={4} label={t("common.loading")} />;
  if (status === null) {
    return (
      <Card title={t("gift.goneTitle")} icon="🎁">
        <p>{t("gift.gone")}</p>
        <div className="actions">
          <button type="button" className="button-secondary" onClick={props.onNew}>
            {t("gift.another")}
          </button>
        </div>
      </Card>
    );
  }

  if (status.status === "pending") {
    return (
      <Card title={t("gift.payTitle")} icon="💳">
        {/* F-51: the price stays in view right up to the payment. */}
        <p className="plan-summary">
          {(() => {
            const pr = offer?.prices.find((x) => x.plan === status.plan);
            return pr ? t(`gift.summary.${status.plan}`, { price: f.money(pr.amount, pr.currency) }) : t(`gift.plan.${status.plan}`);
          })()}
        </p>
        {offer?.mode === "fake" ? (
          <div className="notice-box">
            <p>
              <span className="chip chip-inline">{t("plus.fake.chip")}</span> {t("plus.fake.body")}
            </p>
            <div className="actions">
              <button type="button" className="button-primary" onClick={() => void api.giftFakePay(props.k.id, props.k.secret).then(setStatus)}>
                {t("plus.fake.pay")}
              </button>
            </div>
          </div>
        ) : offer?.mode === "stripe" && clientSecret ? (
          <StripeBox publishableKey={offer.publishableKey ?? ""} clientSecret={clientSecret} returnPath={`/schenken#${props.k.id}.${props.k.secret}`} check={load} />
        ) : (
          <>
            <p role="status">{t("gift.waiting")}</p>
            <p className="muted small">{t("gift.waitingKeep")}</p>
            <div className="actions">
              <button type="button" className="button-secondary" onClick={() => void load()}>
                {t("gift.check")}
              </button>
            </div>
          </>
        )}
        <div className="actions">
          <button type="button" className="button-text" onClick={props.onNew}>
            {t("plus.back")}
          </button>
        </div>
      </Card>
    );
  }

  const copy = () => {
    if (!status.code) return;
    void navigator.clipboard?.writeText(status.code).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  return (
    <Card title={t("gift.readyTitle")} icon="🎁" chip={t(`gift.plan.${status.plan}`)}>
      {status.code ? (
        <>
          <p ref={heading} tabIndex={-1}>
            {t("gift.readyBody")}
          </p>
          <p className="gift-code" aria-label={t("gift.codeLabel")}>
            {status.code}
          </p>
          {status.expiresAt !== null && <p>{t("gift.validUntil", { date: f.date(status.expiresAt) })}</p>}
          <p className="muted">{t(`gift.redeemHint.${status.plan}`)}</p>
          <div className="actions no-print">
            <button type="button" className="button-primary" onClick={copy}>
              {t("gift.copy")}
            </button>
            <button type="button" className="button-secondary" onClick={() => window.print()}>
              {t("gift.print")}
            </button>
          </div>
          <p role="status" className="muted small">
            {copied ? t("gift.copied") : ""}
          </p>
          <p className="muted small no-print">{t("gift.keepNote")}</p>
        </>
      ) : (
        <p>{t("gift.redeemed")}</p>
      )}
      <div className="actions no-print">
        <button type="button" className="button-text" onClick={props.onNew}>
          {t("gift.another")}
        </button>
      </div>
    </Card>
  );
}
