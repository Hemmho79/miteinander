// Consent for a card of the couple (M18c, F-30, F-31): the date-match card of a heart day and
// "Euer Jahr in Herzen". Same flow as the share card of a day: one person asks, the other agrees
// or declines; then either can preview and share. Revoking stops all further exports; what was
// shared already cannot be taken back. Asking, agreeing and exporting need paid Plus.
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LinkButton } from "../components/ui";
import { api, type CardShareView } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { useErrorText } from "../couple/Pairing";
import { usePaid } from "../plus/paid";
import { ImageShare } from "./ImageShare";

/** All card consents of the couple; fetched again on the content-free "share" signal. */
export function useCardShares(): [CardShareView[], (v: CardShareView) => void] {
  const { shareTick, active } = useCouple();
  const [list, setList] = useState<CardShareView[]>([]);
  useEffect(() => {
    let alive = true;
    if (active)
      void api.cardShares().then(
        (l) => alive && setList(l),
        () => undefined,
      );
    return () => {
      alive = false;
    };
  }, [shareTick, active]);
  const put = useCallback((v: CardShareView) => setList((l) => [v, ...l.filter((x) => x.subject !== v.subject)]), []);
  return [list, put];
}

export function ConsentCard(props: {
  subject: string;
  partner: string;
  draw: () => Promise<Blob>;
  fileName: string;
  alt: string;
  /** What the card shows, in one sentence, before anyone asks. */
  intro: string;
}) {
  const { t } = useTranslation();
  const paid = usePaid();
  const errorText = useErrorText();
  const [list, put] = useCardShares();
  const share = list.find((x) => x.subject === props.subject);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { partner } = props;

  const run = async (fn: () => Promise<CardShareView>) => {
    setBusy(true);
    setError(null);
    try {
      put(await fn());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const revoke = (label: string) => (
    <button type="button" className="button-secondary" disabled={busy} onClick={() => void run(() => api.cardRevoke(props.subject))}>
      {label}
    </button>
  );

  const status = share?.status;
  let content;
  if (status === "declined" || status === "revoked") {
    content = <p>{t(status === "declined" ? "share.declined" : "share.revoked")}</p>;
  } else if (status === "pending" && share!.mine) {
    content = (
      <>
        <p role="status">{t("share.waiting", { name: partner })}</p>
        <div className="actions">{revoke(t("share.withdraw"))}</div>
      </>
    );
  } else if (status === "pending") {
    content = (
      <>
        <p role="status">{t("share.asked", { name: partner })}</p>
        <p className="muted">{t("share.notice")}</p>
        <div className="actions">
          {paid && (
            <button type="button" className="button-primary" disabled={busy} onClick={() => void run(() => api.cardDecide(props.subject, true))}>
              {t("share.approve")}
            </button>
          )}
          <button type="button" className="button-secondary" disabled={busy} onClick={() => void run(() => api.cardDecide(props.subject, false))}>
            {t("share.decline")}
          </button>
        </div>
        {!paid && <p className="muted">{t("share.plusOnly")}</p>}
      </>
    );
  } else if (status === "approved") {
    content = (
      <>
        <p>{t("share.approved")}</p>
        <p className="muted">{t("share.notice")}</p>
        {paid ? (
          <ImageShare
            draw={props.draw}
            fileName={props.fileName}
            alt={props.alt}
            label={t("share.preview")}
            onError={errorText}
            check={async () => put(await api.cardExport(props.subject))}
          />
        ) : (
          <p className="muted">{t("share.plusOnly")}</p>
        )}
        <div className="actions">{revoke(t("share.revoke"))}</div>
      </>
    );
  } else if (!paid) {
    content = (
      <>
        <p>{props.intro}</p>
        <p className="muted">{t("share.plusOnly")}</p>
        <div className="actions">
          <LinkButton href="/plus" label={t("share.toPlus")} secondary />
        </div>
      </>
    );
  } else {
    content = (
      <>
        <p>{props.intro}</p>
        <p className="muted">{t("cards.askNote", { name: partner })}</p>
        <div className="actions">
          <button type="button" className="button-secondary" disabled={busy} onClick={() => void run(() => api.cardRequest(props.subject))}>
            {t("share.request")}
          </button>
        </div>
      </>
    );
  }

  return (
    <section className="share-box" aria-label={t("share.title")}>
      {content}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
