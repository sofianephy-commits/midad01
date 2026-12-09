import { test } from "node:test";
import assert from "node:assert/strict";
import { smoothFreedrawPoints, rdpKeep, laplacianPass, createSmoothingTracker } from "../../src/smooth.js";

test("short strokes are left untouched", () => {
  const pts = [[0, 0], [3, 4], [6, 1]];
  assert.equal(smoothFreedrawPoints(pts), pts); // same reference, no copy
});

test("jitter on a straight line is decimated and straightened", () => {
  const pts = [];
  for (let i = 0; i <= 60; i++) pts.push([i * 2, Math.sin(i * 1.7) * 0.5]); // ±0.5px jitter
  const out = smoothFreedrawPoints(pts);
  assert.ok(out.length < pts.length / 3, `expected heavy decimation, got ${out.length}/${pts.length}`);
  const maxDev = Math.max(...out.slice(1, -1).map((p) => Math.abs(p[1])));
  assert.ok(maxDev < 0.3, `residual wobble ${maxDev} should be small`);
  assert.deepEqual(out[0], pts[0]);
  assert.deepEqual(out[out.length - 1], pts[pts.length - 1]);
});

test("sharp corners survive smoothing", () => {
  // zigzag like Arabic letter teeth: sharp 180-degree turns
  const pts = [];
  for (let k = 0; k < 5; k++) {
    for (let i = 0; i <= 8; i++) pts.push([k * 20 + (k % 2 ? 20 - i * 2.5 : i * 2.5), (k % 2 ? 20 - i * 2.5 : i * 2.5)]);
  }
  const out = smoothFreedrawPoints(pts);
  const apexes = out.filter((p) => p[1] <= 0.01 || p[1] >= 19.99);
  assert.ok(apexes.length >= 5, `zigzag apexes should survive, got ${apexes.length}`);
  const maxY = Math.max(...out.map((p) => p[1]));
  assert.ok(maxY >= 19.9, `corner height eaten: maxY=${maxY}`);
});

test("pressure channel is decimated and smoothed alongside points", () => {
  const pts = [];
  for (let i = 0; i <= 40; i++) pts.push([i, Math.sin(i * 2.3) * 0.4, 0.5]);
  const out = smoothFreedrawPoints(pts);
  assert.equal(out.length > 0, true);
  assert.ok(out.every((p) => p.length === 3));
  assert.ok(out.every((p) => Math.abs(p[2] - 0.5) < 0.01));
});

test("rdpKeep always keeps endpoints; laplacianPass keeps endpoints fixed", () => {
  const pts = [[0, 0], [1, 0.1], [2, -0.1], [3, 0.1], [10, 0]];
  const keep = rdpKeep(pts, 0.8);
  assert.equal(keep[0], true);
  assert.equal(keep[pts.length - 1], true);
  const out = laplacianPass(pts);
  assert.deepEqual(out[0], pts[0]);
  assert.deepEqual(out[out.length - 1], pts[pts.length - 1]);
});

// A freedraw as it appears in onChange: minimal shape with points.
const fd = (id, n, committed) => ({
  id,
  type: "freedraw",
  points: Array.from({ length: n }, (_, i) => [i * 2, (i % 3) * 1.5]),
  lastCommittedPoint: committed ? [0, 0] : null,
});

test("tracker: loading >50 stored strokes yields nothing to smooth (no updateScene cascade)", () => {
  const tr = createSmoothingTracker();
  const stored = Array.from({ length: 93 }, (_, i) => fd("old" + i, 40, true));
  // repeated onChange passes (as Excalidraw fires them after scene load) must
  // never report a stored stroke: no rewrite, no rebroadcast, no render loop.
  for (let pass = 0; pass < 5; pass++) {
    assert.deepEqual(tr.collect(stored, { newElement: null }), []);
  }
});

test("tracker: a locally drawn stroke is smoothed once, then never again", () => {
  const tr = createSmoothingTracker();
  const inProgress = fd("mine", 3, false);
  // while drawing, the stroke is the canvas's active newElement
  assert.deepEqual(tr.collect([inProgress], { newElement: { id: "mine" } }), []);
  const committed = fd("mine", 40, true);
  assert.deepEqual(tr.collect([committed], { newElement: null }), [committed]);
  assert.deepEqual(tr.collect([committed], { newElement: null }), []);
});

test("tracker: a peer's stroke is never smoothed, even when seen in progress", () => {
  const tr = createSmoothingTracker();
  const remoteLive = fd("peer1", 3, false);
  // remote in-progress stroke: not our newElement, so it must not be tracked
  assert.deepEqual(tr.collect([remoteLive], { newElement: null }), []);
  const remoteDone = fd("peer1", 40, true);
  assert.deepEqual(tr.collect([remoteDone], { newElement: null }), []);
});

test("tracker: short local strokes complete without smoothing", () => {
  const tr = createSmoothingTracker();
  assert.deepEqual(tr.collect([fd("s", 2, false)], { newElement: { id: "s" } }), []);
  assert.deepEqual(tr.collect([fd("s", 4, true)], { newElement: null }), []);
});
