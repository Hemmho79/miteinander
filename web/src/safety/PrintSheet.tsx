// Print sheet of the data export (F-44, M13): the same own content as the JSON file, laid out for
// paper. The system print dialog saves it as PDF, so no PDF library and no server is involved
// (decision C). Voice notes are listed only; their sound is in the JSON file. Nothing of the other
// person is on the sheet, not even the name.
import { PREF_ANSWERS, PREF_ITEMS, type PrefAnswers, type Travel } from "../../../server/src/shared/preferences";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { CONSENT_STEPS, SHARED_FIELDS, type ConsentStep, type OwnProfile } from "../../../server/src/shared/config";
import type { AnswerValue, Variant } from "../solo/logic";
import { questionText } from "../solo/logic";
import { questionById } from "../solo/questions";
import { AnswerText, useLang } from "../solo/ui";
import { useDescribeShared } from "../config/fields";
import type { ServerExport } from "../couple/api";

/** Own profile as readable lines; shared with "Was wird geteilt?" (F-40). */
export function profileLines(t: TFunction, name: string, p: OwnProfile): string[] {
  const out = [t("safety.shared.name", { value: name })];
  if (p.nickname) out.push(t("safety.shared.nickname", { value: p.nickname }));
  if (p.petName) out.push(t("safety.shared.petName", { value: p.petName }));
  if (p.salutation && p.salutation !== "none") out.push(t("safety.shared.salutation", { value: t(`config.salutation.${p.salutation}`) }));
  if (p.pronouns && p.pronouns !== "none")
    out.push(t("safety.shared.pronouns", { value: p.pronouns === "custom" ? (p.pronounsCustom ?? "") : t(`config.pronouns.${p.pronouns}`) }));
  if (p.orientation && p.orientation !== "none")
    out.push(t("safety.shared.orientation", { value: [t(`config.orientation.${p.orientation}`), p.orientationText].filter(Boolean).join(" · ") }));
  if (p.timeZone) out.push(t("safety.shared.timeZone", { value: p.timeZone.replace(/_/g, " ") }));
  if (p.reachableFrom && p.reachableTo) out.push(t("safety.shared.reachable", { from: p.reachableFrom, to: p.reachableTo }));
  return out;
}

export interface PrintData {
  exportedAt: string;
  couple: ServerExport | null;
  solo: { date: string; questionId: string; answer: AnswerValue; voice?: { durationMs: number } }[];
  soloVacation: { from: string; to: string; wishes: string[]; confirmed: string[] | null }[];
  soloPreferences?: PrefAnswers | null;
  soloTravel?: Travel | null;
}

export function PrintSheet(props: { data: PrintData }) {
  const { t, i18n } = useTranslation();
  const lang = useLang();
  const describe = useDescribeShared();
  const d = props.data;
  const c = d.couple;
  const long = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long", year: "numeric" });
  const day = (s: string) => long.format(new Date(`${s}T12:00:00`));
  const secs = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.round((ms % 60_000) / 1000)).padStart(2, "0")}`;
  const voiceByDate = new Map((c?.voiceNotes ?? []).map((v) => [v.date, v.durationMs]));
  const answers: { date: string; questionId: string; variant: Variant; answer: AnswerValue; reaction?: string | null; voiceMs?: number }[] = [
    ...(c?.answers ?? []).map((a) => ({ date: a.date, questionId: a.questionId, variant: a.variant ?? ("a" as Variant), answer: a.answer, reaction: a.myReaction, voiceMs: voiceByDate.get(a.date) })),
    ...d.solo.map((a) => ({ date: a.date, questionId: a.questionId, variant: "a" as Variant, answer: a.answer, voiceMs: a.voice?.durationMs })),
  ].sort((x, y) => x.date.localeCompare(y.date));
  const shared = c ? SHARED_FIELDS.filter((f) => c.sharedAgreed[f] !== undefined) : [];
  const vacation = c?.vacation ?? d.soloVacation;
  const prefs = (c ? c.preferences : d.soloPreferences) ?? null;
  const travel = (c ? c.travel : d.soloTravel) ?? null;

  return (
    <section className="print-sheet" aria-hidden="true">
      <header className="print-head">
        <h2>{t("safety.export.printTitle")}</h2>
        <p>{t("safety.export.printDate", { date: long.format(new Date(d.exportedAt)) })}</p>
        <p className="print-note">{t("safety.export.printOwnOnly")}</p>
      </header>

      {c && (
        <section className="print-block">
          <h3>{t("safety.export.printProfile")}</h3>
          <ul>
            {profileLines(t, c.me.name, c.me.profile).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <h4>{t("safety.export.printConsents")}</h4>
          <ul>
            {CONSENT_STEPS.map((s: ConsentStep) => (
              <li key={s}>
                {t(`config.step.${s}.title`)}: {c.me.consents[s] ? t("safety.export.yes") : t("safety.export.no")}
              </li>
            ))}
          </ul>
          <h4>{t("safety.export.printShared")}</h4>
          {shared.length ? (
            <ul>
              {shared.map((f) => (
                <li key={f}>{describe(f, c.sharedAgreed[f] as never)}</li>
              ))}
            </ul>
          ) : (
            <p>{t("safety.export.printSharedNone")}</p>
          )}
          {(c.reminder || c.google) && (
            <>
              <h4>{t("safety.export.printSettings")}</h4>
              <ul>
                {c.reminder && (
                  <li>
                    {c.reminder.enabled
                      ? t("safety.export.printReminderOn", { time: c.reminder.time, zone: c.reminder.timeZone.replace(/_/g, " ") })
                      : t("safety.export.printReminderOff")}
                  </li>
                )}
                {c.google && <li>{c.google.linked ? t("safety.export.printGoogleOn") : t("safety.export.printGoogleOff")}</li>}
              </ul>
            </>
          )}
        </section>
      )}

      <section className="print-block">
        <h3>{t("safety.export.printAnswers", { count: answers.length })}</h3>
        {answers.length === 0 && <p>{t("safety.export.printNoAnswers")}</p>}
        {answers.map((a, i) => {
          const q = questionById(a.questionId);
          return (
            <article key={`${a.date}-${i}`}>
              <h4>
                {day(a.date)} · {q ? questionText(q, lang, a.variant) : a.questionId}
              </h4>
              <p>{q ? <AnswerText q={q} value={a.answer} /> : ""}</p>
              {(a.reaction || a.voiceMs) && (
                <p className="print-meta">
                  {[a.reaction ? t("safety.export.printReaction", { emoji: a.reaction }) : "", a.voiceMs ? t("safety.export.printVoice", { duration: secs(a.voiceMs) }) : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </article>
          );
        })}
      </section>

      {vacation.length > 0 && (
        <section className="print-block">
          <h3>{t("safety.export.printVacation")}</h3>
          <ul>
            {vacation.map((v) => (
              <li key={`${v.from}-${v.to}`}>
                {t("safety.export.printPlan", { from: day(v.from), to: day(v.to), wishes: v.wishes.length })}
                {v.confirmed ? ` · ${t("safety.export.printPlanDone", { days: v.confirmed.length })}` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}
      {prefs && Object.keys(prefs).length > 0 && (
        <section className="print-block">
          <h3>{t("prefs.title")}</h3>
          <ul>
            {PREF_ANSWERS.map((a) => {
              const list = PREF_ITEMS.filter((i) => prefs[i.id] === a).map((i) => t(`prefs.item.${i.id}`));
              return list.length ? (
                <li key={a}>
                  {t(`prefs.answer.${a}`)}: {list.join(", ")}
                </li>
              ) : null;
            })}
            {travel && travel.modes.length > 0 && (
              <li>
                {t("prefs.travel.title")}: {travel.modes.map((m) => t(`prefs.travel.mode.${m}`)).join(", ")}
                {travel.maxTime !== null && `, ${t(`prefs.travel.upTo${travel.maxTime}`)}`}
              </li>
            )}
          </ul>
        </section>
      )}
      <p className="print-note">{t("safety.export.printFooter")}</p>
    </section>
  );
}
