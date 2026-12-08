// Share card on a revealed day (M11, F-30, F-31, E-13). One person asks, the other agrees or
// declines; only then can either of them see the preview and share or save the picture. Either can
// revoke at any time, which stops all further exports; what was already shared cannot be taken
// back, and the box says so before anyone agrees. Only with paid Plus (not in the trial);
// declining and revoking are always possible.
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LinkButton } from "../components/ui";
import { api, type DayView, type ShareView } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { useErrorText } from "../couple/Pairing";
import { usePaid } from "../plus/paid";
import { questionText, type AnswerValue, type Question } from "../solo/logic";
import { useLang } from "../solo/ui";
import { answerText, drawCard } from "./card";

/** All share states of the couple; fetched again on the content-free "share" signal. */
export function useShares(): [ShareView[], (v: ShareView) => void] {
  const { shareTick } = useCouple();
  const [list, setList] = useState<ShareView[]>([]);
  useEffect(() => {
    let alive = true;
    void api.shares().then(
      (l) => alive && setList(l),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [shareTick]);
  const put = useCallback((v: ShareView) => setList((l) => [v, ...l.filter((x) => x.date !== v.date)]), []);
  return [list, put];
}

export function ShareBox(props: {
  day: DayView;
  q: Question;
  partner: string;
  share: ShareView | undefined;
  onChange: (v: ShareView) => void;
  /** In the review list: without Plus and without a request, show nothing (no hint on every day). */
  quiet?: boolean;
  /** Inside its own card, whose title already says it: no second heading. */
  bare?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const lang = useLang();
  const paid = usePaid();
  const errorText = useErrorText();
  const { day, q, partner, share } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; blob: Blob } | null>(null);
  const [done, setDone] = useState<"shared" | "saved" | null>(null);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);
  useEffect(() => {
    if (share?.status !== "approved") setPreview(null);
  }, [share?.status]);

  // Only a day both answered can be shared (the server checks it too).
  if (!day.revealed || !day.mine || !day.partner) return null;
  if (props.quiet && !paid && !share) return null;

  const run = async (fn: () => Promise<ShareView>) => {
    setBusy(true);
    setError(null);
    try {
      props.onChange(await fn());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const fileName = `miteinander-${day.date}.png`;

  async function makePreview() {
    setBusy(true);
    setError(null);
    try {
      const [y, m, d] = day.date.split("-").map(Number);
      const date = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long", year: "numeric" }).format(new Date(y!, m! - 1, d!));
      const blob = await drawCard({
        question: questionText(q, lang, day.variant),
        answers: [answerText(q, day.mine as AnswerValue, lang, t), answerText(q, day.partner as AnswerValue, lang, t)],
        byline: t("share.byline", { date }),
        appName: t("app.name"),
      });
      setPreview({ url: URL.createObjectURL(blob), blob });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  function save(blob: Blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** The server first confirms that both still agree; then the device hands out the picture. */
  async function exportCard(how: "share" | "save") {
    if (!preview) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      props.onChange(await api.shareExport(day.date));
      const file = new File([preview.blob], fileName, { type: "image/png" });
      if (how === "share" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          setDone("shared");
        } catch {
          /* closed by the person: nothing happened */
        }
      } else {
        save(preview.blob);
        setDone("saved");
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const status = share?.status;
  const errorLine = error && (
    <p className="field-error" role="alert">
      {error}
    </p>
  );
  const revoke = (label: string) => (
    <button type="button" className="button-secondary" disabled={busy} onClick={() => void run(() => api.shareRevoke(day.date))}>
      {label}
    </button>
  );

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
            <button type="button" className="button-primary" disabled={busy} onClick={() => void run(() => api.shareDecide(day.date, true))}>
              {t("share.approve")}
            </button>
          )}
          <button type="button" className="button-secondary" disabled={busy} onClick={() => void run(() => api.shareDecide(day.date, false))}>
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
        {!preview && (
          <div className="actions">
            {paid && (
              <button type="button" className="button-primary" disabled={busy} aria-busy={busy || undefined} onClick={() => void makePreview()}>
                {t("share.preview")}
              </button>
            )}
            {revoke(t("share.revoke"))}
          </div>
        )}
        {paid && preview && (
          <>
            <img className="share-preview" src={preview.url} alt={t("share.previewAlt", { question: questionText(q, lang, day.variant) })} width={1080} height={1350} />
            <div className="actions">
              <button type="button" className="button-primary" disabled={busy} onClick={() => void exportCard("share")}>
                {t("share.share")}
              </button>
              <button type="button" className="button-secondary" disabled={busy} onClick={() => void exportCard("save")}>
                {t("share.save")}
              </button>
            </div>
            {done && <p role="status">{t(done === "shared" ? "share.doneShared" : "share.doneSaved")}</p>}
          </>
        )}
        {!paid && <p className="muted">{t("share.plusOnly")}</p>}
        {preview && <div className="actions">{revoke(t("share.revoke"))}</div>}
      </>
    );
  } else if (!paid) {
    content = (
      <>
        <p>{t("share.plusOnly")}</p>
        <div className="actions">
          <LinkButton href="/plus" label={t("share.toPlus")} secondary />
        </div>
      </>
    );
  } else {
    content = (
      <>
        <p>{t("share.intro", { name: partner })}</p>
        <div className="actions">
          <button type="button" className="button-secondary" disabled={busy} onClick={() => void run(() => api.shareRequest(day.date))}>
            {t("share.request")}
          </button>
        </div>
      </>
    );
  }

  return (
    <section className="share-box" aria-label={t("share.title")}>
      {!props.bare && <h3 className="sub-title">{t("share.title")}</h3>}
      {content}
      {errorLine}
    </section>
  );
}
