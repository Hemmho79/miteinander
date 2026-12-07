// Renders web/public/icons/icon.svg into the PNG sizes the PWA manifest needs.
// Dev tool, run by hand after changing the SVG: node tools/render-icons.mjs
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const svg = readFileSync("web/public/icons/icon.svg", "utf8");
const out = "web/public/icons";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage();

async function render(file, size, pad) {
  // pad: fraction of empty safe area around the art (maskable icons need ~10 %)
  const inner = Math.round(size * (1 - 2 * pad));
  await page.setViewportSize({ width: size, height: size });
  // Padded (maskable / apple) icons: full-bleed gradient, art without the rounded tile.
  const art = pad ? svg.replace(/<rect id="bg"[^>]*\/>/, "") : svg;
  const bg = pad ? "linear-gradient(135deg,#d9553f,#5b2a5e)" : "transparent";
  await page.setContent(
    `<html><body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${bg}">` +
      `<div style="width:${inner}px;height:${inner}px">${art.replace("<svg ", '<svg width="100%" height="100%" ')}</div></body></html>`,
  );
  await page.screenshot({ path: `${out}/${file}`, omitBackground: !pad });
  console.log(`${out}/${file}`);
}

await render("icon-192.png", 192, 0);
await render("icon-512.png", 512, 0);
await render("icon-maskable-512.png", 512, 0.1);
await render("apple-touch-icon.png", 180, 0.06);
await browser.close();
