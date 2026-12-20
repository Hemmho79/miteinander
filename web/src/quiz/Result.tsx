// The result list of a quiz round, shared by the quiz on one device and the remote quiz (F-100).
// a and b are the two people's choices in the round's order; labels say whose they are; whoNames
// are the options of "who" questions in their fixed order.
import { useTranslation } from "react-i18next";
import { kindOf, optionsOf, type QuizQuestion } from "./quiz";

export function QuizResultList(props: {
  round: readonly QuizQuestion[];
  a: readonly number[];
  b: readonly number[];
  labels: readonly [string, string];
  whoNames: readonly [string, string];
  lang: "de" | "en";
}) {
  const { t } = useTranslation();
  const { lang } = props;
  return (
    <ul className="quiz-result">
      {props.round.map((q, i) => {
        const a = props.a[i]!;
        const b = props.b[i]!;
        const o = optionsOf(q, lang, props.whoNames as [string, string]);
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
                    <span className="review-who">{t(kindOf(q) === "who" ? "quiz.whoGuess" : "dayReview.who", { name: props.labels[p] })}</span> {o[p === 0 ? a : b]}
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
                        ? t("quiz.factOne", { name: a === q.answer ? props.labels[0] : props.labels[1] })
                        : t("quiz.factNone")}
                </p>
                {q[lang].note && <p>{q[lang].note}</p>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
