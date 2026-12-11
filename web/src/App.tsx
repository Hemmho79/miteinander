import { lazy, Suspense, useEffect, useReducer, useRef, type ReactNode } from "react";
import { OwnQuestionsPage } from "./couple/OwnQuestions";
import { CheckinPage } from "./couple/Checkin";
import { HousePage } from "./couple/House";
import { DaysPage } from "./couple/Days";
import { WishesPage } from "./couple/Wishes";
import { StoryPage } from "./couple/Story";
import { CoupleTimePage } from "./couple/CoupleTime";
import { appName, isDisguised } from "./safety/disguise";
import { CONTENT_EVENT } from "./content/overlay";
import { useTranslation } from "react-i18next";
import { SourcesPage } from "./ideas/Sources";
import { Header } from "./components/Header";
import { TabBar } from "./components/TabBar";
import { Page } from "./pages";
import { extraForPath, isPublicPage, tabForPath, usePath, type ExtraPage } from "./router";
import { ConfigDialog, ProfilePage } from "./config/Dialog";
import { RITUAL_SEEN_KEY, RitualPage } from "./config/Ritual";
import { Card, LinkButton, Skeleton } from "./components/ui";
import { Onboarding } from "./solo/Onboarding";
import { useSolo } from "./solo/SoloContext";
import { useCouple } from "./couple/CoupleContext";
import { navigate } from "./router";
import { PlusPage } from "./plus/Plus";
import { GoogleReturnPage } from "./couple/Google";
import { DeletePage, ExportPage, HelpPage, SeparationNotice, SharedPage, UnpairPage } from "./safety/Pages";

// The privacy policy text loads only when the page is opened (M10).
const PrivacyPage = lazy(() => import("./support/Privacy").then((m) => ({ default: m.PrivacyPage })));
// Public pages without an account (M18a), loaded only when opened.
const PublicBridgesPage = lazy(() => import("./vacation/PublicBridges").then((m) => ({ default: m.PublicBridgesPage })));
const QuizPage = lazy(() => import("./quiz/QuizPage").then((m) => ({ default: m.QuizPage })));
const IdeaPage = lazy(() => import("./ideas/IdeaPage").then((m) => ({ default: m.IdeaPage })));
const ReviewPage = lazy(() => import("./review/ReviewPage").then((m) => ({ default: m.ReviewPage })));
const GiftPage = lazy(() => import("./plus/GiftPage").then((m) => ({ default: m.GiftPage })));

function Lazy(props: { children: ReactNode }) {
  const { t } = useTranslation();
  return <Suspense fallback={<Skeleton lines={6} label={t("common.loading")} />}>{props.children}</Suspense>;
}

function PublicView(props: { page: "privacy" | "bridges" | "quiz" | "gift" | "idea"; onboarded: boolean }) {
  if (props.page === "privacy") return <Privacy />;
  return (
    <Lazy>
      {props.page === "bridges" ? (
        <PublicBridgesPage onboarded={props.onboarded} />
      ) : props.page === "quiz" ? (
        <QuizPage onboarded={props.onboarded} />
      ) : props.page === "idea" ? (
        <IdeaPage onboarded={props.onboarded} />
      ) : (
        <GiftPage onboarded={props.onboarded} />
      )}
    </Lazy>
  );
}

function Privacy() {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<Skeleton lines={6} label={t("common.loading")} />}>
      <PrivacyPage />
    </Suspense>
  );
}

export function App() {
  const { t, i18n } = useTranslation();
  // M18f: when the review tool's decisions arrive, draw again with the changed texts.
  const [, contentVersion] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    window.addEventListener(CONTENT_EVENT, contentVersion);
    return () => window.removeEventListener(CONTENT_EVENT, contentVersion);
  }, []);
  const path = usePath();
  const tab = tabForPath(path);
  const extra = extraForPath(path);
  const googleReturn = path.replace(/\/+$/, "") === "/google";
  // M18f: the operator's review tool; not part of the app for couples.
  const reviewTool = path.replace(/\/+$/, "") === "/pruefen";
  const title = tab
    ? t(`${tab}.title`)
    : extra
      ? t(`pages.${extra}`)
      : googleReturn
        ? t("google.returnTitle")
        : reviewTool
          ? t("contentReview.pageTitle")
          : t("notFound.title");
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  const solo = useSolo();
  const couple = useCouple();
  // An invitation link opens pairing even if this device already runs the solo mode.
  const joinLink = path.replace(/\/+$/, "") === "/join";
  const onboarded = couple.active || (solo.settings.ageConfirmed && solo.settings.mode === "solo" && !joinLink);
  const loading = solo.loading || couple.loading;

  useEffect(() => {
    if (couple.active && joinLink) navigate("/");
  }, [couple.active, joinLink]);

  // F-81: the dialog follows the pairing until it is finished (also with skipped steps).
  const cfg = couple.config;
  const needsDialog = couple.active && couple.me?.status === "paired" && cfg !== null && !cfg.me.done;
  // The dialog has its own address, so its last screen stays after "done" is stored.
  useEffect(() => {
    if (needsDialog && extra !== "setup") navigate("/setup");
  }, [needsDialog, extra]);
  // F-83: the closing ritual plays once on this device when both have finished.
  useEffect(() => {
    if (!couple.active || !cfg?.me.done || !cfg.partner?.done) return;
    let seen = "1";
    try {
      seen = localStorage.getItem(RITUAL_SEEN_KEY) ?? "";
    } catch {
      /* storage unavailable */
    }
    // Only from "Heute", so it never interrupts someone writing an answer.
    if (!seen && path === "/") navigate("/ritual");
  }, [couple.active, cfg?.me.done, cfg?.partner?.done, path]);

  useEffect(() => {
    // With the neutral look (F-46) the window shows only the neutral name.
    document.title = isDisguised() ? appName() : `${title} · ${appName()}`;
  }, [title, t, i18n.language]);

  // Move focus to the page heading after navigation (screen readers, keyboard).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
    window.scrollTo({ top: 0 });
  }, [path]);

  return (
    <>
      <a className="skip-link" href="#main">
        {t("app.skipToContent")}
      </a>
      <Header />
      <main id="main" className="main" tabIndex={-1}>
        {loading ? (
          <div className="page">
            <Skeleton lines={4} label={t("common.loading")} />
          </div>
        ) : solo.error ? (
          <div className="page">
            <h1 className="page-title">{t("app.name")}</h1>
            <Card title={t("app.name")} icon="⚠️">
              <p>{t("solo.loadError")}</p>
            </Card>
          </div>
        ) : reviewTool ? (
          <div className="page page-wide" key={path}>
            <h1 className="page-title" ref={heading} tabIndex={-1}>
              {title}
            </h1>
            <Lazy>
              <ReviewPage />
            </Lazy>
          </div>
        ) : googleReturn ? (
          // Back from Google's page (M8): also before onboarding, for a new device.
          <GoogleReturnPage />
        ) : !onboarded && isPublicPage(extra) ? (
          // Readable before the start, linked from the first screen (M10, M18a).
          <div className="page" key={path}>
            <h1 className="page-title" ref={heading} tabIndex={-1}>
              {title}
            </h1>
            <div className="actions page-back">
              <LinkButton href="/" label={t("privacy.back")} secondary />
            </div>
            <PublicView page={extra} onboarded={false} />
          </div>
        ) : !onboarded ? (
          <Onboarding />
        ) : needsDialog || extra === "setup" ? (
          <ConfigDialog />
        ) : (
          <div className={extra === "ritual" ? "page page-dialog" : "page"} key={path}>
            <h1 className="page-title" ref={heading} tabIndex={-1}>
              {title}
            </h1>
            {/* After a separation the notice appears on whatever page the person is. */}
            <SeparationNotice />
            {extra ? <ExtraView page={extra} /> : <Page tab={tab} />}
          </div>
        )}
      </main>
      {onboarded && !needsDialog && extra !== "setup" && !googleReturn && !reviewTool && <TabBar active={tab ?? (extra ? "more" : null)} />}
    </>
  );
}

function ExtraView(props: { page: Exclude<ExtraPage, "setup"> }) {
  switch (props.page) {
    case "ritual":
      return <RitualPage />;
    case "profile":
      return <ProfilePage />;
    case "shared":
      return <SharedPage />;
    case "export":
      return <ExportPage />;
    case "help":
      return <HelpPage />;
    case "unpair":
      return <UnpairPage />;
    case "delete":
      return <DeletePage />;
    case "plus":
      return <PlusPage />;
    case "privacy":
    case "bridges":
    case "quiz":
    case "gift":
    case "idea":
      return <PublicView page={props.page} onboarded />;
    case "sources":
      return <SourcesPage />;
    case "own":
      return <OwnQuestionsPage />;
    case "checkin":
      return <CheckinPage />;
    case "house":
      return <HousePage />;
    case "days":
      return <DaysPage />;
    case "wishes":
      return <WishesPage />;
    case "story":
      return <StoryPage />;
    case "coupletime":
      return <CoupleTimePage />;
  }
}
