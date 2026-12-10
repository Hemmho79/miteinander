import { QuizHint } from "../quiz/QuizHint";
import { ReportQuestion } from "../support/Report";
import { useEffect, useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card, Skeleton } from "../components/ui";
import type { DayEntry } from "./db";
import { REACTIONS, type AnswerValue } from "./logic";
import { questionById, type Lang, type Question } from "./questions";
import { useSolo } from "./SoloContext";
import { VoicePlayer, VoiceRecorder, type VoiceSource } from "../voice/VoiceNote";

const REACTION_KEYS = ["heart", "laugh", "wow", "think", "thanks"] as const;

export function useLang(): Lang {
  const { i18n } = useTranslation();
  return i18n.language === "de" ? "de" : "en"; // content language: de or en
}

export function usePartnerName(): string {
  const { t } = useTranslation();
  const { settings } = useSolo();
  return settings.config?.profile.petName || settings.partnerName.trim() || t("solo.partnerDefault");
}

/** Renders an answer value as text in the current language. */
export function AnswerText(props: { q: Question; value: AnswerValue }) {
  const { t } = useTranslation();
  const lang = useLang();
  const v = props.value;
  if (v.kind === "choice") return <>{props.q[lang].options?.[v.index] ?? ""}</>;
  if (v.kind === "scale") {
    const max = props.q.scale?.max ?? 5;
    const label = v.value === (props.q.scale?.min ?? 1) ? props.q[lang].minLabel : v.value === max ? props.q[lang].maxLabel : undefined;
    return (
      <>
        {t("solo.scaleValue", { value: v.value, max })}
        {label ? ` · ${label}` : ""}
      </>
    );
  }
  const sample = /^sample:(\d)$/.exec(v.text);
  return <>{sample ? t(`solo.sample.${sample[1]}`) : v.text}</>;
}

/** Answer input for text, choice and scale questions (F-10). */
export function AnswerForm(props: { q: Question; initial?: AnswerValue; onSubmit: (v: AnswerValue) => void; onCancel?: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const id = useId();
  const loc = props.q[lang];
  const [text, setText] = useState(props.initial?.kind === "text" ? props.initial.text : "");
  const [choice, setChoice] = useState<number | null>(
    props.initial?.kind === "choice" ? props.initial.index : props.initial?.kind === "scale" ? props.initial.value : null,
  );
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (props.q.type === "text") {
      if (!text.trim()) return setError(t("solo.textError"));
      return props.onSubmit({ kind: "text", text: text.trim() });
    }
    if (choice === null) return setError(t("solo.choiceError"));
    props.onSubmit(props.q.type === "choice" ? { kind: "choice", index: choice } : { kind: "scale", value: choice });
  }

  const errorId = `${id}-error`;
  const options =
    props.q.type === "choice"
      ? (loc.options ?? []).map((label, i) => ({ value: i, label }))
      : props.q.type === "scale"
        ? Array.from({ length: (props.q.scale?.max ?? 5) - (props.q.scale?.min ?? 1) + 1 }, (_, i) => {
            const value = (props.q.scale?.min ?? 1) + i;
            return { value, label: String(value) };
          })
        : [];

  return (
    <form className="answer-form" onSubmit={submit} noValidate>
      {props.q.type === "text" ? (
        <>
          <label className="field-label" htmlFor={`${id}-text`}>
            {t("solo.textLabel")}
          </label>
          <textarea
            id={`${id}-text`}
            className="textarea"
            rows={4}
            maxLength={1000}
            value={text}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
          />
        </>
      ) : (
        <fieldset className="options" aria-describedby={error ? errorId : undefined}>
          <legend className="field-label">{t("solo.yourAnswer")}</legend>
          <div className={props.q.type === "scale" ? "option-row" : "option-list"}>
            {options.map((o) => (
              <label key={o.value} className="option">
                <input
                  type="radio"
                  name={`${id}-opt`}
                  value={o.value}
                  checked={choice === o.value}
                  onChange={() => {
                    setChoice(o.value);
                    setError(null);
                  }}
                />
                <span>{o.label}</span>
              </label>
            ))}
          </div>
          {props.q.type === "scale" && (
            <div className="scale-labels" aria-hidden="true">
              <span>{loc.minLabel}</span>
              <span>{loc.maxLabel}</span>
            </div>
          )}
        </fieldset>
      )}
      {error && (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="button-primary">
          {t("solo.save")}
        </button>
        {props.onCancel && (
          <button type="button" className="button-secondary" onClick={props.onCancel}>
            {t("solo.cancel")}
          </button>
        )}
      </div>
    </form>
  );
}

function Reactions(props: { day: DayEntry; partner: string; onReact: (emoji: string | undefined) => void }) {
  const { t } = useTranslation();
  const partner = props.partner;
  return (
    <div className="reactions">
      <div className="reaction-row" role="group" aria-label={t("solo.reactionTitle")}>
        {REACTIONS.map((emoji, i) => {
          const pressed = props.day.myReaction === emoji;
          return (
            <button
              key={emoji}
              type="button"
              className="reaction"
              aria-pressed={pressed}
              aria-label={t(`solo.reaction.${REACTION_KEYS[i]}`)}
              onClick={() => props.onReact(pressed ? undefined : emoji)}
            >
              <span aria-hidden="true">{emoji}</span>
            </button>
          );
        })}
      </div>
      {props.day.partnerReaction && <p className="muted">{t("solo.partnerReaction", { name: partner, emoji: props.day.partnerReaction })}</p>}
    </div>
  );
}

/** Both answers side by side, shown at the same moment (F-11). */
export function RevealedAnswers(props: {
  day: DayEntry;
  q: Question;
  interactive?: boolean;
  /** Couple mode passes the real partner name and its own reaction handler. */
  partnerName?: string;
  onReact?: (emoji: string | undefined) => void;
  /** Couple mode passes server-backed sources; solo uses the note stored on the device. */
  voices?: { mine: VoiceSource | null; partner: VoiceSource | null };
}) {
  const { t } = useTranslation();
  const soloPartner = usePartnerName();
  const { reactToday } = useSolo();
  const partner = props.partnerName ?? soloPartner;
  const voices = props.voices ?? { mine: localVoice(props.day), partner: null };
  const lang = useLang();
  if (!props.day.mine || !props.day.partner) return null;
  return (
    <>
      <div className="reveal-grid">
        <div className="answer-tile reveal-in">
          <p className="answer-who">{t("solo.yourAnswer")}</p>
          <p className="answer-text">
            <AnswerText q={props.q} value={props.day.mine} />
          </p>
          {voices.mine && <VoicePlayer label={t("voice.yours")} source={voices.mine} />}
          {!props.interactive && props.day.myReaction && <p className="answer-reaction">{props.day.myReaction}</p>}
        </div>
        <div className="answer-tile answer-tile-partner reveal-in">
          <p className="answer-who">{t("solo.answerOf", { name: partner })}</p>
          <p className="answer-text">
            <AnswerText q={props.q} value={props.day.partner} />
          </p>
          {voices.partner && <VoicePlayer label={t("voice.of", { name: partner })} source={voices.partner} />}
          {!props.interactive && props.day.partnerReaction && <p className="answer-reaction">{props.day.partnerReaction}</p>}
        </div>
      </div>
      {props.day.revealedBy === "timeout" && <p className="muted">{t("solo.revealedTimeout")}</p>}
      {props.interactive && (
        <>
          <Reactions day={props.day} partner={partner} onReact={props.onReact ?? ((e) => void reactToday(e))} />
          <div className="impulse">
            <p className="impulse-title">
              <span aria-hidden="true">💡 </span>
              {t("solo.impulseTitle")}
            </p>
            <p>{props.q[lang].impulse}</p>
          </div>
        </>
      )}
    </>
  );
}

function localVoice(day: DayEntry): VoiceSource | null {
  const v = day.myVoice;
  return v ? { durationMs: v.durationMs, load: async () => v.blob } : null;
}

/** Optional voice note before the reveal (F-11), in addition to the answer. */
export function VoiceCard(props: {
  partner: string;
  current: VoiceSource | null;
  onSave: (blob: Blob, mime: string, durationMs: number) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const { t } = useTranslation();
  return (
    <Card title={t("voice.title")} icon="🎙️" chip={t("voice.optional")}>
      <p>{t("voice.body", { name: props.partner })}</p>
      <VoiceRecorder current={props.current} onSave={props.onSave} onDelete={props.onDelete} />
    </Card>
  );
}

/** The whole daily ritual for today: answer, wait, reveal, react. */
export function DailyRitual() {
  const { t } = useTranslation();
  const lang = useLang();
  const { today, submitAnswer, revealToday, setVoiceToday } = useSolo();
  const partner = usePartnerName();
  const [editing, setEditing] = useState(false);
  const q = today ? questionById(today.questionId) : undefined;

  useEffect(() => setEditing(false), [today?.date]);

  if (!today || !q) {
    return (
      <Card title={t("solo.yourAnswer")} icon="💭">
        <Skeleton lines={3} label={t("common.loading")} />
      </Card>
    );
  }

  const status = today.revealedAt ? "statusRevealed" : today.mine ? "statusAnswered" : "statusOpen";

  return (
    <div className="grid grid-single">
      <Card title={t("today.dailyTitle")} icon="💭" chip={t(`solo.${status}`)}>
        <p className="question-hero">{q[lang].text}</p>
        {q.status !== "approved" && <p className="draft-note">{t("solo.draftNote")}</p>}
        {today.revealedAt ? (
          <RevealedAnswers day={today} q={q} interactive />
        ) : !today.mine || editing ? (
          <AnswerForm
            key={today.date + String(editing)}
            q={q}
            initial={today.mine}
            onSubmit={(v) => {
              void submitAnswer(v);
              setEditing(false);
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
        <ReportQuestion questionId={q.id} />
      </Card>
      {!today.revealedAt && (
        <VoiceCard
          partner={partner}
          current={localVoice(today)}
          onSave={(blob, mime, durationMs) => setVoiceToday({ blob, mime, durationMs })}
          onDelete={() => setVoiceToday(undefined)}
        />
      )}
      {today.mine && !today.revealedAt && !editing && (
        <Card title={today.partner ? t("solo.bothAnswered") : t("solo.partnerThinking", { name: partner })} icon={today.partner ? "🎉" : "⏳"}>
          {today.partner ? (
            <>
              <p>{t("solo.bothAnsweredBody")}</p>
              <div className="actions">
                <button type="button" className="button-primary button-large" onClick={() => void revealToday()}>
                  {t("solo.reveal")}
                </button>
              </div>
            </>
          ) : (
            <Skeleton lines={2} label={t("solo.partnerThinking", { name: partner })} />
          )}
        </Card>
      )}
      {today.mine && !editing && <QuizHint moment={today.revealedAt ? "revealed" : "waiting"} />}
    </div>
  );
}
