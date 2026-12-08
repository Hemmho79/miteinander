// The five configuration steps (F-81). Used in the first-start dialog and, one card each, under "Mehr".
import { createContext, useContext, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import {
  DYNAMICS,
  ORIENTATIONS,
  PRONOUNS,
  partnerLabel,
  RELATIONSHIP_FORMS,
  SALUTATIONS,
  TOPICS,
  type ConfigView,
  type ConsentStep,
  type SharedField,
  type Topic,
} from "../../../server/src/shared/config";
import { Choice, ConsentBox, SharedStatus, TextField, useBusy } from "./fields";
import { useConfig, type ConfigBackend } from "./useConfig";

/** Lets actions inside a step (agree, decline) first store the consent just ticked (N-01). */
export const ConsentCtx = createContext<() => Promise<void>>(async () => undefined);

export type StepMode =
  | {
      kind: "dialog";
      index: number;
      total: number;
      next: () => void;
      skip: () => void;
      end: () => void;
    }
  | { kind: "settings" };

export const STEP_KEYS = [
  "name",
  "pronouns",
  "relationship",
  "dynamic",
  "rituals",
] as const;
export type StepKey = (typeof STEP_KEYS)[number];

const ICONS: Record<StepKey, string> = {
  name: "🙂",
  pronouns: "💬",
  relationship: "💞",
  dynamic: "⚖️",
  rituals: "🕯️",
};

/** Frame of one step: consent (N-01), content, and the step's actions. */
function StepCard(props: {
  step: StepKey;
  mode: StepMode;
  consentStep?: ConsentStep;
  children: (enabled: boolean) => ReactNode;
  onSave: () => Promise<void>;
  partnerLine?: string | null;
}) {
  const { t } = useTranslation();
  const cfg = useConfig();
  const view = cfg.view!;
  const granted = props.consentStep
    ? view.me.consents[props.consentStep]
    : true;
  const [checked, setChecked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const { busy, error, run } = useBusy();
  const enabled = granted || checked;
  const m = props.mode;

  async function save(): Promise<boolean> {
    setSaved(false);
    return run(async () => {
      if (props.consentStep && !granted && checked)
        await cfg.setConsent(props.consentStep, true);
      if (enabled) await props.onSave();
    });
  }

  // The dialog can be ended after step 1 (F-81, A-23); the last step ends it anyway.
  const canEnd =
    m.kind === "dialog" && m.index !== 0 && m.index + 1 !== m.total;
  const chip =
    m.kind === "dialog"
      ? t("config.stepOf", { n: m.index + 1, total: m.total })
      : props.consentStep
        ? t("config.optional")
        : t("config.required");

  return (
    <Card
      title={t(`config.step.${props.step}.title`)}
      icon={ICONS[props.step]}
      chip={chip}
    >
      <form
        className="answer-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save().then((ok) => {
            if (!ok) return;
            if (m.kind === "dialog") m.next();
            else setSaved(true);
          });
        }}
      >
        <p>{t(`config.step.${props.step}.intro`)}</p>
        {props.consentStep && (
          <ConsentBox
            purpose={t(`config.step.${props.step}.purpose`)}
            granted={granted}
            checked={checked}
            onChange={setChecked}
          />
        )}
        <ConsentCtx.Provider
          value={async () => {
            if (props.consentStep && !granted && checked)
              await cfg.setConsent(props.consentStep, true);
          }}
        >
          <fieldset className="step-fields" disabled={!enabled || busy}>
            <legend className="visually-hidden">
              {t(`config.step.${props.step}.title`)}
            </legend>
            {props.children(enabled)}
          </fieldset>
        </ConsentCtx.Provider>
        {props.partnerLine && (
          <p className="partner-live" role="status">
            <span aria-hidden="true">👀 </span>
            {props.partnerLine}
          </p>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button
            type="submit"
            className="button-primary"
            disabled={busy}
            aria-busy={busy || undefined}
          >
            {m.kind === "settings"
              ? t("more.save")
              : m.index + 1 === m.total
                ? t("config.complete")
                : t("config.next")}
          </button>
          {m.kind === "dialog" && props.consentStep && (
            <button
              type="button"
              className="button-secondary"
              onClick={m.skip}
              disabled={busy}
            >
              {t("config.skip")}
            </button>
          )}
          {canEnd && (
            <button
              type="button"
              className="button-text"
              onClick={m.end}
              disabled={busy}
            >
              {t("config.end")}
            </button>
          )}
        </div>
        {m.kind === "settings" && (
          <p className="muted" role="status">
            {saved ? t("config.saved") : ""}
          </p>
        )}
        {m.kind === "settings" && props.consentStep && granted && (
          <div className="revoke">
            {confirmRevoke ? (
              <>
                <p>{t("config.revokeConfirm")}</p>
                <div className="actions">
                  <button
                    type="button"
                    className="button-danger"
                    onClick={() =>
                      void run(() =>
                        cfg.setConsent(props.consentStep!, false),
                      ).then(() => setConfirmRevoke(false))
                    }
                  >
                    {t("config.revokeYes")}
                  </button>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setConfirmRevoke(false)}
                  >
                    {t("solo.cancel")}
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="button-text"
                onClick={() => setConfirmRevoke(true)}
              >
                {t("config.revoke")}
              </button>
            )}
          </div>
        )}
      </form>
    </Card>
  );
}

/** The partner as the app calls them (pet name, nickname, name); `real` for the name itself, e.g. next to their nickname. */
export function usePartnerName(view: ConfigView, real = false): string {
  const { t } = useTranslation();
  if (!view.partner) return t("couple.partnerFallback");
  return real
    ? view.partner.name
    : partnerLabel(view.partner.name, view.partner.profile, view.me.profile);
}

/** Proposes a shared value when it differs from the agreed one and the open proposal. */
export async function proposeIfChanged<F extends SharedField>(
  cfg: ConfigBackend,
  field: F,
  value: Parameters<ConfigBackend["propose"]>[1] | null,
) {
  const view = cfg.view!;
  if (!value) return;
  const json = JSON.stringify(value);
  if (
    JSON.stringify(view.shared[field]) === json ||
    JSON.stringify(view.proposals[field]?.value) === json
  )
    return;
  await cfg.propose(field, value as never);
}

export function Shared(props: { field: SharedField }) {
  const cfg = useConfig();
  const view = cfg.view!;
  const ensureConsent = useContext(ConsentCtx);
  const { run, busy, error } = useBusy();
  return (
    <>
      <SharedStatus
        field={props.field}
        view={view}
        partner={usePartnerName(view)}
        solo={cfg.mode === "solo"}
        disabled={busy}
        onAccept={() =>
          void run(async () => {
            await ensureConsent();
            await cfg.accept(props.field);
          })
        }
        onReject={() => void run(() => cfg.reject(props.field))}
        onRemove={() => void run(() => cfg.remove(props.field))}
      />
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

// ---------- Step 1: name, nickname, pet name (required: name) ----------

export function NameStep(props: { mode: StepMode }) {
  const { t } = useTranslation();
  const cfg = useConfig();
  const view = cfg.view!;
  const partner = usePartnerName(view, true);
  const pp = view.partner?.profile;
  const [name, setName] = useState(view.me.name);
  const [nickname, setNickname] = useState(view.me.profile.nickname ?? "");
  const [petName, setPetName] = useState(view.me.profile.petName ?? "");
  const [hide, setHide] = useState(Boolean(view.me.profile.hidePetName));
  const [nameError, setNameError] = useState<string | null>(null);

  const lines = [
    pp?.nickname
      ? t("config.live.nickname", { name: partner, nickname: pp.nickname })
      : "",
    cfg.mode === "couple" && view.partner && pp?.petName
      ? t("config.live.petName", { name: partner, petName: pp.petName })
      : "",
  ].filter(Boolean);

  return (
    <StepCard
      step="name"
      mode={props.mode}
      partnerLine={lines.join(" ") || null}
      onSave={async () => {
        if (!name.trim()) {
          setNameError(t("couple.nameError"));
          throw new Error("invalid_name");
        }
        setNameError(null);
        if (name.trim() !== view.me.name) await cfg.setName(name);
        const patch: Record<string, unknown> = {};
        if (nickname.trim() !== (view.me.profile.nickname ?? ""))
          patch["nickname"] = nickname;
        if (petName.trim() !== (view.me.profile.petName ?? ""))
          patch["petName"] = petName;
        if (hide !== Boolean(view.me.profile.hidePetName))
          patch["hidePetName"] = hide;
        if (Object.keys(patch).length) await cfg.setProfile(patch);
      }}
    >
      {() => (
        <>
          <TextField
            label={t("couple.nameLabel")}
            hint={t("config.nameHint")}
            value={name}
            onChange={setName}
            error={nameError}
            autoComplete="given-name"
          />
          <TextField
            label={t("config.nicknameLabel")}
            hint={t("config.nicknameHint", { name: partner })}
            value={nickname}
            onChange={setNickname}
          />
          <TextField
            label={t("config.petNameLabel", { name: partner })}
            hint={t("config.petNameHint")}
            value={petName}
            onChange={setPetName}
          />
          {cfg.mode === "couple" && pp?.petName && (
            <label className="check">
              <input
                type="checkbox"
                checked={hide}
                onChange={(e) => setHide(e.target.checked)}
              />
              <span>{t("config.hidePetName", { petName: pp.petName })}</span>
            </label>
          )}
        </>
      )}
    </StepCard>
  );
}

// ---------- Step 2: salutation and pronouns ----------

export function PronounsStep(props: { mode: StepMode }) {
  const { t } = useTranslation();
  const cfg = useConfig();
  const view = cfg.view!;
  const partner = usePartnerName(view);
  const p = view.me.profile;
  const [salutation, setSalutation] = useState<
    (typeof SALUTATIONS)[number] | ""
  >(p.salutation ?? "");
  const [pronouns, setPronouns] = useState<(typeof PRONOUNS)[number] | "">(
    p.pronouns ?? "",
  );
  const [custom, setCustom] = useState(p.pronounsCustom ?? "");
  const pp = view.partner?.profile;
  const partnerPronouns = pp?.pronouns
    ? pp.pronouns === "custom"
      ? pp.pronounsCustom
      : t(`config.pronouns.${pp.pronouns}`)
    : null;
  return (
    <StepCard
      step="pronouns"
      consentStep="pronouns"
      mode={props.mode}
      partnerLine={
        partnerPronouns
          ? t("config.live.pronouns", {
              name: partner,
              pronouns: partnerPronouns,
            })
          : null
      }
      onSave={() =>
        cfg.setProfile({
          salutation: salutation || null,
          pronouns: pronouns || null,
          pronounsCustom: pronouns === "custom" ? custom || null : null,
        })
      }
    >
      {() => (
        <>
          <Choice
            legend={t("config.salutationLegend")}
            options={SALUTATIONS}
            labelKey="config.salutation"
            value={salutation}
            onChange={setSalutation}
            row
          />
          <Choice
            legend={t("config.pronounsLegend")}
            options={PRONOUNS}
            labelKey="config.pronouns"
            value={pronouns}
            onChange={setPronouns}
            row
          />
          {pronouns === "custom" && (
            <TextField
              label={t("config.pronounsCustom")}
              value={custom}
              onChange={setCustom}
            />
          )}
          <p className="muted">{t("config.neutralNote")}</p>
        </>
      )}
    </StepCard>
  );
}

// ---------- Step 3: own orientation, shared relationship form ----------

export function RelationshipStep(props: { mode: StepMode }) {
  const { t } = useTranslation();
  const cfg = useConfig();
  const view = cfg.view!;
  const partner = usePartnerName(view);
  const p = view.me.profile;
  const [orientation, setOrientation] = useState<
    (typeof ORIENTATIONS)[number] | ""
  >(p.orientation ?? "");
  const [orientationText, setOrientationText] = useState(
    p.orientationText ?? "",
  );
  const cur = view.proposals.relationship?.byMe
    ? view.proposals.relationship.value
    : view.shared.relationship;
  const [form, setForm] = useState<(typeof RELATIONSHIP_FORMS)[number] | "">(
    (cur as { form?: (typeof RELATIONSHIP_FORMS)[number] } | undefined)?.form ??
      "",
  );
  const [text, setText] = useState(
    (cur as { text?: string } | undefined)?.text ?? "",
  );
  const pp = view.partner?.profile;
  const partnerOrientation = pp?.orientation
    ? [t(`config.orientation.${pp.orientation}`), pp.orientationText]
        .filter(Boolean)
        .join(" · ")
    : null;
  return (
    <StepCard
      step="relationship"
      consentStep="relationship"
      mode={props.mode}
      partnerLine={
        partnerOrientation
          ? t("config.live.orientation", {
              name: partner,
              orientation: partnerOrientation,
            })
          : null
      }
      onSave={async () => {
        await cfg.setProfile({
          orientation: orientation || null,
          orientationText: orientationText || null,
        });
        await proposeIfChanged(
          cfg,
          "relationship",
          form || text.trim()
            ? { ...(form ? { form } : {}), ...(text.trim() ? { text } : {}) }
            : null,
        );
      }}
    >
      {() => (
        <>
          <h3 className="sub-title">{t("config.ownPart")}</h3>
          <Choice
            legend={t("config.orientationLegend")}
            options={ORIENTATIONS}
            labelKey="config.orientation"
            value={orientation}
            onChange={setOrientation}
            row
          />
          <TextField
            label={t("config.freeText")}
            value={orientationText}
            onChange={setOrientationText}
            max={300}
          />
          <h3 className="sub-title">{t("config.sharedPart")}</h3>
          <Choice
            legend={t("config.relationshipLegend")}
            options={RELATIONSHIP_FORMS}
            labelKey="config.relationship"
            value={form}
            onChange={setForm}
            row
          />
          <TextField
            label={t("config.freeText")}
            value={text}
            onChange={setText}
            max={300}
            multiline
          />
          <Shared field="relationship" />
        </>
      )}
    </StepCard>
  );
}

// ---------- Step 4: dynamic and roles (shared) ----------

export function DynamicStep(props: { mode: StepMode }) {
  const { t } = useTranslation();
  const cfg = useConfig();
  const view = cfg.view!;
  const cur = (
    view.proposals.dynamic?.byMe
      ? view.proposals.dynamic.value
      : view.shared.dynamic
  ) as { kind?: (typeof DYNAMICS)[number]; text?: string } | undefined;
  const [kind, setKind] = useState<(typeof DYNAMICS)[number] | "">(
    cur?.kind ?? "",
  );
  const [text, setText] = useState(cur?.text ?? "");
  return (
    <StepCard
      step="dynamic"
      consentStep="dynamic"
      mode={props.mode}
      onSave={() =>
        proposeIfChanged(
          cfg,
          "dynamic",
          kind || text.trim()
            ? { ...(kind ? { kind } : {}), ...(text.trim() ? { text } : {}) }
            : null,
        )
      }
    >
      {() => (
        <>
          <Choice
            legend={t("config.dynamicLegend")}
            options={DYNAMICS}
            labelKey="config.dynamic"
            value={kind}
            onChange={setKind}
          />
          <TextField
            label={t("config.freeText")}
            value={text}
            onChange={setText}
            max={300}
            multiline
          />
          <Shared field="dynamic" />
        </>
      )}
    </StepCard>
  );
}

// ---------- Step 5: rituals (shared) and excluded topics (own, anonymous) ----------

export function RitualsStep(props: { mode: StepMode }) {
  const { t } = useTranslation();
  const cfg = useConfig();
  const view = cfg.view!;
  const cur = (
    view.proposals.rituals?.byMe
      ? view.proposals.rituals.value
      : view.shared.rituals
  ) as { time?: string; since?: string } | undefined;
  const [time, setTime] = useState(cur?.time ?? "");
  const [since, setSince] = useState(cur?.since ?? "");
  const [topics, setTopics] = useState<Topic[]>(
    view.me.profile.excludedTopics ?? [],
  );
  return (
    <StepCard
      step="rituals"
      consentStep="rituals"
      mode={props.mode}
      onSave={async () => {
        await cfg.setProfile({ excludedTopics: topics.length ? topics : null });
        await proposeIfChanged(
          cfg,
          "rituals",
          time || since
            ? { ...(time ? { time } : {}), ...(since ? { since } : {}) }
            : null,
        );
      }}
    >
      {() => (
        <>
          <h3 className="sub-title">{t("config.sharedPart")}</h3>
          <TextField
            label={t("config.rituals.time")}
            type="time"
            value={time}
            onChange={setTime}
          />
          <TextField
            label={t("config.rituals.since")}
            type="date"
            value={since}
            onChange={setSince}
          />
          <Shared field="rituals" />
          <h3 className="sub-title">{t("config.topicsTitle")}</h3>
          <fieldset className="options">
            <legend className="field-label">{t("config.topicsLegend")}</legend>
            <p className="muted">{t("config.topicsHint")}</p>
            <div className="option-wrap">
              {TOPICS.map((topic) => (
                <label key={topic} className="option">
                  <input
                    type="checkbox"
                    checked={topics.includes(topic)}
                    onChange={(e) =>
                      setTopics((cur) =>
                        e.target.checked
                          ? [...cur, topic]
                          : cur.filter((x) => x !== topic),
                      )
                    }
                  />
                  <span>{t(`config.topics.${topic}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}
    </StepCard>
  );
}

export const STEP_COMPONENTS: Record<
  StepKey,
  (props: { mode: StepMode }) => React.JSX.Element
> = {
  name: NameStep,
  pronouns: PronounsStep,
  relationship: RelationshipStep,
  dynamic: DynamicStep,
  rituals: RitualsStep,
};
