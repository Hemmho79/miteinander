// "Wie war's?" for a past heart day (F-99, M17c): three steps and an optional sentence per person.
// The other answer shows only once both answered (A-02 rule); until then only that it exists.
import { useEffect, useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { RATINGS, REVIEW_NOTE_MAX, type Rating, type VacationPlanView } from "../../../server/src/shared/vacation";
import type { VacationBackend } from "../vacation/useVacation";

export const RATING_ICON: Record<Rating, string> = { good: "😊", ok: "🙂", notAgain: "🙅" };

/** Today on this device, as YYYY-MM-DD. */
export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function DayReview(props: { v: VacationBackend; plan: VacationPlanView; day: string; partnerName: string }) {
  const { t } = useTranslation();
  const id = useId();
  const r = props.plan.reviews.find((x) => x.day === props.day) ?? null;
  const [rating, setRating] = useState<Rating | null>(r?.mine?.rating ?? null);
  const [note, setNote] = useState(r?.mine?.note ?? "");
  const [editing, setEditing] = useState(!r?.mine);
  useEffect(() => {
    setRating(r?.mine?.rating ?? null);
    setNote(r?.mine?.note ?? "");
    setEditing(!r?.mine);
  }, [props.day, r?.mine]);
  const name = props.partnerName;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (rating) void props.v.setReview(props.plan.id, props.day, { rating, note });
  };

  return (
    <section className="day-review" aria-labelledby={`${id}-h`}>
      <h4 id={`${id}-h`} className="sub-title">
        {t("dayReview.title")}
      </h4>
      {r?.mine && r.partner && (
        <ul className="review-both">
          <li>
            <span className="review-who">{t("dayReview.who", { name: t("dayReview.you") })}</span> <span aria-hidden="true">{RATING_ICON[r.mine.rating]} </span>
            {t(`dayReview.rating.${r.mine.rating}`)}
            {r.mine.note && <q>{r.mine.note}</q>}
          </li>
          <li>
            <span className="review-who">{t("dayReview.who", { name })}</span> <span aria-hidden="true">{RATING_ICON[r.partner.rating]} </span>
            {t(`dayReview.rating.${r.partner.rating}`)}
            {r.partner.note && <q>{r.partner.note}</q>}
          </li>
        </ul>
      )}
      {r?.mine && r.partner && (r.mine.rating === "notAgain" || r.partner.rating === "notAgain") && <p className="muted small">{t("dayReview.hidden")}</p>}
      {r?.mine && !r.partner && <p role="status">{t("dayReview.waiting", { name })}</p>}
      {!r?.mine && r?.partnerAnswered && <p>{t("dayReview.partnerAnswered", { name })}</p>}
      {editing ? (
        <form onSubmit={save} className="review-form">
          <fieldset className="pref-q">
            <legend className="pref-q-label">{t("dayReview.question")}</legend>
            <div className="pref-options">
              {RATINGS.map((x) => (
                <label key={x} className={`pref-option${rating === x ? " is-checked" : ""}`}>
                  <input type="radio" name={`${id}-rating`} value={x} checked={rating === x} onChange={() => setRating(x)} />
                  <span aria-hidden="true">{RATING_ICON[x]}</span> {t(`dayReview.rating.${x}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="field">
            <label className="field-label" htmlFor={`${id}-note`}>
              {t("dayReview.noteLabel")}
            </label>
            <textarea id={`${id}-note`} className="textarea" rows={2} maxLength={REVIEW_NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby={`${id}-hint`} />
            <p id={`${id}-hint`} className="field-hint">
              {t("dayReview.noteHint", { name })}
            </p>
          </div>
          <div className="actions">
            <button type="submit" className="button-primary" disabled={!rating}>
              {t("dayReview.save")}
            </button>
            {r?.mine && (
              <button type="button" className="button-text" onClick={() => setEditing(false)}>
                {t("dayReview.cancel")}
              </button>
            )}
          </div>
        </form>
      ) : (
        <div className="actions">
          <button type="button" className="button-text" onClick={() => setEditing(true)}>
            {t("dayReview.change")}
          </button>
          <button type="button" className="button-text" onClick={() => void props.v.setReview(props.plan.id, props.day, null)}>
            {t("dayReview.remove")}
          </button>
        </div>
      )}
    </section>
  );
}
