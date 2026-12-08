// Closing ritual (F-83). Placeholder animation until the generated videos exist:
// a lock with both names is hung on a railing and locked, the key is thrown away.
// Names are drawn on the device, never part of a video file.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Card } from "../components/ui";
import {
  LOCK_HANDS,
  LOCK_PLACES,
  lockName,
  type ConfigView,
  type SharedValues,
} from "../../../server/src/shared/config";
import { navigate } from "../router";
import { Choice, SharedStatus, useBusy, useDescribeShared } from "./fields";
import { useConfig, useNames } from "./useConfig";

export const RITUAL_SEEN_KEY = "mt.ritualSeen";
const DEFAULT_LOCK: SharedValues["lock"] = {
  place: "cologne",
  hands: "neutral",
};

const SKY: Record<SharedValues["lock"]["place"], [string, string]> = {
  cologne: ["#3b2a5c", "#e58f7b"],
  riverside: ["#2c5d8a", "#a7d3e8"],
  harbor: ["#1f4e5a", "#f2c48d"],
  forest: ["#24452f", "#9cc59a"],
  mountain: ["#4a5d7a", "#e9eef5"],
};
const HAND_WIDTH: Record<SharedValues["lock"]["hands"], [number, number]> = {
  neutral: [1, 1],
  female: [0.86, 0.86],
  male: [1.14, 1.14],
  mixed: [0.86, 1.14],
};

export function lockNames(view: ConfigView): [string, string] {
  return [
    lockName(view.me.name, view.me.profile),
    view.partner ? lockName(view.partner.name, view.partner.profile) : "",
  ];
}

/** The scene as SVG. `animated` plays the ritual once; otherwise the final state. */
export function LockScene(props: {
  names: [string, string];
  lock: SharedValues["lock"];
  animated?: boolean;
  faded?: boolean;
  label: string;
  small?: boolean;
}) {
  const [a, b] = SKY[props.lock.place];
  const [wl, wr] = HAND_WIDTH[props.lock.hands];
  const id = `sky-${props.lock.place}`;
  return (
    <svg
      className={`lock-scene${props.animated ? " lock-animated" : ""}${props.faded ? " lock-faded" : ""}${props.small ? " lock-small" : ""}`}
      viewBox="0 0 320 200"
      role="img"
      aria-label={props.label}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={a} />
          <stop offset="1" stopColor={b} />
        </linearGradient>
      </defs>
      <rect width="320" height="200" fill={`url(#${id})`} />
      {/* water / ground */}
      <rect y="150" width="320" height="50" fill="#000" opacity="0.18" />
      {/* railing with other couples' locks */}
      <g className="railing">
        <rect x="0" y="96" width="320" height="5" rx="2" fill="#2a2a2e" />
        <rect x="0" y="136" width="320" height="4" rx="2" fill="#2a2a2e" />
        {Array.from({ length: 9 }, (_, i) => (
          <rect
            key={i}
            x={i * 40 + 6}
            y="96"
            width="4"
            height="44"
            fill="#2a2a2e"
          />
        ))}
        {[24, 58, 96, 214, 252, 288].map((x, i) => (
          <g key={x} transform={`translate(${x} 101)`} opacity="0.75">
            <path
              d="M3 0 v-4 a5 5 0 0 1 10 0 v4"
              fill="none"
              stroke="#8b8b93"
              strokeWidth="2"
            />
            <rect
              y="0"
              width="16"
              height="12"
              rx="2"
              fill={
                [
                  "#c9a227",
                  "#b55d4c",
                  "#6f8fb3",
                  "#7aa36b",
                  "#a875b5",
                  "#d08a3c",
                ][i]
              }
            />
          </g>
        ))}
      </g>
      {/* hands */}
      <g className="hands" fill="#d9b8a0" stroke="#000" strokeOpacity="0.15">
        <ellipse
          className="hand hand-left"
          cx="118"
          cy="156"
          rx={20 * wl}
          ry="28"
        />
        <ellipse
          className="hand hand-right"
          cx="202"
          cy="156"
          rx={20 * wr}
          ry="28"
        />
      </g>
      {/* our lock */}
      <g className="our-lock">
        <path
          className="shackle"
          d="M144 104 v-10 a16 16 0 0 1 32 0 v10"
          fill="none"
          stroke="#c7c7cf"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <rect
          x="132"
          y="104"
          width="56"
          height="46"
          rx="8"
          fill="#e0b84a"
          stroke="#9c7a22"
          strokeWidth="2"
        />
        <text x="160" y="122" textAnchor="middle" className="lock-text">
          {props.names[0]}
        </text>
        <text
          x="160"
          y="133"
          textAnchor="middle"
          className="lock-text lock-amp"
        >
          &amp;
        </text>
        <text x="160" y="145" textAnchor="middle" className="lock-text">
          {props.names[1]}
        </text>
      </g>
      {/* the key */}
      <g className="key">
        <circle
          cx="0"
          cy="0"
          r="5"
          fill="none"
          stroke="#e0b84a"
          strokeWidth="3"
        />
        <path
          d="M5 0 h14 m-4 0 v5 m-4 -5 v4"
          stroke="#e0b84a"
          strokeWidth="3"
          fill="none"
        />
      </g>
    </svg>
  );
}

/** Full ritual page: scene, choice of place and hands (shared, F-82), replay. */
export function RitualPage() {
  const { t } = useTranslation();
  const cfg = useConfig();
  const names = useNames();
  const describe = useDescribeShared();
  const [run, setRun] = useState(0);
  const { busy, error, run: act } = useBusy();
  const view = cfg.view;
  const current = view?.shared.lock ?? DEFAULT_LOCK;
  const mine = view?.proposals.lock?.byMe ? view.proposals.lock.value : null;
  const [place, setPlace] = useState<SharedValues["lock"]["place"] | "">(
    (mine as SharedValues["lock"] | null)?.place ?? current.place,
  );
  const [hands, setHands] = useState<SharedValues["lock"]["hands"] | "">(
    (mine as SharedValues["lock"] | null)?.hands ?? current.hands,
  );
  useEffect(() => {
    try {
      localStorage.setItem(RITUAL_SEEN_KEY, "1");
    } catch {
      /* storage unavailable */
    }
  }, []);
  if (!view) return null;
  const lock = lockNames(view);
  const partner = names.partner;

  return (
    <div className="grid grid-single">
      <section className="card card-hero" aria-labelledby="ritual-hero-title">
        <div className="hero-head">
          <p className="hero-eyebrow">
            {t("ritual.heroEyebrow", { a: lock[0], b: lock[1] })}
          </p>
          <span className="chip hero-chip">{t("ritual.placeholderChip")}</span>
          <h2 className="hero-title" id="ritual-hero-title">
            {t("ritual.title")}
          </h2>
          <p className="hero-body">{t("ritual.heroBody")}</p>
        </div>
        <div className="card-body hero-content">
          <LockScene
            key={run}
            names={lock}
            lock={current}
            animated
            label={t("ritual.sceneLabel", {
              a: lock[0],
              b: lock[1],
              place: describe("lock", current),
            })}
          />
          <p className="muted">{t("ritual.placeholderNote")}</p>
          <div className="actions">
            <button
              type="button"
              className="button-secondary"
              onClick={() => setRun((r) => r + 1)}
            >
              {t("ritual.replay")}
            </button>
            <button
              type="button"
              className="button-primary"
              onClick={() => navigate("/")}
            >
              {t("ritual.toApp")}
            </button>
          </div>
        </div>
      </section>
      <Card title={t("ritual.chooseTitle")} icon="📍">
        <p>{t("ritual.chooseBody", { name: partner })}</p>
        <form
          className="answer-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!place || !hands) return;
            if (
              place === current.place &&
              hands === current.hands &&
              view.shared.lock
            )
              return;
            void act(() => cfg.propose("lock", { place, hands }));
          }}
        >
          <Choice
            legend={t("ritual.placeLegend")}
            options={LOCK_PLACES}
            labelKey="config.place"
            value={place}
            onChange={setPlace}
            row
          />
          <Choice
            legend={t("ritual.handsLegend")}
            options={LOCK_HANDS}
            labelKey="config.hands"
            value={hands}
            onChange={setHands}
            row
          />
          <SharedStatus
            field="lock"
            view={view}
            partner={partner}
            solo={cfg.mode === "solo"}
            disabled={busy}
            onAccept={() => void act(() => cfg.accept("lock"))}
            onReject={() => void act(() => cfg.reject("lock"))}
            onRemove={() => void act(() => cfg.remove("lock"))}
          />
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="button-secondary" disabled={busy}>
              {cfg.mode === "solo" ? t("ritual.apply") : t("ritual.propose")}
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}

/** F-84: current lock active, earlier versions faded, newest first. */
export function LockHistory() {
  const { t, i18n } = useTranslation();
  const cfg = useConfig();
  const describe = useDescribeShared();
  const view = cfg.view;
  if (!view || view.versions.length === 0) return null;
  const fmt = new Intl.DateTimeFormat(i18n.language, {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <Card title={t("ritual.historyTitle")} icon="🗝️">
      <ol className="lock-history">
        {view.versions.map((v, i) => {
          const lock = v.shared.lock ?? DEFAULT_LOCK;
          const names: [string, string] = [v.names[0] ?? "", v.names[1] ?? ""];
          const details = (["relationship", "dynamic", "rituals"] as const)
            .map((f) => describe(f, v.shared[f] as never))
            .filter(Boolean);
          return (
            <li
              key={v.version}
              className={
                i === 0 ? "lock-version lock-version-current" : "lock-version"
              }
            >
              <LockScene
                names={names}
                lock={lock}
                faded={i > 0}
                small
                label={t(i === 0 ? "ritual.currentLock" : "ritual.oldLock", {
                  a: names[0],
                  b: names[1],
                })}
              />
              <div>
                <p className="lock-version-title">
                  {i === 0
                    ? t("ritual.current")
                    : t("ritual.version", { n: v.version })}{" "}
                  · {fmt.format(new Date(v.createdAt))}
                </p>
                <p>{t("ritual.names", { a: names[0], b: names[1] })}</p>
                <p className="muted">{describe("lock", lock)}</p>
                {details.length > 0 && (
                  <p className="muted">{details.join(" · ")}</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
