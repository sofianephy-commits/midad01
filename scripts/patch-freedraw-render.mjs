// Post-build patch: sharpen freedraw (pen) rendering toward Miro-like crisp corners.
// Excalidraw 0.18 hardcodes perfect-freehand { smoothing: .5, streamline: .5 } for freedraw,
// which melts small sharp turns (Arabic letter teeth). Our live one-euro input filter
// (src/pen.js) already smooths pointer input, so render-time smoothing can be low.
// This rewrites the minified option literal in the built bundle. If an Excalidraw upgrade
// changes the literal, this script fails loudly instead of silently skipping.
import { readFileSync, writeFileSync, readdirSync } from 'fs';
import { join } from 'path';

export const PATCH_FROM = 'thinning:.6,smoothing:.5,streamline:.5';
export const PATCH_TO = 'thinning:.6,smoothing:.15,streamline:.2';

const assetsDir = join(process.cwd(), 'dist', 'assets');
const files = readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
let hits = 0;
let patchedFile = null;
for (const f of files) {
  const p = join(assetsDir, f);
  const src = readFileSync(p, 'utf8');
  const count = src.split(PATCH_FROM).length - 1;
  if (count > 0) {
    hits += count;
    patchedFile = p;
    writeFileSync(p, src.split(PATCH_FROM).join(PATCH_TO));
  }
}
if (hits !== 1) {
  console.error(`patch-freedraw-render: expected exactly 1 occurrence of the freedraw options literal, found ${hits}`);
  process.exit(1);
}
console.log(`patch-freedraw-render: patched ${patchedFile}`);
