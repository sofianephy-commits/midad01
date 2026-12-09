import { test } from "node:test";
import assert from "node:assert/strict";
import { OneEuroFilter, createPointStabilizer, createStrokeTracker, STABILIZER_PARAMS } from "../../src/pen.js";

// Deterministic pseudo-random sequence (mulberry32).
function rng(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roughness(pts) {
  let s = 0;
  for (let k = 1; k < pts.length - 1; k++) {
    s += Math.abs(pts[k + 1][1] - 2 * pts[k][1] + pts[k - 1][1]);
  }
  return s / (pts.length - 2);
}

test("one-euro smooths handwriting-scale jitter ~3x", () => {
  const rand = rng(42);
  const raw = [];
  for (let i = 0; i <= 140; i++) {
    const t = i / 140;
    raw.push([t * 260 + (rand() - 0.5) * 3.6, 7 * Math.sin(t * Math.PI * 9) + (rand() - 0.5) * 3.6]);
  }
  const fx = new OneEuroFilter(STABILIZER_PARAMS);
  const fy = new OneEuroFilter(STABILIZER_PARAMS);
  const out = raw.map(([x, y], i) => [fx.filter(x, i * 8), fy.filter(y, i * 8)]);
  assert.equal(out.length, raw.length); // no points dropped
  const before = roughness(raw);
  const after = roughness(out);
  assert.ok(after < before / 2.5, `roughness ${before} -> ${after}, expected >2.5x improvement`);
});

test("one-euro keeps sharp corners within ~1.5px (Arabic letter teeth)", () => {
  // zigzag with fast 25px direction changes
  const raw = [];
  for (let seg = 0; seg < 6; seg++) {
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      raw.push([seg * 30 + t * 30, seg % 2 === 0 ? t * 25 : 25 - t * 25]);
    }
  }
  const fx = new OneEuroFilter(STABILIZER_PARAMS);
  const fy = new OneEuroFilter(STABILIZER_PARAMS);
  const out = raw.map(([x, y], i) => [fx.filter(x, i * 6), fy.filter(y, i * 6)]);
  // apex points of raw are at y=0 and y=25; filtered apexes must stay close
  const apexesRaw = raw.filter((p) => p[1] === 0 || p[1] === 25);
  for (const a of apexesRaw) {
    let best = 1e9;
    for (const p of out) best = Math.min(best, Math.abs(p[1] - a[1]));
    assert.ok(best <= 2, `corner at y=${a[1]} eroded by ${best.toFixed(2)}px`);
  }
});

test("stabilizer starts at the exact pen-down point and resets per stroke", () => {
  const stab = createPointStabilizer();
  stab.start(100, 200, 0);
  const first = stab.filter(100, 200, 8);
  assert.deepEqual(first, [100, 200]); // no jump at stroke start
  stab.stop();
  assert.equal(stab.active, false);
  assert.deepEqual(stab.filter(50, 50, 16), [50, 50]); // inactive = passthrough
  stab.start(300, 400, 24);
  assert.deepEqual(stab.filter(300, 400, 32), [300, 400]); // fresh stroke, no carry-over
});

test("tracker: only locally drawn strokes are finished, each at most once", () => {
  const tr = createStrokeTracker();
  const mk = (id, committed) => ({
    id,
    type: "freedraw",
    points: [[0, 0], [1, 1], [2, 0], [3, 1], [4, 0], [5, 1], [6, 0]],
    lastCommittedPoint: committed ? [6, 0] : null,
  });
  // in-progress stroke reported as the active newElement
  assert.deepEqual(tr.collect([mk("a", false)], { newElement: { id: "a" } }), []);
  // completion returns it once
  const done1 = tr.collect([mk("a", true)], {});
  assert.deepEqual(done1.map((e) => e.id), ["a"]);
  assert.deepEqual(tr.collect([mk("a", true)], {}), []); // not twice
  // a stroke that was never the active newElement (stored/remote) never qualifies
  assert.deepEqual(tr.collect([mk("b", false)], { newElement: { id: "other" } }), []);
  assert.deepEqual(tr.collect([mk("b", true)], {}), []);
});

test("tracker: strokes with very few points are ignored", () => {
  const tr = createStrokeTracker();
  const mk = (id, committed) => ({
    id,
    type: "freedraw",
    points: [[0, 0], [1, 1]],
    lastCommittedPoint: committed ? [1, 1] : null,
  });
  tr.collect([mk("a", false)], { newElement: { id: "a" } });
  assert.deepEqual(tr.collect([mk("a", true)], {}), []);
});
