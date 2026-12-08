// Voice note (F-11): optional, in addition to the answer. Recording starts only on an explicit tap.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export const VOICE_MAX_MS = 60_000;
const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];

export interface VoiceSource {
  durationMs: number;
  load: () => Promise<Blob>;
}

export function canRecord(): boolean {
  return typeof window !== "undefined" && "MediaRecorder" in window && Boolean(navigator.mediaDevices?.getUserMedia);
}

function pickMime(): string | undefined {
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported?.(m));
}

export function formatDuration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Loads the audio only when asked, then shows the native player (keyboard and screen reader friendly). */
export function VoicePlayer(props: { label: string; source: VoiceSource }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const duration = formatDuration(props.source.durationMs);
  if (url) {
    return (
      <div className="voice-player">
        <audio controls autoPlay src={url} aria-label={t("voice.playerLabel", { who: props.label, duration })} />
      </div>
    );
  }
  return (
    <div className="voice-player">
      <button
        type="button"
        className="button-secondary voice-play"
        disabled={state === "loading"}
        aria-busy={state === "loading" || undefined}
        onClick={() => {
          setState("loading");
          props.source
            .load()
            .then((blob) => setUrl(URL.createObjectURL(blob)))
            .catch(() => setState("error"));
        }}
      >
        <span aria-hidden="true">▶</span>
        {t("voice.play", { who: props.label, duration })}
      </button>
      {state === "error" && (
        <p className="field-error" role="alert">
          {t("voice.loadError")}
        </p>
      )}
    </div>
  );
}

/** Record, listen, replace or delete the own note for today. */
export function VoiceRecorder(props: {
  current: VoiceSource | null;
  onSave: (blob: Blob, mime: string, durationMs: number) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<"idle" | "recording" | "saving">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<{ recorder: MediaRecorder; stream: MediaStream; started: number; timer: number } | null>(null);

  // Never keep the microphone open when the view goes away.
  useEffect(
    () => () => {
      const r = rec.current;
      if (r) {
        window.clearInterval(r.timer);
        r.recorder.ondataavailable = null;
        r.recorder.onstop = null;
        if (r.recorder.state !== "inactive") r.recorder.stop();
        r.stream.getTracks().forEach((tr) => tr.stop());
      }
    },
    [],
  );

  if (!canRecord()) return <p className="muted">{t("voice.unsupported")}</p>;

  async function start() {
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError(t("voice.denied"));
      return;
    }
    const mime = pickMime();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32_000 });
    } catch {
      stream.getTracks().forEach((tr) => tr.stop());
      setError(t("voice.unsupported"));
      return;
    }
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const r = rec.current;
      rec.current = null;
      stream.getTracks().forEach((tr) => tr.stop());
      if (!r) return;
      window.clearInterval(r.timer);
      const durationMs = Math.min(performance.now() - r.started, VOICE_MAX_MS);
      const type = (recorder.mimeType || mime || "audio/webm").replace(/\s+/g, "");
      const blob = new Blob(chunks, { type });
      if (durationMs < 500 || blob.size === 0) {
        setPhase("idle");
        setError(t("voice.tooShort"));
        return;
      }
      setPhase("saving");
      props
        .onSave(blob, type, durationMs)
        .catch(() => setError(t("voice.saveError")))
        .finally(() => setPhase("idle"));
    };
    const started = performance.now();
    const timer = window.setInterval(() => {
      const ms = performance.now() - started;
      setElapsed(ms);
      if (ms >= VOICE_MAX_MS && recorder.state === "recording") recorder.stop();
    }, 250);
    rec.current = { recorder, stream, started, timer };
    setElapsed(0);
    recorder.start(1000);
    setPhase("recording");
  }

  const stop = () => rec.current?.recorder.state === "recording" && rec.current.recorder.stop();

  return (
    <div className="voice-recorder">
      {phase === "recording" ? (
        <>
          <p className="voice-live" role="status">
            <span className="voice-dot" aria-hidden="true" />
            {t("voice.recording", { time: formatDuration(elapsed), max: formatDuration(VOICE_MAX_MS) })}
          </p>
          <div className="actions">
            <button type="button" className="button-primary" onClick={stop}>
              {t("voice.stop")}
            </button>
          </div>
        </>
      ) : (
        <>
          {props.current && <VoicePlayer key={props.current.durationMs} label={t("voice.yours")} source={props.current} />}
          <div className="actions">
            <button type="button" className="button-secondary" disabled={phase === "saving"} aria-busy={phase === "saving" || undefined} onClick={() => void start()}>
              {phase === "saving" ? t("couple.busy") : props.current ? t("voice.recordAgain") : t("voice.record")}
            </button>
            {props.current && phase === "idle" && (
              <button
                type="button"
                className="button-secondary"
                onClick={() => {
                  setError(null);
                  props.onDelete().catch(() => setError(t("voice.saveError")));
                }}
              >
                {t("voice.delete")}
              </button>
            )}
          </div>
        </>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
