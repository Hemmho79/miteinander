// Translation gap check (F-63, A-07).
// 1. de.json and en.json have the same keys, no empty values, the same {{placeholders}}.
// 2. Every t("key") used in web/src exists; for t(`prefix.${x}`) the prefix exists.
// 3. No visible text hard-coded in JSX (allowlist for the wordmark).
// Exits non-zero on any finding.
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const LOCALES = ["de", "en", "fr"];
const SRC = "web/src";
const ALLOWED_JSX_TEXT = new Set(["mit", "einander"]); // brand wordmark, same in every language

const problems = [];
const flat = (obj, prefix = "", out = {}) => {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") flat(v, key, out);
    else out[key] = v;
  }
  return out;
};
const dicts = Object.fromEntries(
  LOCALES.map((l) => [l, flat(JSON.parse(readFileSync(`${SRC}/locales/${l}.json`, "utf8")))]),
);
const placeholders = (s) => [...String(s).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort().join(",");

const allKeys = new Set(LOCALES.flatMap((l) => Object.keys(dicts[l])));
for (const key of allKeys) {
  for (const l of LOCALES) {
    const v = dicts[l][key];
    if (v === undefined) problems.push(`${l}: missing key ${key}`);
    else if (typeof v !== "string" || v.trim() === "") problems.push(`${l}: empty value for ${key}`);
  }
  const ph = LOCALES.map((l) => placeholders(dicts[l][key] ?? ""));
  if (new Set(ph).size > 1) problems.push(`placeholders differ for ${key}: ${ph.join(" | ")}`);
}

const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(f)) files.push(p);
  }
})(SRC);

let used = 0;
for (const file of files) {
  const code = readFileSync(file, "utf8");
  for (const m of code.matchAll(/\bt\(\s*"([\w.-]+)"/g)) {
    used++;
    if (!allKeys.has(m[1]) && !allKeys.has(`${m[1]}_other`)) problems.push(`${file}: unknown key ${m[1]}`);
  }
  for (const m of code.matchAll(/\bt\(\s*`([\w.-]*)\$\{/g)) {
    used++;
    if (![...allKeys].some((k) => k.startsWith(m[1]))) problems.push(`${file}: no keys with prefix ${m[1]}`);
  }
  if (file.endsWith(".tsx")) {
    // Text directly between JSX tags, e.g. <p>Hello</p>
    for (const m of code.matchAll(/(?<![=-])>\s*([^<>{}\n]*[A-Za-zÄÖÜäöüß][^<>{}\n]*?)\s*</g)) {
      const text = m[1].trim();
      if (!text || ALLOWED_JSX_TEXT.has(text) || /^[\w$.?]+$/.test(text) && /[.?]/.test(text) || /[=;()]/.test(text)) continue;
      problems.push(`${file}: hard-coded text "${text}"`);
    }
  }
}

if (problems.length) {
  for (const p of problems) console.log(`FAIL ${p}`);
  process.exit(1);
}
console.log(`ok   ${allKeys.size} keys in ${LOCALES.join(", ")}, ${used} uses in ${files.length} files`);
