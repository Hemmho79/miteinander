// A picture drawn on the device, with a preview, then shared over the device's share menu or
// saved (M18c). Free for cards without personal data (bridge days); for cards of the couple the
// caller passes `check`, which asks the server whether both still agree before every export.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ImageShare(props: {
  draw: () => Promise<Blob>;
  fileName: string;
  alt: string;
  /** Label of the first button, e.g. "Als Bild teilen". */
  label: string;
  check?: () => Promise<void>;
  onError?: (e: unknown) => string;
  /** Drawn again when this changes (e.g. other settings). */
  version?: string;
}) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<{ url: string; blob: Blob } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"shared" | "saved" | null>(null);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);
  // New settings: the old picture no longer fits.
  useEffect(() => {
    setPreview(null);
    setDone(null);
  }, [props.version]);

  const fail = (e: unknown) => setError(props.onError ? props.onError(e) : t("share.drawError"));

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const blob = await props.draw();
      setPreview({ url: URL.createObjectURL(blob), blob });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const hand = async (how: "share" | "save") => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await props.check?.();
      const file = new File([preview.blob], props.fileName, { type: "image/png" });
      if (how === "share" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          setDone("shared");
        } catch {
          /* closed by the person: nothing happened */
        }
      } else {
        saveBlob(preview.blob, props.fileName);
        setDone("saved");
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="image-share">
      {!preview ? (
        <div className="actions">
          <button type="button" className="button-secondary" disabled={busy} aria-busy={busy || undefined} onClick={() => void make()}>
            {props.label}
          </button>
        </div>
      ) : (
        <>
          <img className="share-preview" src={preview.url} alt={props.alt} width={1080} height={1350} />
          <div className="actions">
            <button type="button" className="button-primary" disabled={busy} onClick={() => void hand("share")}>
              {t("share.share")}
            </button>
            <button type="button" className="button-secondary" disabled={busy} onClick={() => void hand("save")}>
              {t("share.save")}
            </button>
            <button type="button" className="button-text" disabled={busy} onClick={() => setPreview(null)}>
              {t("share.closePreview")}
            </button>
          </div>
          {done && <p role="status">{t(done === "shared" ? "share.doneShared" : "share.doneSaved")}</p>}
        </>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
