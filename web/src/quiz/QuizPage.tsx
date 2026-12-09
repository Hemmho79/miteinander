// Couple quiz on the web (F-94, M18a): two people take turns at one device. No account, no
// storage, no ranking: names and choices live only in this page's state and are gone on reload.
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton } from "../components/ui";
import { contentMode } from "../solo/questions";
import { useSolo } from "../solo/SoloContext";
import { useCouple } from "../couple/CoupleContext";
import { useCouplePartnerName } from "../couple/ui";
import { QUIZ_ROUND, kindOf, optionsOf, pickRound, quizPool, sameCount, type QuizQuestion } from "./quiz";

type Step = { at: "start" } | { at: "answer"; person: 0 | 1; index: number } | { at: "handover" } | { at: "result" };

export function QuizPage(props: { onboarded: boolean }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language.startsWith("en") ? "en" : "de";
  const solo = useSolo();
  const id = useId();
  const [round, setRound] = useState<QuizQuestion[]>(() => pickRound(quizPool(contentMode())));
  const [names, setNames] = useState(["", ""]);
  // Paired on this device: start with both names; they stay in this page's state only.
  const couple = useCouple();
  const partnerName = useCouplePartnerName();
  const myName = couple.active ? couple.config?.me.name : undefined;
  const prefill = couple.active && couple.config?.partner ? partnerName : undefined;
  useEffect(() => {
    if (!myName || !prefill) return;
    setNames((n) => (n[0] || n[1] ? n : [myName.slice(0, 30), prefill.slice(0, 30)]));
  }, [myName, prefill]);
  const [age, setAge] = useState(false);
  const [ageError, setAgeError] = useState(false);
  const [answers, setAnswers] = useState<[number[], number[]]>([[], []]);
  const [step, setStep] = useState<Step>({ at: "start" });
  const [pick, setPick] = useState<number | null>(null);
  const focus = useRef<HTMLElement | null>(null);
  const setFocus = (el: HTMLElement | null) => {
    focus.current = el;
  };
  const first = useRef(true);
  const ageKnown = solo.settings.ageConfirmed;
  const name = (p: 0 | 1) => names[p]!.trim() || t("quiz.person", { n: p + 1 });
  const opts = (q: QuizQuestion) => optionsOf(q, lang, [name(0), name(1)]);

  // Each step moves the focus to its main text (screen readers, keyboard).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    focus.current?.focus();
  }, [step]);

  const start = (e: FormEvent) => {
    e.preventDefault();
    if (!ageKnown && !age) return setAgeError(true);
    setAnswers([[], []]);
    setPick(null);
    setStep({ at: "answer", person: 0, index: 0 });
  };

  const again = () => {
    setRound(pickRound(quizPool(contentMode())));
    setAnswers([[], []]);
    setPick(null);
    setStep({ at: "answer", person: 0, index: 0 });
  };

  const same = useMemo(() => sameCount(answers[0], answers[1]), [answers]);

  if (step.at === "start") {
    return (
      <div className="grid grid-single">
        <Card title={t("quiz.startTitle")} icon="🎲">
          <p ref={setFocus} tabIndex={-1}>
            {t("quiz.intro", { count: QUIZ_ROUND })}
          </p>
          <form className="answer-form" noValidate onSubmit={start}>
            {([0, 1] as const).map((p) => (
              <div className="field" key={p}>
                <label className="field-label" htmlFor={`${id}-n${p}`}>
                  {t("quiz.nameLabel", { n: p + 1 })}
                </label>
                <input
                  id={`${id}-n${p}`}
                  className="input"
                  maxLength={30}
                  autoComplete="off"
                  value={names[p]}
                  aria-describedby={`${id}-nh`}
                  onChange={(e) => setNames(p === 0 ? [e.target.value, names[1]!] : [names[0]!, e.target.value])}
                />
              </div>
            ))}
            <p id={`${id}-nh`} className="field-hint">
              {t("quiz.nameHint")}
            </p>
            {!ageKnown && (
              <div className="field">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={age}
                    aria-invalid={ageError || undefined}
                    aria-describedby={ageError ? `${id}-age` : undefined}
                    onChange={(e) => {
                      setAge(e.target.checked);
                      setAgeError(false);
                    }}
                  />
                  <span>{t("quiz.age")}</span>
                </label>
                {ageError && (
                  <p id={`${id}-age`} className="field-error" role="alert">
                    {t("quiz.ageError")}
                  </p>
                )}
              </div>
            )}
            <div className="actions">
              <button type="submit" className="button-primary">
                {t("quiz.start")}
              </button>
            </div>
          </form>
          <p className="muted small">{t("quiz.privacy")}</p>
        </Card>
      </div>
    );
  }

  if (step.at === "handover") {
    return (
      <div className="grid grid-single">
        <Card title={t("quiz.handoverTitle")} icon="🤝">
          <p ref={setFocus} tabIndex={-1} className="question-hero">
            {t("quiz.handover", { name: name(1) })}
          </p>
          <p>{t("quiz.handoverNote", { name: name(0) })}</p>
          <div className="actions">
            <button type="button" className="button-primary" onClick={() => setStep({ at: "answer", person: 1, index: 0 })}>
              {t("quiz.handoverGo", { name: name(1) })}
            </button>
          </div>
        </Card>
      </div>
    );
  }

  if (step.at === "result") {
    return (
      <div className="grid grid-single">
        <Card title={t("quiz.resultTitle")} icon="💞">
          <p ref={setFocus} tabIndex={-1} className="question-hero">
            {t("quiz.result", { count: same, total: round.length })}
          </p>
          <p>{t("quiz.resultNote")}</p>
          <ul className="quiz-result">
            {round.map((q, i) => {
              const a = answers[0][i]!;
              const b = answers[1][i]!;
              const o = opts(q);
              const fact = kindOf(q) === "fact";
              return (
                <li key={q.id} className={a === b ? "quiz-item is-same" : "quiz-item"}>
                  <p className="quiz-q">{q[lang].text}</p>
                  {fact && a === b ? null : a === b ? (
                    <p>
                      <span className="chip">{t("quiz.same")}</span> {o[a]}
                    </p>
                  ) : (
                    <ul className="quiz-pair">
                      {([0, 1] as const).map((p) => (
                        <li key={p}>
                          <span className="review-who">{t(kindOf(q) === "who" ? "quiz.whoGuess" : "dayReview.who", { name: name(p) })}</span> {o[p === 0 ? a : b]}
                        </li>
                      ))}
                    </ul>
                  )}
                  {fact && (
                    <div className="quiz-fact">
                      <p>
                        <strong>{t("quiz.factRight", { answer: o[q.answer ?? 0] })}</strong>{" "}
                        {a === q.answer && b === q.answer
                          ? t("quiz.factBoth")
                          : a === b
                            ? t("quiz.factSameWrong", { answer: o[a] })
                            : a === q.answer || b === q.answer
                              ? t("quiz.factOne", { name: a === q.answer ? name(0) : name(1) })
                              : t("quiz.factNone")}
                      </p>
                      {q[lang].note && <p>{q[lang].note}</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="actions">
            <button type="button" className="button-secondary" onClick={again}>
              {t("quiz.again")}
            </button>
          </div>
        </Card>
        <Card title={t("quiz.appTitle")} icon="☀️">
          <p>{t("quiz.appBody")}</p>
          <div className="actions">
            <LinkButton href="/" label={t(props.onboarded ? "quiz.appOpen" : "quiz.appTry")} />
          </div>
        </Card>
      </div>
    );
  }

  const { person, index } = step;
  const q = round[index]!;
  const chosen = pick ?? answers[person][index] ?? null;
  const next = (e: FormEvent) => {
    e.preventDefault();
    if (chosen === null) return;
    const list = [...answers[person]];
    list[index] = chosen;
    const updated: [number[], number[]] = person === 0 ? [list, answers[1]] : [answers[0], list];
    setAnswers(updated);
    setPick(null);
    if (index + 1 < round.length) setStep({ at: "answer", person, index: index + 1 });
    else setStep(person === 0 ? { at: "handover" } : { at: "result" });
  };
  return (
    <div className="grid grid-single">
      <Card title={t("quiz.turn", { name: name(person) })} icon="🎲" chip={t("quiz.progress", { n: index + 1, total: round.length })}>
        <form onSubmit={next} className="review-form quiz-form" key={`${person}-${index}`}>
          <fieldset className="pref-q">
            <legend className="pref-q-label">
              <span ref={setFocus} tabIndex={-1} className="question-hero">
                {q[lang].text}
              </span>
            </legend>
            {kindOf(q) === "fact" && <p className="quiz-kind">{t("quiz.factLabel")}</p>}
            {q.status !== "approved" && <p className="draft-note">{t("solo.draftNote")}</p>}
            <div className="pref-options">
              {opts(q).map((o, i) => (
                <label key={i} className={`pref-option${chosen === i ? " is-checked" : ""}`}>
                  <input type="radio" name={`${id}-q`} checked={chosen === i} onChange={() => setPick(i)} />
                  {o}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="actions">
            <button type="submit" className="button-primary" disabled={chosen === null}>
              {index + 1 < round.length ? t("quiz.next") : t("quiz.done")}
            </button>
            {index > 0 && (
              <button
                type="button"
                className="button-text"
                onClick={() => {
                  setPick(null);
                  setStep({ at: "answer", person, index: index - 1 });
                }}
              >
                {t("quiz.back")}
              </button>
            )}
          </div>
        </form>
      </Card>
    </div>
  );
}
