// Live pen input stabilization + stroke finishing for the whiteboard.
//
// 1. OneEuroFilter (Casiez et al., CHI 2012): adaptive low-pass filter for
//    jittery pointing devices. Slow movement gets heavy smoothing (kills
//    mouse jitter); fast movement gets almost none (no lag on quick
//    strokes). Applied to pointer coordinates WHILE drawing, so the stroke
//    the user sees is already smooth and never changes after pen lift.
// 2. createStrokeTracker: identifies which freedraw strokes were drawn
//    locally in this session, so only those get finished on completion
//    (simulatePressure disabled for a uniform brush width like
//    webwhiteboard/Miro). Strokes loaded from storage or received from
//    peers never qualify and are never rewritten.

// Tuned against webwhiteboard/Miro pen output: removes ±2-4px mouse jitter
// at handwriting scale while keeping sharp corners (Arabic letter teeth)
// within ~2px of the raw path (Miro rounds tips similarly).
export const STABILIZER_PARAMS = { mincutoff: 1.2, beta: 0.12, dcutoff: 2.0 };

export class OneEuroFilter {
  constructor({ mincutoff = 1.2, beta = 0.12, dcutoff = 2.0 } = {}) {
    this.mincutoff = mincutoff;
    this.beta = beta;
    this.dcutoff = dcutoff;
    this.x = null;
    this.dx = 0;
    this.t = null;
  }
  alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  reset(x, t) {
    this.x = x;
    this.dx = 0;
    this.t = t;
  }
  filter(x, t) {
    if (this.t === null || this.x === null) {
      this.reset(x, t);
      return x;
    }
    const dt = Math.max((t - this.t) / 1000, 1e-4);
    this.t = t;
    const ad = this.alpha(this.dcutoff, dt);
    const dx = (x - this.x) / dt;
    this.dx = this.dx + ad * (dx - this.dx);
    const cutoff = this.mincutoff + this.beta * Math.abs(this.dx);
    const a = this.alpha(cutoff, dt);
    this.x = this.x + a * (x - this.x);
    return this.x;
  }
}

// One stabilizer per drawn stroke: created at pointerdown, fed at each
// pointermove, dropped at pointerup.
export function createPointStabilizer(params = STABILIZER_PARAMS) {
  let fx = null;
  let fy = null;
  return {
    start(x, y, t) {
      fx = new OneEuroFilter(params);
      fy = new OneEuroFilter(params);
      fx.reset(x, t);
      fy.reset(y, t);
    },
    stop() {
      fx = null;
      fy = null;
    },
    get active() {
      return fx !== null;
    },
    filter(x, y, t) {
      if (!fx) return [x, y];
      return [fx.filter(x, t), fy.filter(y, t)];
    },
  };
}

// Tracks which freedraw strokes were drawn locally in this session, so only
// those get finished on completion. A stroke is "local" only while it is
// the canvas's active newElement; strokes loaded from storage or received
// from peers never qualify, so they are never rewritten or re-broadcast.
export function createStrokeTracker(minPoints = 6) {
  const drawn = new Set();
  return {
    // Inspect one onChange pass; returns the local strokes that just
    // completed (each returned at most once).
    collect(elements, appState) {
      const done = [];
      const activeId = appState?.newElement?.id;
      for (const e of elements || []) {
        if (!e || e.type !== "freedraw" || !Array.isArray(e.points)) continue;
        if (e.lastCommittedPoint == null) {
          if (activeId && e.id === activeId) drawn.add(e.id);
          continue;
        }
        if (drawn.has(e.id)) {
          drawn.delete(e.id);
          if (e.points.length >= minPoints) done.push(e);
        }
      }
      return done;
    },
  };
}
