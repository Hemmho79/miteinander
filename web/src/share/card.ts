// The share card (M11, F-30, Entscheidung M11-A/B), drawn on the device: question and both
// answers, "Wir" and the date, no names (E-04), no voice notes or reactions. Fixed light colours
// of the app's own palette, the app's own font, nothing loaded from elsewhere.
import type { TFunction } from "i18next";
import type { AnswerValue, Question } from "../solo/logic";

export const CARD = { width: 1080, height: 1350 };
const MAX_ANSWER = 220;
export const FONT = '"Inter Variable", ui-sans-serif, system-ui, sans-serif';
export const C = { bg: "#fff8f5", surface: "#ffffff", text: "#2b1b2e", muted: "#6b5a6e", primary: "#c4432f", plum: "#5b2a5e", chip: "#fbe7e3", border: "#efe2e4" };

/** An answer as plain text; long text answers end with "…". */
export function answerText(q: Question, v: AnswerValue, lang: "de" | "en", t: TFunction): string {
  if (v.kind === "choice") return q[lang].options?.[v.index] ?? "";
  if (v.kind === "scale") {
    const max = q.scale?.max ?? 5;
    const label = v.value === (q.scale?.min ?? 1) ? q[lang].minLabel : v.value === max ? q[lang].maxLabel : undefined;
    return `${t("solo.scaleValue", { value: v.value, max })}${label ? ` · ${label}` : ""}`;
  }
  const sample = /^sample:(\d)$/.exec(v.text);
  const text = (sample ? t(`solo.sample.${sample[1]}`) : v.text).replace(/\s+/g, " ").trim();
  return text.length > MAX_ANSWER ? `${text.slice(0, MAX_ANSWER - 1).trimEnd()}…` : text;
}

/** Breaks text into lines that fit; at most maxLines, the last one ends with "…" if cut. */
export function wrap(measure: (s: string) => number, text: string, width: number, maxLines: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (measure(next) <= width || !line) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const cut = lines.slice(0, maxLines);
  let last = cut[maxLines - 1]!;
  while (last && measure(`${last}…`) > width) last = last.slice(0, -1);
  cut[maxLines - 1] = `${last.trimEnd()}…`;
  return cut;
}

export function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export interface CardInput {
  question: string;
  answers: [string, string];
  /** "Wir · 7. Dezember 2026" */
  byline: string;
  appName: string;
}

export async function drawCard(input: CardInput): Promise<Blob> {
  await document.fonts.load(`700 40px ${FONT}`).catch(() => undefined);
  await document.fonts.load(`500 40px ${FONT}`).catch(() => undefined);
  const canvas = document.createElement("canvas");
  canvas.width = CARD.width;
  canvas.height = CARD.height;
  const ctx = canvas.getContext("2d")!;
  const pad = 88;
  const inner = CARD.width - 2 * pad;

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, CARD.width, CARD.height);
  // A soft coral band at the top, the app's highlight.
  ctx.fillStyle = C.chip;
  ctx.fillRect(0, 0, CARD.width, 18);

  ctx.textBaseline = "top";
  ctx.fillStyle = C.muted;
  ctx.font = `700 34px ${FONT}`;
  ctx.fillText(input.byline, pad, 84);

  // Question and answers as one block, centred between the byline and the name at the bottom.
  const top = 170;
  const bottom = CARD.height - 170;
  const gap = 32;
  const lineH = 54;
  const padY = 40;
  ctx.font = `800 58px ${FONT}`;
  const qLines = wrap((s) => ctx.measureText(s).width, input.question, inner, 5);
  const qH = qLines.length * 72 + 48;
  ctx.font = `500 40px ${FONT}`;
  const maxLines = Math.max(1, Math.floor((bottom - top - qH - gap) / 2 / lineH) - 1);
  const tiles = input.answers.map((a) => wrap((s) => ctx.measureText(s).width, a, inner - 96, maxLines));
  const heights = tiles.map((l) => l.length * lineH + 2 * padY - 14);
  const total = qH + heights[0]! + heights[1]! + gap;
  let y = top + Math.max(0, (bottom - top - total) / 2);

  ctx.fillStyle = C.plum;
  ctx.font = `800 58px ${FONT}`;
  for (const l of qLines) {
    ctx.fillText(l, pad, y);
    y += 72;
  }
  y += 48;

  ctx.font = `500 40px ${FONT}`;
  tiles.forEach((lines, i) => {
    const h = heights[i]!;
    ctx.fillStyle = C.surface;
    rounded(ctx, pad, y, inner, h, 32);
    ctx.fill();
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = C.primary;
    ctx.fillRect(pad, y + 28, 8, h - 56);
    ctx.fillStyle = C.text;
    let ly = y + padY;
    for (const l of lines) {
      ctx.fillText(l, pad + 48, ly);
      ly += lineH;
    }
    y += h + gap;
  });

  ctx.fillStyle = C.primary;
  ctx.font = `800 40px ${FONT}`;
  ctx.fillText(input.appName, pad, CARD.height - 110);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("canvas"))), "image/png"));
}
