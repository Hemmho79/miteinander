// Own questions (M24, F-16): one person asks the other a question of their own, both answer it.
// The other person's answer arrives only once both have answered (A-02). Either person can take
// a question away for both at any time ("Lieber nicht"); nothing is kept.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Card, LinkButton, Skeleton } from "../components/ui";
import { TextField } from "../config/fields";
import { api, ApiFailure, type OwnQuestion } from "./api";
import { useCouple } from "./CoupleContext";
import { useCouplePartnerName } from "./ui";
import { useErrorText } from "./Pairing";

const QUESTION_MAX = 280;
const ANSWER_MAX = 2000;

export function useOwnQuestions() {
  const { ownTick, me } = useCouple();
  const [list, setList] = useState<OwnQuestion[] | null>(null);
  const paired = me?.status === "paired";
  useEffect(() => {
    if (!paired) return;
    let alive = true;
    void api.ownQuestions().then(
      (r) => alive && setList(r.questions),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [ownTick, paired]);
  return [list, setList] as const;
}

/** On "Heute": only when a question waits for this person's answer, or a new result is there. */
export function OwnQuestionsToday() {
  const { t } = useTranslation();
  const partner = useCouplePartnerName();
  const [list] = useOwnQuestions();
  const waiting = (list ?? []).filter((q) => q.mine === null).length;
  if (!waiting) return null;
  return (
    <Card title={t("own.todayTitle")} icon="✍️">
      <p>{t("own.todayBody", { count: waiting, name: partner })}</p>
      <div className="actions">
        <LinkButton href="/fragen" label={t("own.open")} />
      </div>
    </Card>
  );
}

/** In "Mehr" under playing together: the way in. */
export function OwnQuestionsEntry() {
  const { t } = useTranslation();
  const { me } = useCouple();
  const partner = useCouplePartnerName();
  if (me?.status !== "paired") return null;
  return (
    <Card title={t("own.title")} icon="✍️">
      <p>{t("own.intro", { name: partner })}</p>
      <div className="actions">
        <LinkButton href="/fragen" label={t("own.open")} />
      </div>
    </Card>
  );
}

export function OwnQuestionsPage() {
  const { t } = useTranslation();
  const couple = useCouple();
  const partner = useCouplePartnerName();
  const errorText = useErrorText();
  const [list, setList] = useOwnQuestions();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const run = useCallback(
    async (call: () => Promise<{ questions: OwnQuestion[] }>, done?: string) => {
      setBusy(true);
      setError(null);
      setStatus(null);
      try {
        setList((await call()).questions);
        if (done) setStatus(done);
        return true;
      } catch (e) {
        if (e instanceof ApiFailure && e.code === "too_many") setError(t("own.tooMany"));
        else if (e instanceof ApiFailure && e.code === "plus_required") setError(t("own.plus"));
        else setError(errorText(e));
        void api.ownQuestions().then((r) => setList(r.questions), () => undefined);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [errorText, setList, t],
  );

  if (couple.me?.status !== "paired") {
    return (
      <Card title={t("own.title")} icon="✍️">
        <p>{t("own.notPaired")}</p>
      </Card>
    );
  }

  const ask = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return setError(t("own.empty"));
    if (await run(() => api.ownAsk(text.trim()), t("own.asked", { name: partner }))) setText("");
  };

  const forMe = (list ?? []).filter((q) => q.mine === null);
  const waiting = (list ?? []).filter((q) => q.mine !== null && q.partner === null);
  const revealed = (list ?? []).filter((q) => q.partner !== null);

  return (
    <div className="grid">
      <Card title={t("own.askTitle")} icon="✍️">
        <p>{t("own.intro", { name: partner })}</p>
        <form className="answer-form" noValidate onSubmit={(e) => void ask(e)}>
          <TextField label={t("own.askLabel")} hint={t("own.askHint", { max: QUESTION_MAX, name: partner })} value={text} onChange={setText} max={QUESTION_MAX} multiline />
          <div className="actions">
            <button type="submit" className="button-primary" disabled={busy} aria-busy={busy || undefined}>
              {t("own.ask")}
            </button>
          </div>
        </form>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        {status && (
          <p className="muted" role="status">
            {status}
          </p>
        )}
      </Card>
      {list === null ? (
        <Card title={t("own.title")} icon="✍️">
          <Skeleton lines={2} label={t("common.loading")} />
        </Card>
      ) : list.length === 0 ? (
        <Card title={t("own.emptyTitle")} icon="✍️">
          <p>{t("own.emptyBody")}</p>
        </Card>
      ) : null}
      {forMe.map((q) => (
        <AnswerCard key={q.id} q={q} partner={partner} busy={busy} onAnswer={(v) => run(() => api.ownAnswer(q.id, v))} onDelete={() => void run(() => api.ownDelete(q.id), t("own.deleted"))} />
      ))}
      {waiting.map((q) => (
        <Card key={q.id} title={q.text} icon="⏳">
          <p className="muted small">{q.byMe ? t("own.byMe") : t("own.byPartner", { name: partner })}</p>
          <p className="muted">{t("own.yourAnswer")}</p>
          <p className="answer-text">{q.mine}</p>
          <p role="status">{t("own.waiting", { name: partner })}</p>
          <DeleteButton byMe={q.byMe} busy={busy} onDelete={() => void run(() => api.ownDelete(q.id), t("own.deleted"))} />
        </Card>
      ))}
      {revealed.map((q) => (
        <Card key={q.id} title={q.text} icon="💞">
          <p className="muted small">{q.byMe ? t("own.byMe") : t("own.byPartner", { name: partner })}</p>
          <p className="muted">{t("own.yourAnswer")}</p>
          <p className="answer-text">{q.mine}</p>
          <p className="muted">{t("own.partnerAnswer", { name: partner })}</p>
          <p className="answer-text">{q.partner}</p>
          <DeleteButton byMe busy={busy} onDelete={() => void run(() => api.ownDelete(q.id), t("own.deleted"))} />
        </Card>
      ))}
    </div>
  );
}

function AnswerCard(props: { q: OwnQuestion; partner: string; busy: boolean; onAnswer: (v: string) => Promise<boolean>; onDelete: () => void }) {
  const { t } = useTranslation();
  const [value, setValue] = useState("");
  const [empty, setEmpty] = useState(false);
  const { q } = props;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return setEmpty(true);
    setEmpty(false);
    if (await props.onAnswer(value.trim())) setValue("");
  };
  return (
    <Card title={q.text} icon="💭">
      <p className="muted small">{q.byMe ? t("own.byMe") : t("own.byPartner", { name: props.partner })}</p>
      {q.partnerDone && <p>{t("own.partnerDone", { name: props.partner })}</p>}
      <form className="answer-form" noValidate onSubmit={(e) => void submit(e)}>
        <TextField label={t("own.answerLabel")} hint={t("own.answerHint")} value={value} onChange={setValue} max={ANSWER_MAX} multiline error={empty ? t("own.answerEmpty") : null} />
        <div className="actions">
          <button type="submit" className="button-primary" disabled={props.busy} aria-busy={props.busy || undefined}>
            {t("own.answer")}
          </button>
          <DeleteButton byMe={q.byMe} busy={props.busy} onDelete={props.onDelete} inline />
        </div>
      </form>
    </Card>
  );
}

function DeleteButton(props: { byMe: boolean; busy: boolean; onDelete: () => void; inline?: boolean }) {
  const { t } = useTranslation();
  const button = (
    <button type="button" className="button-text" disabled={props.busy} onClick={props.onDelete}>
      {props.byMe ? t("own.delete") : t("own.decline")}
    </button>
  );
  return props.inline ? button : <div className="actions">{button}</div>;
}
