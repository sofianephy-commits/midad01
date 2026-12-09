// Post-stroke smoothing for freehand (mouse) writing.
// Two gentle passes: RDP decimation to drop collinear jitter, then one
// corner-protected moving-average pass. Endpoints and sharp turns are
// preserved so fast direction changes (e.g. Arabic letter teeth) stay faithful.

const perpendicularDist = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / Math.sqrt(len2);
};

// Ramer-Douglas-Peucker: returns indices of points to keep (always first & last).
export function rdpKeep(points, epsilon) {
  const n = points.length;
  const keep = new Array(n).fill(false);
  if (n < 3) { keep.fill(true); return keep; }
  keep[0] = keep[n - 1] = true;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let maxD = 0, idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = perpendicularDist(points[i], points[s], points[e]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > epsilon && idx > 0) {
      keep[idx] = true;
      stack.push([s, idx], [idx, e]);
    }
  }
  return keep;
}

// One Laplacian pass: p' = 0.25*prev + 0.5*p + 0.25*next, skipped at sharp corners.
export function laplacianPass(points, cornerDot = 0.3) {
  const n = points.length;
  if (n < 3) return points.map((p) => [...p]);
  const out = [ [...points[0]] ];
  for (let i = 1; i < n - 1; i++) {
    const a = points[i - 1], p = points[i], b = points[i + 1];
    const v1x = p[0] - a[0], v1y = p[1] - a[1];
    const v2x = b[0] - p[0], v2y = b[1] - p[1];
    const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
    const dot = l1 > 0 && l2 > 0 ? (v1x * v2x + v1y * v2y) / (l1 * l2) : 1;
    if (dot < cornerDot) { out.push([...p]); continue; } // sharp corner: keep as-is
    const q = [0.25 * a[0] + 0.5 * p[0] + 0.25 * b[0], 0.25 * a[1] + 0.5 * p[1] + 0.25 * b[1]];
    for (let k = 2; k < p.length; k++) q.push(0.25 * a[k] + 0.5 * p[k] + 0.25 * b[k]); // e.g. pressure
    out.push(q);
  }
  out.push([...points[n - 1]]);
  return out;
}

// Full pipeline. Returns the original array reference when nothing should change.
export function smoothFreedrawPoints(points, { epsilon = 0.8, cornerDot = 0.3, minPoints = 6 } = {}) {
  if (!Array.isArray(points) || points.length < minPoints) return points;
  const keep = rdpKeep(points, epsilon);
  let kept = points.filter((_, i) => keep[i]);
  if (kept.length < minPoints) kept = points.map((p) => [...p]);
  return laplacianPass(kept, cornerDot);
}

// Tracks which freedraw strokes were drawn locally in this session, so only
// those get post-processed on completion. A stroke is "local" only while it is
// the canvas's active newElement; strokes loaded from storage or received from
// peers never qualify, so they are never rewritten or re-broadcast.
export function createSmoothingTracker(minPoints = 6) {
  const drawn = new Set();
  return {
    // Inspect one onChange pass; returns the local strokes that just completed
    // (each returned at most once).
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
