// Writes .br and .gz copies next to the built web files, so the server can send them
// compressed (@fastify/static preCompressed). Done once at build time: no CPU per request,
// and API responses stay uncompressed (no compression of secrets next to user input).
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const root = path.resolve(process.argv[2] ?? "dist/web");
const TYPES = /\.(js|mjs|css|html|svg|json|webmanifest|txt|xml)$/;
const MIN = 1024;

let files = 0;
let before = 0;
let after = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) {
      walk(file);
      continue;
    }
    if (!TYPES.test(name)) continue;
    const raw = readFileSync(file);
    if (raw.length < MIN) continue;
    const br = brotliCompressSync(raw, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length },
    });
    const gz = gzipSync(raw, { level: 9 });
    // Only keep a copy that is actually smaller.
    if (br.length < raw.length) writeFileSync(`${file}.br`, br);
    if (gz.length < raw.length) writeFileSync(`${file}.gz`, gz);
    files += 1;
    before += raw.length;
    after += Math.min(br.length, raw.length);
  }
}
walk(root);
console.log(`precompress: ${files} files, ${Math.round(before / 1024)} kB -> ${Math.round(after / 1024)} kB (brotli)`);
