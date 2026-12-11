// Wish lists (M27, F-104): an own list the other person sees; the other person reserves covertly
// and the own list never shows it. Private gift ideas for the other person stay on this device
// and in the personal vault (M21), never on the server in readable form.
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton, Skeleton } from "../components/ui";
import { TextField } from "../config/fields";
import { getRecord, putRecord } from "../solo/db";
import { api, ApiFailure, type WishesView } from "./api";
import { useCouple } from "./CoupleContext";
import { useCouplePartnerName } from "./ui";
import { useErrorText } from "./Pairing";
import { useVaultRestored } from "./vault";

const WISH_MAX = 200;
const GIFT_KEY = "giftIdeas";
type Gift = { id: string; text: string };

function useWishes() {
  const { wishesTick, me } = useCouple();
  const [view, setView] = useState<WishesView | null>(null);
  const paired = me?.status === "paired";
  useEffect(() => {
    if (!paired) return;
    let alive = true;
    void api.wishes().then(
      (v) => alive && setView(v),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [wishesTick, paired]);
  return [view, setView] as const;
}

export function WishesEntry() {
  const { t } = useTranslation();
  const { me } = useCouple();
  if (me?.status !== "paired") return null;
  return (
    <Card title={t("wishes.title")} icon="🎁">
      <p>{t("wishes.intro")}</p>
      <div className="actions">
        <LinkButton href="/wuensche" label={t("wishes.open")} />
      </div>
    </Card>
  );
}

function AddForm(props: { label: string; button: string; busy: boolean; onAdd: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (await props.onAdd(text.trim())) setText("");
  };
  return (
    <form className="answer-form" noValidate onSubmit={(e) => void submit(e)}>
      <TextField label={props.label} value={text} onChange={setText} max={WISH_MAX} />
      <div className="actions">
        <button type="submit" className="button-secondary" disabled={props.busy}>
          {props.button}
        </button>
      </div>
    </form>
  );
}

function GiftIdeas(props: { partner: string }) {
  const { t } = useTranslation();
  const restored = useVaultRestored();
  const [gifts, setGifts] = useState<Gift[] | null>(null);
  useEffect(() => {
    void getRecord<Gift[]>(GIFT_KEY).then(
      (g) => setGifts(g ?? []),
      () => setGifts([]),
    );
  }, [restored]);
  const save = async (next: Gift[]) => {
    setGifts(next);
    await putRecord(GIFT_KEY, next);
  };
  return (
    <Card title={t("wishes.giftsTitle", { name: props.partner })} icon="💡">
      <p className="muted">{t("wishes.giftsHint", { name: props.partner })}</p>
      {gifts && gifts.length > 0 && (
        <ul className="link-list">
          {gifts.map((g) => (
            <li key={g.id}>
              <span>{g.text}</span>{" "}
              <button type="button" className="button-text" onClick={() => void save(gifts.filter((x) => x.id !== g.id))} aria-label={t("wishes.removeThis", { text: g.text })}>
                {t("wishes.remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <AddForm
        label={t("wishes.giftLabel")}
        button={t("wishes.add")}
        busy={gifts === null}
        onAdd={async (text) => {
          await save([...(gifts ?? []), { id: crypto.randomUUID(), text }]);
          return true;
        }}
      />
    </Card>
  );
}

export function WishesPage() {
  const { t } = useTranslation();
  const couple = useCouple();
  const partner = useCouplePartnerName();
  const errorText = useErrorText();
  const [view, setView] = useWishes();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (call: () => Promise<WishesView>) => {
    setBusy(true);
    setError(null);
    try {
      setView(await call());
      return true;
    } catch (e) {
      setError(e instanceof ApiFailure && e.code === "too_many" ? t("wishes.tooMany") : errorText(e));
      void api.wishes().then(setView, () => undefined);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (couple.me?.status !== "paired") {
    return (
      <Card title={t("wishes.title")} icon="🎁">
        <p>{t("wishes.notPaired")}</p>
      </Card>
    );
  }
  if (!view) {
    return (
      <Card title={t("wishes.title")} icon="🎁">
        <Skeleton lines={3} label={t("common.loading")} />
      </Card>
    );
  }
  return (
    <div className="grid">
      <Card title={t("wishes.mineTitle")} icon="🎁">
        <p className="muted">{t("wishes.mineHint", { name: partner })}</p>
        {view.mine.length > 0 ? (
          <ul className="link-list">
            {view.mine.map((w) => (
              <li key={w.id}>
                <span>{w.text}</span>{" "}
                <button type="button" className="button-text" disabled={busy} onClick={() => void run(() => api.wishRemove(w.id))} aria-label={t("wishes.removeThis", { text: w.text })}>
                  {t("wishes.remove")}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t("wishes.mineEmpty")}</p>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <AddForm label={t("wishes.wishLabel")} button={t("wishes.add")} busy={busy} onAdd={(text) => run(() => api.wishAdd(text))} />
      </Card>

      <Card title={t("wishes.partnerTitle", { name: partner })} icon="🎀">
        <p className="muted">{t("wishes.partnerHint", { name: partner })}</p>
        {view.partner.length > 0 ? (
          <ul className="link-list">
            {view.partner.map((w) => (
              <li key={w.id}>
                <span>{w.text}</span> {w.reserved && <span className="chip">{t("wishes.reservedByMe")}</span>}
                <div className="actions">
                  <button
                    type="button"
                    className={w.reserved ? "button-text" : "button-secondary"}
                    disabled={busy}
                    aria-label={t(w.reserved ? "wishes.releaseThis" : "wishes.reserveThis", { text: w.text })}
                    onClick={() => void run(() => api.wishReserve(w.id, !w.reserved))}
                  >
                    {w.reserved ? t("wishes.release") : t("wishes.reserve")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t("wishes.partnerEmpty", { name: partner })}</p>
        )}
      </Card>

      <GiftIdeas partner={partner} />
    </div>
  );
}
