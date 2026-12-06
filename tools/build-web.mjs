// Copies the static web app into dist/web. Replace with the real web build
// (for example Vite) in milestone M1; the output folder must stay dist/web.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";

const src = "web/public";
const dest = "dist/web";

if (!existsSync(src)) {
  console.error(`missing ${src}`);
  process.exit(1);
}
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });
console.log(`copied ${src} -> ${dest}`);
