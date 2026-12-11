// More cards drawn on the device (M18c, F-94): bridge days, a date match, a year in hearts.
// Same look as the share card (M11): the app's own light palette and font, nothing loaded from
// elsewhere, no names. The server never sees a card.
import { C, CARD, FONT, rounded, wrap } from "./card";

async function canvas() {
  await document.fonts.load(`800 40px ${FONT}`).catch(() => undefined);
  await document.fonts.load(`500 40px ${FONT}`).catch(() => undefined);
  const el = document.createElement("canvas");
  el.width = CARD.width;
  el.height = CARD.height;
  const ctx = el.getContext("2d")!;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, CARD.width, CARD.height);
  ctx.fillStyle = C.chip;
  ctx.fillRect(0, 0, CARD.width, 18);
  ctx.textBaseline = "top";
  return { el, ctx };
}

function blob(el: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => el.toBlob((b) => (b ? resolve(b) : reject(new Error("canvas"))), "image/png"));
}

const PAD = 88;
const INNER = CARD.width - 2 * PAD;

function header(ctx: CanvasRenderingContext2D, byline: string, title: string): number {
  ctx.fillStyle = C.muted;
  ctx.font = `700 34px ${FONT}`;
  ctx.fillText(byline, PAD, 84);
  ctx.fillStyle = C.plum;
  ctx.font = `800 64px ${FONT}`;
  let y = 160;
  for (const l of wrap((s) => ctx.measureText(s).width, title, INNER, 3)) {
    ctx.fillText(l, PAD, y);
    y += 78;
  }
  return y + 32;
}

function footer(ctx: CanvasRenderingContext2D, appName: string, note?: string) {
  ctx.fillStyle = C.primary;
  ctx.font = `800 40px ${FONT}`;
  ctx.fillText(appName, PAD, CARD.height - 110);
  if (note) {
    ctx.fillStyle = C.muted;
    ctx.font = `500 26px ${FONT}`;
    const lines = wrap((s) => ctx.measureText(s).width, note, INNER, 2);
    lines.forEach((l, i) => ctx.fillText(l, PAD, CARD.height - 190 + i * 34));
  }
}

/** A tile with a bold first line and a muted second one. */
const TILE = 124;
const TILE_GAP = 18;

function tile(ctx: CanvasRenderingContext2D, y: number, main: string, sub: string, h = TILE): number {
  ctx.fillStyle = C.surface;
  rounded(ctx, PAD, y, INNER, h, 28);
  ctx.fill();
  ctx.strokeStyle = C.border;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = C.primary;
  ctx.fillRect(PAD, y + 24, 8, h - 48);
  ctx.fillStyle = C.text;
  ctx.font = `800 40px ${FONT}`;
  ctx.fillText(wrap((s) => ctx.measureText(s).width, main, INNER - 80, 1)[0]!, PAD + 44, y + 22);
  ctx.fillStyle = C.muted;
  ctx.font = `500 32px ${FONT}`;
  ctx.fillText(wrap((s) => ctx.measureText(s).width, sub, INNER - 80, 1)[0]!, PAD + 44, y + 74);
  return y + h + TILE_GAP;
}

export interface BridgesCardInput {
  byline: string;
  title: string;
  /** As many as fit are drawn; `more(n)` sums up the rest. */
  items: { main: string; sub: string }[];
  more: (n: number) => string;
  note: string;
  appName: string;
}

export async function drawBridgesCard(input: BridgesCardInput): Promise<Blob> {
  const { el, ctx } = await canvas();
  let y = header(ctx, input.byline, input.title);
  // Room above the note and the name at the bottom, with a line for "and n more".
  const limit = CARD.height - 220 - 56;
  const fits = Math.max(1, Math.floor((limit - y + TILE_GAP) / (TILE + TILE_GAP)));
  const shown = input.items.length > fits ? input.items.slice(0, fits) : input.items;
  for (const it of shown) y = tile(ctx, y, it.main, it.sub);
  if (shown.length < input.items.length) {
    ctx.fillStyle = C.muted;
    ctx.font = `700 32px ${FONT}`;
    ctx.fillText(input.more(input.items.length - shown.length), PAD, y + 4);
  }
  footer(ctx, input.appName, input.note);
  return blob(el);
}

/** A heart of the given width, its top edge at y. */
function heart(ctx: CanvasRenderingContext2D, cx: number, y: number, w: number) {
  const h = w * 0.9;
  ctx.fillStyle = C.primary;
  ctx.beginPath();
  ctx.moveTo(cx, y + h * 0.3);
  ctx.bezierCurveTo(cx, y, cx - w / 2, y, cx - w / 2, y + h * 0.3);
  ctx.bezierCurveTo(cx - w / 2, y + h * 0.6, cx, y + h * 0.8, cx, y + h);
  ctx.bezierCurveTo(cx, y + h * 0.8, cx + w / 2, y + h * 0.6, cx + w / 2, y + h * 0.3);
  ctx.bezierCurveTo(cx + w / 2, y, cx, y, cx, y + h * 0.3);
  ctx.fill();
}

export interface MatchCardInput {
  byline: string;
  /** "Samstag, 20. November 2026" */
  date: string;
  kind: string;
  idea: string | null;
  appName: string;
}

export async function drawMatchCard(input: MatchCardInput): Promise<Blob> {
  const { el, ctx } = await canvas();
  ctx.fillStyle = C.muted;
  ctx.font = `700 34px ${FONT}`;
  ctx.fillText(input.byline, PAD, 84);
  // A heart as a shape (an emoji would depend on the device's fonts), then the day.
  heart(ctx, CARD.width / 2, 250, 220);
  ctx.textAlign = "center";
  ctx.fillStyle = C.plum;
  ctx.font = `800 64px ${FONT}`;
  let y = 520;
  for (const l of wrap((s) => ctx.measureText(s).width, input.date, INNER, 2)) {
    ctx.fillText(l, CARD.width / 2, y);
    y += 80;
  }
  ctx.fillStyle = C.primary;
  ctx.font = `800 52px ${FONT}`;
  ctx.fillText(input.kind, CARD.width / 2, y + 30);
  if (input.idea) {
    ctx.fillStyle = C.text;
    ctx.font = `500 42px ${FONT}`;
    let iy = y + 140;
    for (const l of wrap((s) => ctx.measureText(s).width, input.idea, INNER - 40, 3)) {
      ctx.fillText(l, CARD.width / 2, iy);
      iy += 56;
    }
  }
  ctx.textAlign = "left";
  footer(ctx, input.appName);
  return blob(el);
}

export interface YearCardInput {
  byline: string;
  title: string;
  /** Big number and label, e.g. ["212", "Fragen gemeinsam aufgedeckt"]. */
  figures: [string, string][];
  line: string | null;
  appName: string;
}

export async function drawYearCard(input: YearCardInput): Promise<Blob> {
  const { el, ctx } = await canvas();
  let y = header(ctx, input.byline, input.title) + 10;
  // Up to five figures (M28): from four on smaller, so all fit above the footer.
  const compact = input.figures.length > 3;
  for (const [n, label] of input.figures) {
    ctx.fillStyle = C.primary;
    ctx.font = `800 ${compact ? 84 : 120}px ${FONT}`;
    ctx.fillText(n, PAD, y);
    ctx.fillStyle = C.text;
    ctx.font = `600 ${compact ? 34 : 40}px ${FONT}`;
    ctx.fillText(wrap((s) => ctx.measureText(s).width, label, INNER, 1)[0]!, PAD, y + (compact ? 96 : 132));
    y += compact ? 160 : 220;
  }
  if (input.line) {
    ctx.fillStyle = C.plum;
    ctx.font = `700 44px ${FONT}`;
    for (const l of wrap((s) => ctx.measureText(s).width, input.line, INNER, 2)) {
      ctx.fillText(l, PAD, y);
      y += 56;
    }
  }
  footer(ctx, input.appName);
  return blob(el);
}
