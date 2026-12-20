import { lazy, Suspense, useEffect, useState } from "react";
import { YearCard } from "./share/YearCard";
import { MonthCard } from "./share/MonthCard";
import { useTranslation } from "react-i18next";
import { GoogleCard } from "./couple/Google";
import { PasskeyCard, PasskeyOffer } from "./couple/Passkey";
import { VaultCard } from "./couple/VaultCard";
import { DistanceToday } from "./config/Distance";
import { PrefMiniQuestion } from "./prefs/Preferences";
import { ReminderCard, ReminderHint } from "./couple/Reminder";
import { Card, LinkButton, Skeleton } from "./components/ui";
import { AppLockCard, SafetyCard } from "./safety/Pages";
import { DisguiseCard, MemorialCard, MemorialToday } from "./safety/Everyday";
import { OwnQuestionsEntry, OwnQuestionsToday } from "./couple/OwnQuestions";
import { CheckinEntry, CheckinToday } from "./couple/Checkin";
import { HouseEntry, HouseToday } from "./couple/House";
import { DaysEntry, DaysToday } from "./couple/Days";
import { WishesEntry } from "./couple/Wishes";
import { StoryEntry } from "./couple/Story";
import { CoupleTimeEntry } from "./couple/CoupleTime";
import { PlusCard, PlusReminder } from "./plus/Plus";
import { Settings } from "./components/Settings";
import { navigate, type TabId } from "./router";
import { RemoteQuizCard } from "./quiz/RemoteQuiz";
import { useSolo } from "./solo/SoloContext";
import { DailyRitual, RevealedAnswers, useLang, usePartnerName } from "./solo/ui";
import { PartnerSettings, ResetSolo } from "./solo/SoloSettingsCards";
import { questionById } from "./solo/questions";
import { questionText } from "./solo/logic";
import { useCouple } from "./couple/CoupleContext";
import { CoupleReview, CoupleRitual, dayStatus, useCouplePartnerName } from "./couple/ui";
import { CoupleSettings } from "./couple/CoupleSettings";
import { MetricsCard } from "./support/Metrics";
import { PlayTogether, QuizHint } from "./quiz/QuizHint";
import { CatchUpCard, SeasonCalendar, SeasonLine, SeasonOffer } from "./couple/Seasons";


function Strip() {
  const { t } = useTranslation();
  return (
    <ul className="strip">
      {(["one", "two", "three", "four"] as const).map((k) => (
        <li key={k}>{t(`strip.${k}`)}</li>
      ))}
    </ul>
  );
}

function CoupleToday() {
  const { t } = useTranslation();
  const lang = useLang();
  const { me, today } = useCouple();
  const partner = useCouplePartnerName();
  const q = today ? questionById(today.questionId) : undefined;
  if (me?.status === "open") return <CoupleRitual />;
  if (me?.memorial) return <MemorialToday />;
  return (
    <>
      <Strip />
      <PlusReminder />
      <ReminderHint />
      <div className="grid">
        <Card title={t("today.dailyTitle")} icon="💭" chip={today && q ? t(`solo.${dayStatus(today)}`) : undefined}>
          {today && q ? (
            <>
              <SeasonLine season={today.season} />
              <p className="question-preview">{questionText(q, lang, today.variant)}</p>
              <div className="actions">
                <LinkButton href="/question" label={today.mine ? t("solo.view") : t("solo.answerNow")} />
              </div>
            </>
          ) : (
            <Skeleton lines={2} label={t("common.loading")} />
          )}
        </Card>
        <DaysToday />
        <CheckinToday />
        <HouseToday />
        <OwnQuestionsToday />
        <CatchUpCard />
        <SeasonCalendar />
        <SeasonOffer />
        <RemoteQuizCard onToday onPlay={() => navigate("/quiz#fern")} />
        <Card title={t("couple.pairedTitle")} icon="💞">
          <p>{t("couple.pairedBody", { name: partner })}</p>
        </Card>
        <PasskeyOffer />
        <DistanceToday />
        {today && <PrefMiniQuestion date={today.date} revealed={today.revealed} />}
        {today?.mine && <QuizHint moment="today" />}
      </div>
    </>
  );
}

function Today() {
  return useCouple().active ? <CoupleToday /> : <SoloToday />;
}

function SoloToday() {
  const { t } = useTranslation();
  const lang = useLang();
  const { today } = useSolo();
  const partner = usePartnerName();
  const q = today ? questionById(today.questionId) : undefined;
  const status = today?.revealedAt ? "statusRevealed" : today?.mine ? "statusAnswered" : "statusOpen";
  return (
    <>
      <Strip />
      <div className="grid">
        <Card title={t("today.dailyTitle")} icon="💭" chip={q ? t(`solo.${status}`) : undefined}>
          {q ? (
            <>
              <p className="question-preview">{q[lang].text}</p>
              <div className="actions">
                <LinkButton href="/question" label={today?.mine ? t("solo.view") : t("solo.answerNow")} />
              </div>
            </>
          ) : (
            <Skeleton lines={2} label={t("common.loading")} />
          )}
        </Card>
        <Card title={t("solo.soloModeTitle")} icon="🧘">
          <p>{partner === t("solo.partnerDefault") ? t("solo.soloModeBody") : t("solo.soloModeBodyNamed", { name: partner })}</p>
        </Card>
        {today && <PrefMiniQuestion date={today.date} revealed={Boolean(today.revealedAt)} />}
        {today?.mine && <QuizHint moment="today" />}
      </div>
    </>
  );
}

// M17c: rated heart days; the planning code loads only when there is something to show.
const OurDays = lazy(() => import("./ideas/OurDays").then((m) => ({ default: m.OurDays })));

function Review() {
  const couple = useCouple();
  const { t } = useTranslation();
  const partner = usePartnerName();
  const couplePartner = useCouplePartnerName();
  return (
    <>
      <Suspense fallback={null}>
        <OurDays partnerName={(couple.active ? couplePartner : partner) || t("solo.partnerDefault")} />
      </Suspense>
      {couple.active && <MonthCard />}
      {couple.active && <YearCard partnerName={couplePartner || t("solo.partnerDefault")} />}
      {couple.active ? <CoupleReview /> : <SoloReview />}
    </>
  );
}

export function SoloReview() {
  const { t, i18n } = useTranslation();
  const lang = useLang();
  const { days } = useSolo();
  const revealed = days.filter((d) => d.revealedAt).sort((a, b) => b.date.localeCompare(a.date));
  if (revealed.length === 0) {
    return (
      <div className="grid">
        <Card title={t("review.emptyTitle")} icon="📖">
          <p>{t("review.emptyBody")}</p>
        </Card>
      </div>
    );
  }
  const fmt = new Intl.DateTimeFormat(i18n.language, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="grid grid-single">
      {revealed.map((d) => {
        const q = questionById(d.questionId);
        if (!q) return null;
        const [y, m, day] = d.date.split("-").map(Number);
        return (
          <Card key={d.date} title={q[lang].text} icon="📖">
            <p className="date-line">{fmt.format(new Date(y!, m! - 1, day!))}</p>
            <RevealedAnswers day={d} q={q} />
          </Card>
        );
      })}
    </div>
  );
}

function Question() {
  const couple = useCouple();
  if (couple.me?.memorial) return <MemorialToday />;
  return couple.active ? <CoupleRitual /> : <DailyRitual />;
}

// The planning code and its data load only when "Plan" is opened.
const VacationPage = lazy(() => import("./vacation/Vacation").then((m) => ({ default: m.VacationPage })));

function Plan() {
  const { t } = useTranslation();
  return (
    <Suspense fallback={<Skeleton lines={4} label={t("common.loading")} />}>
      <VacationPage />
    </Suspense>
  );
}

function About() {
  const { t } = useTranslation();
  const [version, setVersion] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { version?: string }) => alive && setVersion(d.version ?? null))
      .catch(() => alive && setVersion(null));
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Card title={t("more.aboutTitle")} icon="💌">
      <p>{t("app.tagline")}</p>
      {version === undefined ? (
        <Skeleton lines={1} label={t("common.loading")} />
      ) : (
        <p className="muted">{version ? t("more.version", { version }) : t("more.versionUnavailable")}</p>
      )}
      <p className="muted">{t("more.wordlistCredit")}</p>
      <div className="actions">
        <LinkButton href="/privacy" label={t("pages.privacy")} secondary />
        <LinkButton href="/help" label={t("more.contact")} secondary />
        <LinkButton href="/brueckentage" label={t("pages.bridges")} secondary />
        <LinkButton href="/schenken" label={t("pages.gift")} secondary />
      </div>
    </Card>
  );
}

/** Solo days stay on this device after pairing; they can still be read here. */
function SoloJournal() {
  const { t } = useTranslation();
  const { days } = useSolo();
  const [open, setOpen] = useState(false);
  const count = days.filter((d) => d.revealedAt).length;
  if (count === 0) return null;
  return (
    <Card title={t("couple.soloJournalTitle")} icon="🧘">
      <p>{t("couple.soloJournalBody", { count })}</p>
      <div className="actions">
        <button type="button" className="button-secondary" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? t("couple.soloJournalHide") : t("couple.soloJournalShow")}
        </button>
      </div>
      {open && <SoloReview />}
    </Card>
  );
}

/** Entry to the couple profile (F-81 later changes, F-84 history). Solo: try the dialog. */
function ProfileLink() {
  const { t } = useTranslation();
  const couple = useCouple();
  const { settings } = useSolo();
  const done = couple.active ? Boolean(couple.config?.me.done) : Boolean(settings.config?.done);
  return (
    <Card title={t("pages.profile")} icon="🔐">
      <p>{couple.active ? t("config.profileCardBody") : t("config.soloCardBody")}</p>
      <div className="actions">
        <LinkButton href={done || couple.active ? "/profile" : "/setup"} label={done || couple.active ? t("config.openProfile") : t("config.trySetup")} />
      </div>
    </Card>
  );
}

function More() {
  const couple = useCouple().active;
  return (
    <div className="grid">
      <PlayTogether />
      {couple && <CheckinEntry />}
      {couple && <HouseEntry />}
      {couple && <DaysEntry />}
      {couple && <WishesEntry />}
      {couple && <StoryEntry />}
      {couple && <CoupleTimeEntry />}
      {couple && <OwnQuestionsEntry />}
      <Settings />
      <ProfileLink />
      {couple ? <CoupleSettings /> : <PartnerSettings />}
      {couple && <SoloJournal />}
      {couple && <ReminderCard />}
      {couple && <PlusCard />}
      {couple && <PasskeyCard />}
      {couple && <VaultCard />}
      {couple && <GoogleCard />}
      {couple && <MetricsCard />}
      <SafetyCard />
      <AppLockCard />
      <DisguiseCard />
      {couple && <MemorialCard />}
      <About />
      <ResetSolo />
    </div>
  );
}

const PAGES: Record<TabId, () => React.JSX.Element> = {
  today: Today,
  review: Review,
  question: Question,
  plan: Plan,
  more: More,
};

export function Page(props: { tab: TabId | null }) {
  const { t } = useTranslation();
  if (!props.tab) {
    return (
      <div className="grid">
        <Card title={t("notFound.body")} icon="🧭">
          <a
            className="button-primary"
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigate("/");
            }}
          >
            {t("notFound.back")}
          </a>
        </Card>
      </div>
    );
  }
  const P = PAGES[props.tab];
  return <P />;
}
