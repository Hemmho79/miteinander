// The remote quiz (F-100, M18e): a paired couple plays the same round, each person on their own
// device. The round comes from the server; choices are sent all at once at the end. The other
// person's choices arrive only when both are done (A-02); the result is shown once and then the
// server deletes the round: no history, no score. Plus, usable in the trial.
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton } from "../components/ui";
import { api, ApiFailure, type RemoteQuizRound } from "../couple/api";
import { useCouple } from "../couple/CoupleContext";
import { useCouplePartnerName } from "../couple/ui";
import { QUIZ, kindOf, optionsOf, sameCount, type QuizQuestion } from "./quiz";
import { QuizResultList } from "./Result";

const byId = new Map(QUIZ.map((q) => [q.id, q]));

function useNames(round: RemoteQuizRound | null | undefined) {
  const { t } = useTranslation();
  const couple = useCouple();
  const partner = useCouplePartnerName();
  const me = couple.config?.me.name || t("quiz.you");
  // "who" options in the server's fixed order: the person who started, then the other.
  const whoNames: [string, string] = round?.startedByMe === false ? [partner, me] : [me, partner];
  return { me, partner, whoNames };
}

/** The entry on the quiz page and on "Heute": start a round, or what the open round needs. */
export function RemoteQuizCard(props: { onPlay: () => void; onToday?: boolean }) {
  const { t } = useTranslation();
  const couple = useCouple();
  const round = couple.quiz;
  const { partner } = useNames(round);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plus = couple.plus;
  if (couple.me?.status !== "paired" || round === undefined || plus === null) return null;

  const start = async (kind: "mixed" | "who") => {
    setBusy(true);
    setError(null);
    try {
      couple.setQuiz((await api.remoteQuizStart(kind)).round);
      props.onPlay();
    } catch (e) {
      if (e instanceof ApiFailure && e.code === "plus_required") void couple.refresh();
      else setError(t("quiz.remote.error"));
      // Someone else may have started one in the meantime.
      void couple.refresh();
    } finally {
      setBusy(false);
    }
  };

  if (!round) {
    // On "Heute" only an open round is worth a card.
    if (props.onToday) return null;
    return (
      <Card title={t("quiz.remote.title")} icon="📱" chip={t("quiz.remote.chip")}>
        <p>{t("quiz.remote.body", { name: partner })}</p>
        {plus.plus ? (
          <div className="actions">
            <button type="button" className="button-primary" disabled={busy} onClick={() => void start("mixed")}>
              {t("quiz.remote.start")}
            </button>
            {/* F-15: only "Wer von uns?" questions, both choose at the same time. */}
            <button type="button" className="button-secondary" disabled={busy} onClick={() => void start("who")}>
              {t("quiz.remote.startWho")}
            </button>
          </div>
        ) : (
          <>
            <p className="muted">{t("quiz.remote.plus")}</p>
            <div className="actions">
              <LinkButton href="/plus" label={t("plus.required.open")} secondary />
            </div>
          </>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </Card>
    );
  }

  const state = round.partner ? "result" : round.mine ? "waiting" : "yourTurn";
  if (props.onToday && state === "waiting") return null;
  return (
    <Card title={t(`quiz.remote.${state}Title`, { name: partner })} icon={state === "result" ? "💞" : "📱"}>
      <p role="status">{t(`quiz.remote.${state}Body`, { name: partner })}</p>
      <div className="actions">
        {state !== "waiting" && (
          <button type="button" className={props.onToday ? "button-secondary" : "button-primary"} onClick={props.onPlay}>
            {t(`quiz.remote.${state}Go`)}
          </button>
        )}
        {state !== "result" && !props.onToday && <CancelButton />}
      </div>
    </Card>
  );
}

function CancelButton() {
  const { t } = useTranslation();
  const couple = useCouple();
  return (
    <button
      type="button"
      className="button-text"
      onClick={() =>
        void api
          .remoteQuizCancel()
          .then(() => couple.setQuiz(null))
          .catch(() => undefined)
      }
    >
      {t("quiz.remote.cancel")}
    </button>
  );
}

/** Playing the open round on this device, then the result. */
export function RemoteQuizPlay(props: { onExit: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith("de") ? "de" : "en";
  const couple = useCouple();
  const id = useId();
  // The result stays on the page after the server has deleted the round.
  const [shown, setShown] = useState<RemoteQuizRound | null>(null);
  const round = shown ?? couple.quiz ?? null;
  const { me, partner, whoNames } = useNames(round);
  const questions = useMemo(() => (round?.questionIds ?? []).map((q) => byId.get(q)).filter((q): q is QuizQuestion => Boolean(q)), [round?.questionIds]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const [pick, setPick] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const focus = useRef<HTMLElement | null>(null);
  const seen = useRef(false);

  useEffect(() => {
    focus.current?.focus();
  }, [index, round?.mine, round?.partner]);

  // Once the result is on the screen, tell the server; it deletes the round when both have seen it.
  useEffect(() => {
    if (!round?.partner || !round.mine || seen.current) return;
    seen.current = true;
    setShown(round);
    void api.remoteQuizSeen().catch(() => undefined);
  }, [round]);

  if (!round) {
    return (
      <Card title={t("quiz.remote.goneTitle")} icon="📱">
        <p>{t("quiz.remote.goneBody")}</p>
        <div className="actions">
          <button type="button" className="button-secondary" onClick={props.onExit}>
            {t("quiz.remote.back")}
          </button>
        </div>
      </Card>
    );
  }

  if (round.partner && round.mine) {
    const same = sameCount(round.mine, round.partner);
    return (
      <Card title={t("quiz.resultTitle")} icon="💞">
        <p ref={(el) => void (focus.current = el)} tabIndex={-1} className="question-hero">
          {t("quiz.result", { count: same, total: questions.length })}
        </p>
        <p>{t("quiz.remote.resultNote")}</p>
        <QuizResultList round={questions} a={round.mine} b={round.partner} labels={[me, partner]} whoNames={whoNames} lang={lang} />
        <div className="actions">
          <button type="button" className="button-secondary" onClick={props.onExit}>
            {t("quiz.remote.back")}
          </button>
        </div>
      </Card>
    );
  }

  if (round.mine) {
    return (
      <Card title={t("quiz.remote.waitingTitle", { name: partner })} icon="⏳">
        <p ref={(el) => void (focus.current = el)} tabIndex={-1} role="status">
          {t("quiz.remote.waitingBody", { name: partner })}
        </p>
        <div className="actions">
          <button type="button" className="button-secondary" onClick={props.onExit}>
            {t("quiz.remote.back")}
          </button>
          <CancelButton />
        </div>
      </Card>
    );
  }

  const q = questions[index];
  if (!q) return null;
  const chosen = pick ?? answers[index] ?? null;
  const next = async (e: FormEvent) => {
    e.preventDefault();
    if (chosen === null) return;
    const list = [...answers];
    list[index] = chosen;
    setAnswers(list);
    setPick(null);
    if (index + 1 < questions.length) return setIndex(index + 1);
    try {
      setError(null);
      couple.setQuiz((await api.remoteQuizAnswer(list)).round);
    } catch {
      setError(t("quiz.remote.error"));
      void couple.refresh();
    }
  };
  return (
    <Card title={t("quiz.remote.playTitle")} icon="📱" chip={t("quiz.progress", { n: index + 1, total: questions.length })}>
      <form onSubmit={(e) => void next(e)} className="review-form quiz-form" key={index}>
        <fieldset className="pref-q">
          <legend className="pref-q-label">
            <span ref={(el) => void (focus.current = el)} tabIndex={-1} className="question-hero">
              {q[lang].text}
            </span>
          </legend>
          {kindOf(q) === "fact" && <p className="quiz-kind">{t("quiz.factLabel")}</p>}
          {q.status !== "approved" && <p className="draft-note">{t("solo.draftNote")}</p>}
          <div className="pref-options">
            {optionsOf(q, lang, whoNames).map((o, i) => (
              <label key={i} className={`pref-option${chosen === i ? " is-checked" : ""}`}>
                <input type="radio" name={`${id}-q`} checked={chosen === i} onChange={() => setPick(i)} />
                {o}
              </label>
            ))}
          </div>
        </fieldset>
        {index + 1 === questions.length && <p className="muted">{t("quiz.remote.final", { name: partner })}</p>}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={chosen === null}>
            {index + 1 < questions.length ? t("quiz.next") : t("quiz.remote.send")}
          </button>
          {index > 0 && (
            <button
              type="button"
              className="button-text"
              onClick={() => {
                setPick(null);
                setIndex(index - 1);
              }}
            >
              {t("quiz.back")}
            </button>
          )}
        </div>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Card>
  );
}
