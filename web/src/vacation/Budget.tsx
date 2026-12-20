// Budget per plan (F-99, M17c): private by default (the lower amount applies), a shared pot only
// when both tick. An overview of the planned heart days with rough estimates against the budget.
// Estimates only: nothing is recorded as spent and nobody settles up.
import { useEffect, useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { BUDGET_MAX, PRICE, estimate, restPerDay } from "../../../server/src/shared/budget";
import { OWN_PREFIX, type Budget } from "../../../server/src/shared/ideas";
import type { VacationPlanView } from "../../../server/src/shared/vacation";
import { Card } from "../components/ui";
import { ideaTitle, useCoupleIdeas } from "../ideas/useCoupleIdeas";
import type { VacationBackend } from "./useVacation";

export function BudgetCard(props: { v: VacationBackend; plan: VacationPlanView; partnerName: string; fmtDay: (d: string) => string }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const { v, plan } = props;
  const b = plan.budget;
  const ci = useCoupleIdeas();
  const en = !i18n.language.startsWith("de"); // content exists in de and en; other languages read the English text
  const [amount, setAmount] = useState(b.mine ? String(b.mine.amount) : "");
  const [shared, setShared] = useState(b.mine?.shared ?? false);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setAmount(b.mine ? String(b.mine.amount) : "");
    setShared(b.mine?.shared ?? false);
  }, [b.mine]);
  const eur = (n: number) => new Intl.NumberFormat(i18n.language, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
  const name = props.partnerName;

  const save = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(amount);
    if (amount.trim() === "" || !Number.isInteger(n) || n < 0 || n > BUDGET_MAX) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    void v.setBudget(plan.id, { amount: n, shared });
  };

  // Overview: agreed heart days with their idea and its rough cost.
  const levelOf = (ideaId: string): Budget => (ideaId.startsWith(OWN_PREFIX) ? ci.view?.own.find((o) => o.id === ideaId)?.budget : ci.catalogue.find((i) => i.id === ideaId)?.budget) ?? 0;
  const days = plan.kinds.filter((k) => k.agreed);
  const planned = days.filter((k) => k.idea?.agreed).map((k) => levelOf(k.idea!.id));
  const open = days.length - planned.length;
  const [lo, hi] = estimate(planned);
  const span = (lo: number, hi: number) => (hi === 0 ? t("budget.free") : lo === 0 ? t("budget.upTo", { hi: eur(hi) }) : t("budget.range", { lo: eur(lo), hi: eur(hi) }));
  const range = (l: Budget) => span(PRICE[l][0], PRICE[l][1]);

  let status: string;
  if (b.mode === "none") status = t("budget.none");
  else if (b.mode === "mine") status = t("budget.mine", { amount: eur(b.applies!) });
  else if (b.mode === "lower") status = t("budget.lower", { amount: eur(b.applies!) });
  else status = t("budget.pot", { total: eur(b.pot!.total), mine: eur(b.pot!.mine), partner: eur(b.pot!.partner), name });

  return (
    <Card title={t("budget.title")} icon="💶" chip={t("budget.chip")}>
      <p>{t("budget.intro")}</p>
      <p role="status" className="budget-status">
        {status}
      </p>
      <form className="budget-form" onSubmit={save} noValidate>
        <div className="field">
          <label className="field-label" htmlFor={`${id}-amount`}>
            {t("budget.amountLabel")}
          </label>
          <div className="budget-amount">
            <input
              id={`${id}-amount`}
              className="input"
              type="number"
              inputMode="numeric"
              min={0}
              max={BUDGET_MAX}
              step={10}
              value={amount}
              aria-invalid={invalid}
              aria-describedby={`${id}-hint${invalid ? ` ${id}-err` : ""}`}
              onChange={(e) => setAmount(e.target.value)}
            />
            <span aria-hidden="true">€</span>
          </div>
          <p id={`${id}-hint`} className="field-hint">
            {t("budget.lowerNote")}
          </p>
          {invalid && (
            <p id={`${id}-err`} role="alert" className="field-error">
              {t("budget.invalid")}
            </p>
          )}
        </div>
        <label className="check">
          <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} aria-describedby={`${id}-shared`} />
          <span>{t("budget.sharedLabel")}</span>
        </label>
        <p id={`${id}-shared`} className="field-hint">
          {t("budget.sharedNote", { name })}
        </p>
        <div className="actions">
          <button type="submit" className="button-primary" disabled={v.locked}>
            {t("budget.save")}
          </button>
          {b.mine?.shared && (
            <button type="button" className="button-secondary" onClick={() => void v.setBudget(plan.id, { amount: b.mine!.amount, shared: false })}>
              {t("budget.unshare")}
            </button>
          )}
          {b.mine && (
            <button type="button" className="button-text" onClick={() => void v.setBudget(plan.id, null)}>
              {t("budget.remove")}
            </button>
          )}
        </div>
      </form>

      {days.length > 0 && (
        <section className="budget-overview" aria-labelledby={`${id}-ov`}>
          <h3 id={`${id}-ov`} className="sub-title">
            {t("budget.overview")}
          </h3>
          <ul className="budget-list">
            {days.map((k) => {
              const idea = k.idea?.agreed && ci.view ? ideaTitle(k.idea.id, ci.catalogue, ci.view.own, en) : null;
              return (
                <li key={k.day}>
                  <span>
                    {props.fmtDay(k.day)} · {t(`vacation.kind.${k.kind}`)}
                    {idea ? `: ${idea}` : ""}
                  </span>
                  <span className="budget-cost">{idea ? range(levelOf(k.idea!.id)) : t("budget.open")}</span>
                </li>
              );
            })}
          </ul>
          <p className="budget-sum">{t("budget.estimate", { range: hi === 0 ? eur(0) : span(lo, hi) })}</p>
          {b.applies !== null && (
            <p>
              {(lo + hi) / 2 > b.applies
                ? t("budget.over")
                : open > 0
                  ? t("budget.rest", { count: open, rest: eur(Math.round(restPerDay(b.applies, planned, open))) })
                  : t("budget.fits")}
            </p>
          )}
          <p className="muted small">{t("budget.note")}</p>
        </section>
      )}
    </Card>
  );
}
