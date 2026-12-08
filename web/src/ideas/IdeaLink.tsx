// Share one catalogue idea as a link (M18c, F-94): free, because the link holds only the idea's
// id. Over the device's share menu, else the link is copied.
import { useState } from "react";
import { useTranslation } from "react-i18next";

export function IdeaLink(props: { id: string; title: string; primary?: boolean; describedBy?: string }) {
  const { t } = useTranslation();
  const [done, setDone] = useState<"copied" | "failed" | null>(null);
  const url = `${location.origin}/idee/${props.id}`;
  const share = async () => {
    setDone(null);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: props.title, url });
      } catch {
        /* closed by the person */
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setDone("copied");
    } catch {
      setDone("failed");
    }
  };
  return (
    <>
      <button type="button" className={props.primary ? "button-primary" : "button-text"} aria-describedby={props.describedBy} onClick={() => void share()}>
        {t("ideaPage.share")}
      </button>
      {done && (
        <span role="status" className="muted small">
          {done === "copied" ? t("ideaPage.copied") : t("ideaPage.copyFailed", { url })}
        </span>
      )}
    </>
  );
}
