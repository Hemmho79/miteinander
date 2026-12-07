import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { navigate } from "../router";
import { Settings } from "./Settings";
import { QuickExitButton } from "../safety/Pages";

export function Header() {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <a
          className="wordmark"
          href="/"
          aria-label={t("header.home")}
          onClick={(e) => {
            e.preventDefault();
            navigate("/");
          }}
        >
          <span className="wordmark-accent">mit</span>einander
        </a>
        <QuickExitButton />
        <button type="button" className="icon-button" aria-label={t("header.openMenu")} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <dialog
        ref={dialog}
        className="sheet"
        aria-labelledby="menu-title"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close(); // click on backdrop
        }}
      >
        <div className="sheet-inner">
          <div className="sheet-head">
            <h2 id="menu-title" className="sheet-title">
              {t("menu.title")}
            </h2>
            <button type="button" className="icon-button" aria-label={t("menu.close")} onClick={() => dialog.current?.close()}>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <Settings headingLevel={3} />
          <a
            className="button-secondary sheet-help"
            href="/help"
            onClick={(e) => {
              e.preventDefault();
              dialog.current?.close();
              navigate("/help");
            }}
          >
            {t("pages.help")}
          </a>
        </div>
      </dialog>
    </header>
  );
}
