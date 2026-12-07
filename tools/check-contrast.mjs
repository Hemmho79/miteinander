// Checks the colour tokens in web/public/theme.css against WCAG 2.2 AA (N-09).
// Text pairs need 4.5:1. Exits non-zero on any failure.
import { readFileSync } from "node:fs";

const css = readFileSync("web/public/theme.css", "utf8");

// Light tokens: first :root block. Dark tokens: the [data-theme="dark"] block.
function tokens(block) {
  const out = {};
  for (const m of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)) out[m[1]] = m[2];
  return out;
}
const light = tokens(css.match(/^:root\s*\{([\s\S]*?)\}/m)[1]);
const dark = tokens(css.match(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\}/)[1]);

const lum = (hex) => {
  const c = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const pairs = [
  ["text", "bg"], ["text", "surface"],
  ["text-muted", "bg"], ["text-muted", "surface"],
  ["primary", "bg"], ["primary", "surface"],
  ["on-primary", "primary"],
  ["plum", "bg"], ["plum", "surface"],
  ["danger", "bg"], ["danger", "surface"],
];

let failed = 0;
for (const [name, t] of [["light", light], ["dark", dark]]) {
  for (const [fg, bg] of pairs) {
    const r = ratio(t[`color-${fg}`], t[`color-${bg}`]);
    const ok = r >= 4.5;
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${name.padEnd(5)} ${fg} on ${bg}: ${r.toFixed(2)}`);
  }
}
if (failed) {
  console.error(`${failed} pair(s) below 4.5:1`);
  process.exit(1);
}
