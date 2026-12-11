import { QuizHint } from "../quiz/QuizHint";
import { CatchUpCard, SeasonLine } from "./Seasons";
import { ReportQuestion } from "../support/Report";
import { ShareBox, useShares } from "../share/ShareBox";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card, Skeleton } from "../components/ui";
import type { DayEntry } from "../solo/db";
import { questionById } from "../solo/questions";
import { questionText } from "../solo/logic";
import { AnswerForm, AnswerText, RevealedAnswers, useLang, VoiceCard } from "../solo/ui";
import type { VoiceSource } from "../voice/VoiceNote";
import { partnerLabel } from "../../../server/src/shared/config";
import { api, ApiFailure } from "./api";
import { PlusRequired } from "../plus/Plus";
import type { DayView } from "./api";
import { useCouple } from "./CoupleContext";
import { InviteCard } from "./Pairing";

/** Maps a server day onto the shape the shared answer components use. */
export function toEntry(d: DayView): DayEntry {
  return {
    date: d.date,
    questionId: d.questionId,
    mine: d.mine ?? undefined,
    partner: d.partner ?? undefined,
    revealedAt: d.revealed ? 1 : undefined,
    revealedBy: d.revealedBy ?? undefined,
    myReaction: d.myReaction ?? undefined,
    partnerReaction: d.partnerReaction ?? undefined,
  };
}

export function voices(d: DayView): { mine: VoiceSource | null; partner: VoiceSource | null } {
  return {
    mine: d.myVoiceMs ? { durationMs: d.myVoiceMs, load: () => api.voiceGet(d.date, "mine") } : null,
    partner: d.partnerVoiceMs ? { durationMs: d.partnerVoiceMs, load: () => api.voiceGet(d.date, "partner") } : null,
  };
}

export function useCouplePartnerName(): string {
  const { t } = useTranslation();
  const { me, config } = useCouple();
  // F-81: my pet name for the partner, else their nickname, else their name.
  if (config?.partner) return partnerLabel(config.partner.name, config.partner.profile, config.me.profile);
  return me?.partnerName ?? t("couple.partnerFallback");
}

export function dayStatus(d: DayView): "statusRevealed" | "statusAnswered" | "statusOpen" {
  return d.revealed ? "statusRevealed" : d.mine ? "statusAnswered" : "statusOpen";
}

/** The daily ritual with a real partner. Revealed by the server when both have answered. */
export function CoupleRitual() {
  const { t } = useTranslation();
  const lang = useLang();
  const { me, today, answer, react, setVoice, plus, refresh } = useCouple();
  const partner = useCouplePartnerName();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shares, putShare] = useShares();
  const q = today ? questionById(today.questionId) : undefined;

  useEffect(() => setEditing(false), [today?.date]);

  if (me?.status === "open") return <InviteCard />;

  if (!today || !q) {
    return (
      <Card title={t("solo.yourAnswer")} icon="💭">
        <Skeleton lines={3} label={t("common.loading")} />
      </Card>
    );
  }

  const day = toEntry(today);
  // The trial can end while the page is open: the server answers 402, the page shows the offer.
  const fail = (e?: unknown) => (e instanceof ApiFailure && e.code === "plus_required" ? void refresh() : setError(t("couple.saveError")));
  // A-21: after the trial only reading stays; answering, reacting and voice notes need Plus.
  const locked = plus !== null && !plus.plus;

  return (
    <div className="grid grid-single">
      <Card title={t("today.dailyTitle")} icon="💭" chip={t(`solo.${dayStatus(today)}`)}>
        <SeasonLine season={today.season} />
        <p className="question-hero">{questionText(q, lang, today.variant)}</p>
        {q.status !== "approved" && <p className="draft-note">{t("solo.draftNote")}</p>}
        {today.revealed ? (
          <RevealedAnswers
            day={day}
            q={q}
            interactive
            partnerName={partner}
            voices={voices(today)}
            onReact={(e) => {
              setError(null);
              react(e ?? null).catch(fail);
            }}
          />
        ) : locked && (!today.mine || editing) ? null : !today.mine || editing ? (
          <AnswerForm
            key={today.date + String(editing)}
            q={q}
            initial={day.mine}
            onSubmit={(v) => {
              setError(null);
              answer(v)
                .then(() => setEditing(false))
                .catch(fail);
            }}
            onCancel={editing ? () => setEditing(false) : undefined}
          />
        ) : (
          <>
            <div className="answer-tile">
              <p className="answer-who">{t("solo.yourAnswer")}</p>
              <p className="answer-text">
                <AnswerText q={q} value={today.mine} />
              </p>
            </div>
            <p className="muted">{t("solo.hiddenUntilReveal")}</p>
            <div className="actions">
              <button type="button" className="button-secondary" onClick={() => setEditing(true)}>
                {t("solo.change")}
              </button>
            </div>
          </>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <ReportQuestion questionId={q.id} send={api.report} />
      </Card>
      {today.revealed && today.mine && today.partner && (
        <Card title={t("share.cardTitle")} icon="🖼️" chip={t("share.chip")}>
          <ShareBox day={today} q={q} partner={partner} share={shares.find((x) => x.date === today.date)} onChange={putShare} bare />
        </Card>
      )}
      {locked && !today.revealed && <PlusRequired />}
      {!today.revealed && !locked && (
        <VoiceCard
          partner={partner}
          current={voices(today).mine}
          onSave={(blob, mime, ms) => setVoice({ blob, mime, durationMs: ms })}
          onDelete={() => setVoice(null)}
        />
      )}
      {!today.revealed && !editing && (
        <Card title={t("couple.partnerStatusTitle", { name: partner })} icon={today.partnerAnswered ? "✅" : "⏳"}>
          <p role="status">
            {today.partnerAnswered
              ? t(today.mine ? "couple.partnerAnswered" : "couple.partnerAnsweredYouNot", { name: partner })
              : t("couple.partnerNotYet", { name: partner })}
          </p>
        </Card>
      )}
      <CatchUpCard />
      {today.mine && !editing && <QuizHint moment={today.revealed ? "revealed" : "waiting"} />}
    </div>
  );
}

export function CoupleReview() {
  const { t, i18n } = useTranslation();
  const lang = useLang();
  const { history, loadHistory } = useCouple();
  const partner = useCouplePartnerName();
  const [shares, putShare] = useShares();

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  if (!history) return <Skeleton lines={4} label={t("common.loading")} />;
  const revealed = history.filter((d) => d.revealed && d.mine && d.partner);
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
          <Card key={d.date} title={questionText(q, lang, d.variant)} icon="📖">
            <p className="date-line">{fmt.format(new Date(y!, m! - 1, day!))}</p>
            <RevealedAnswers day={toEntry(d)} q={q} partnerName={partner} voices={voices(d)} />
            <ShareBox day={d} q={q} partner={partner} share={shares.find((x) => x.date === d.date)} onChange={putShare} quiet />
          </Card>
        );
      })}
    </div>
  );
}
