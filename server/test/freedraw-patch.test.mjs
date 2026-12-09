import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { PATCH_FROM, PATCH_TO } from '../../scripts/patch-freedraw-render.mjs';

// Tripwire: the post-build patch in scripts/patch-freedraw-render.mjs rewrites Excalidraw's
// hardcoded freedraw render options. If an Excalidraw upgrade changes that literal, the
// build-time patch would silently miss — this test fails first.
test('excalidraw freedraw render options literal is still patchable', () => {
  const dir = join(process.cwd(), 'node_modules', '@excalidraw', 'excalidraw', 'dist', 'prod');
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  let hits = 0;
  for (const f of files) {
    const src = readFileSync(join(dir, f), 'utf8');
    hits += src.split(PATCH_FROM).length - 1;
  }
  assert.equal(hits, 1, `expected exactly 1 occurrence of "${PATCH_FROM}" in @excalidraw prod chunks, found ${hits}`);
  assert.notEqual(PATCH_FROM, PATCH_TO);
});
