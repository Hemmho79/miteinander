import { navigate } from "../router";
import { useRef, type KeyboardEvent, type ReactNode } from "react";

export function Card(props: { title: string; icon?: string; chip?: string; children: ReactNode; headingLevel?: 2 | 3; id?: string }) {
  const H = props.headingLevel === 3 ? "h3" : "h2";
  return (
    <section className="card" id={props.id}>
      <div className="card-head">
        {props.icon && (
          <span className="card-icon" aria-hidden="true">
            {props.icon}
          </span>
        )}
        <H className="card-title">{props.title}</H>
        {props.chip && <span className="chip">{props.chip}</span>}
      </div>
      <div className="card-body">{props.children}</div>
    </section>
  );
}

/** Loading placeholder (F-86: skeletons, never spinners). */
export function Skeleton(props: { lines?: number; label: string }) {
  const lines = props.lines ?? 3;
  return (
    <div className="skeleton" role="status" aria-label={props.label}>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton-line" />
      ))}
    </div>
  );
}

export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Radio group keyboard pattern: arrows move and select, one tab stop.
  function onKeyDown(e: KeyboardEvent) {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    const step = keys[e.key];
    if (!step) return;
    e.preventDefault();
    const i = props.options.findIndex((o) => o.value === props.value);
    const n = props.options.length;
    const next = props.options[(i + step + n) % n];
    if (!next) return;
    props.onChange(next.value);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus());
  }
  return (
    <div className="segmented" role="radiogroup" aria-label={props.label} ref={ref} onKeyDown={onKeyDown}>
      {props.options.map((o) => {
        const checked = o.value === props.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            className="segmented-option"
            onClick={() => props.onChange(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** A link that looks like a button and navigates inside the app. */
export function LinkButton(props: { href: string; label: string; secondary?: boolean }) {
  return (
    <a
      className={props.secondary ? "button-secondary" : "button-primary"}
      href={props.href}
      onClick={(e) => {
        e.preventDefault();
        navigate(props.href);
      }}
    >
      {props.label}
    </a>
  );
}
