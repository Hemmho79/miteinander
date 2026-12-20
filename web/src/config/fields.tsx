// Building blocks for the configuration steps: choice lists, consent box, shared value editor.
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type {
  ConfigView,
  SharedField,
  SharedValues,
} from "../../../server/src/shared/config";

/** Weekday name, 0 Sunday to 6 Saturday. */
export function weekdayName(lang: string, day: number): string {
  // 4 January 2026 was a Sunday.
  return new Intl.DateTimeFormat(lang, { weekday: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 0, 4 + day)));
}

export function useDescribeShared() {
  const { t, i18n } = useTranslation();
  return <F extends SharedField>(
    field: F,
    value: SharedValues[F] | undefined,
  ): string => {
    if (!value) return "";
    switch (field) {
      case "relationship": {
        const v = value as SharedValues["relationship"];
        return [v.form ? t(`config.relationship.${v.form}`) : "", v.text ?? ""]
          .filter(Boolean)
          .join(" · ");
      }
      case "dynamic": {
        const v = value as SharedValues["dynamic"];
        return [v.kind ? t(`config.dynamic.${v.kind}`) : "", v.text ?? ""]
          .filter(Boolean)
          .join(" · ");
      }
      case "rituals": {
        const v = value as SharedValues["rituals"];
        const since = v.since
          ? new Intl.DateTimeFormat(i18n.language, {
              day: "numeric",
              month: "long",
              year: "numeric",
            }).format(new Date(`${v.since}T12:00:00`))
          : "";
        return [
          v.time ? t("config.rituals.timeValue", { time: v.time }) : "",
          since ? t("config.rituals.sinceValue", { date: since }) : "",
        ]
          .filter(Boolean)
          .join(" · ");
      }
      case "packs": {
        const v = value as SharedValues["packs"];
        return v.list.map((p) => t(`packs.name.${p}`)).join(", ");
      }
      case "seasons": {
        const v = value as SharedValues["seasons"];
        return v.list.map((s) => t(`seasons.name.${s}`)).join(", ");
      }
      case "meeting": {
        const v = value as SharedValues["meeting"];
        const day = new Intl.DateTimeFormat(i18n.language, { weekday: "short", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${v.date}T12:00:00`));
        return v.time ? t("distance.meetingAt", { date: day, time: v.time, zone: v.tz }) : t("distance.meetingOn", { date: day, zone: v.tz });
      }
      case "distance": {
        const v = value as SharedValues["distance"];
        return t("distance.rangeShown", { range: t(`distance.range.${v.range}`) });
      }
      case "checkin": {
        const v = value as SharedValues["checkin"];
        return t("checkin.dayValue", { day: weekdayName(i18n.language, v.day) });
      }
      case "lock": {
        const v = value as SharedValues["lock"];
        return `${t(`config.place.${v.place}`)} · ${t(`config.hands.${v.hands}`)}`;
      }
    }
    return "";
  };
}

/** Radio list; value "" means nothing chosen. */
export function Choice<T extends string>(props: {
  legend: string;
  options: readonly T[];
  labelKey: string;
  value: T | "";
  onChange: (v: T | "") => void;
  disabled?: boolean;
  row?: boolean;
}) {
  const { t } = useTranslation();
  const name = useId();
  return (
    <fieldset className="options" disabled={props.disabled}>
      <legend className="field-label">{props.legend}</legend>
      <div className={props.row ? "option-wrap" : "option-list"}>
        {props.options.map((o) => (
          <label key={o} className="option">
            <input
              type="radio"
              name={name}
              value={o}
              checked={props.value === o}
              onChange={() => props.onChange(o)}
            />
            <span>{t(`${props.labelKey}.${o as string}` as string)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function TextField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  max?: number;
  multiline?: boolean;
  disabled?: boolean;
  type?: "text" | "time" | "date";
  error?: string | null;
  autoComplete?: string;
}) {
  const id = useId();
  const describedBy =
    [props.hint ? `${id}-hint` : "", props.error ? `${id}-error` : ""]
      .filter(Boolean)
      .join(" ") || undefined;
  const common = {
    id,
    value: props.value,
    disabled: props.disabled,
    maxLength:
      props.type && props.type !== "text" ? undefined : (props.max ?? 40),
    "aria-describedby": describedBy,
    "aria-invalid": props.error ? true : undefined,
    autoComplete: props.autoComplete ?? "off",
    onChange: (e: { target: { value: string } }) =>
      props.onChange(e.target.value),
  };
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {props.label}
      </label>
      {props.hint && (
        <p id={`${id}-hint`} className="muted field-hint">
          {props.hint}
        </p>
      )}
      {props.multiline ? (
        <textarea className="textarea" rows={2} {...common} />
      ) : (
        <input className="input" type={props.type ?? "text"} {...common} />
      )}
      {props.error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {props.error}
        </p>
      )}
    </div>
  );
}

/** N-01: purpose and a separate consent before an optional step. */
export function ConsentBox(props: {
  purpose: string;
  granted: boolean;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="consent">
      <p className="consent-purpose">
        <span aria-hidden="true">ℹ️ </span>
        {props.purpose}
      </p>
      {props.granted ? (
        <p className="muted">{t("config.consentGiven")}</p>
      ) : (
        <label className="check">
          <input
            type="checkbox"
            checked={props.checked}
            onChange={(e) => props.onChange(e.target.checked)}
          />
          <span>{t("config.consentLabel")}</span>
        </label>
      )}
    </div>
  );
}

/** Shows the agreed value, an open proposal (agree or decline) and what the partner sees (F-81 live). */
export function SharedStatus(props: {
  field: SharedField;
  view: ConfigView;
  partner: string;
  solo: boolean;
  onAccept: () => void;
  onReject: () => void;
  onRemove: () => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const describe = useDescribeShared();
  const current = props.view.shared[props.field];
  const p = props.view.proposals[props.field];
  const items: ReactNode[] = [];
  if (current) {
    items.push(
      <div key="current" className="shared-row">
        <p>
          <span className="shared-badge">{t("config.agreed")}</span>{" "}
          {describe(props.field, current)}
        </p>
        <button
          type="button"
          className="button-text"
          onClick={props.onRemove}
          disabled={props.disabled}
        >
          {t("config.removeShared")}
        </button>
      </div>,
    );
  }
  if (p) {
    items.push(
      p.byMe ? (
        <div key="proposal" className="shared-row" role="status">
          <p>
            <span className="shared-badge shared-badge-wait">
              {t("config.waiting")}
            </span>{" "}
            {t("config.waitingFor", {
              name: props.partner,
              value: describe(props.field, p.value as never),
            })}
          </p>
          <button
            type="button"
            className="button-text"
            onClick={props.onReject}
            disabled={props.disabled}
          >
            {t("config.withdraw")}
          </button>
        </div>
      ) : (
        <div
          key="proposal"
          className="shared-row shared-row-incoming"
          role="status"
        >
          <p>
            {t("config.partnerProposes", {
              name: props.partner,
              value: describe(props.field, p.value as never),
            })}
          </p>
          <div className="actions">
            <button
              type="button"
              className="button-primary"
              onClick={props.onAccept}
              disabled={props.disabled}
            >
              {t("config.agree")}
            </button>
            <button
              type="button"
              className="button-secondary"
              onClick={props.onReject}
              disabled={props.disabled}
            >
              {t("config.decline")}
            </button>
          </div>
        </div>
      ),
    );
  }
  if (items.length === 0)
    return (
      <p className="muted">
        {props.solo
          ? t("config.soloAgrees", { name: props.partner })
          : t("config.sharedHint", { name: props.partner })}
      </p>
    );
  return <div className="shared-status">{items}</div>;
}

export function useBusy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { t } = useTranslation();
  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      const code =
        e instanceof Error
          ? ((e as { code?: string }).code ?? e.message)
          : "server";
      setError(
        t(
          `config.error.${["consent_required", "invalid", "invalid_name", "network"].includes(code) ? code : "server"}`,
        ),
      );
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}
