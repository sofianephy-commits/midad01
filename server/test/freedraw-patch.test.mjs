import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

// Tripwire: the vite plugin freedrawRenderPatch in vite.config.js rewrites Excalidraw's
// hardcoded freedraw render options ({ smoothing: .5, streamline: .5 } -> { .15, .2 })
// so pen strokes keep crisp corners (Miro-like). If an Excalidraw upgrade changes that
// literal, the plugin throws at build time — this test fails even earlier, at test time.
test('excalidraw freedraw render options literal is still patchable', () => {
  const PATCH_FROM = 'thinning:.6,smoothing:.5,streamline:.5';
  const dir = join(process.cwd(), 'node_modules', '@excalidraw', 'excalidraw', 'dist', 'prod');
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  let hits = 0;
  for (const f of files) {
    const src = readFileSync(join(dir, f), 'utf8');
    hits += src.split(PATCH_FROM).length - 1;
  }
  assert.equal(hits, 1, `expected exactly 1 occurrence of "${PATCH_FROM}" in @excalidraw prod chunks, found ${hits}`);
});
