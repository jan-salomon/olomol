// A molecule's outline for the layouts (arrange/cycle.js): the convex hull of what is drawn of it (its atoms, its
// labels' boxes, its electrons; items.js, outlineOf), where an arrow to it stops, how much of a circle it takes. Its
// box would do for a small one; round a large, uneven one (an aryl palladium complex, its ring to one side, its
// phosphines above and below) the box's corners stand far out in empty room, and an arrow stopped there, far short.

// The convex hull of points (Andrew's monotone chain): its corners in order round it (anticlockwise with y up),
// without points on its edges. One or two points: themselves.
export function convexHull(points) {
  const sorted = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const unique = sorted.filter((p, i) => i === 0 || Math.abs(p[0] - sorted[i - 1][0]) > 1e-9 || Math.abs(p[1] - sorted[i - 1][1]) > 1e-9);
  if (unique.length < 3) return unique;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out.at(-2), out.at(-1), p) <= 1e-12) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(unique), ...half([...unique].reverse())];
}

// How far from `from` along `way` (a unit vector) the hull goes on: where the ray leaves it (0 if it starts outside
// and doesn't cross it; `from` inside it, as a molecule's middle is, the one place it leaves)
export function rayExit(hull, from, way) {
  if (hull.length === 1) return 0;
  let far = 0;
  for (let i = 0; i < hull.length; i++) {
    const p = hull[i];
    const q = hull[(i + 1) % hull.length];
    const e = [q[0] - p[0], q[1] - p[1]];
    const denominator = way[0] * e[1] - way[1] * e[0];
    const w = [p[0] - from[0], p[1] - from[1]];
    if (Math.abs(denominator) < 1e-12) {
      // (the ray along the edge, on its line: it leaves at the edge's far end. A hull of two points, a molecule
      // drawn as a straight line, has no other edge to leave by)
      if (Math.abs(w[0] * e[1] - w[1] * e[0]) < 1e-9 * Math.hypot(...e)) {
        for (const end of [p, q]) far = Math.max(far, (end[0] - from[0]) * way[0] + (end[1] - from[1]) * way[1]);
      }
      continue;
    }
    const t = (w[0] * e[1] - w[1] * e[0]) / denominator;
    const s = (w[0] * way[1] - w[1] * way[0]) / denominator;
    if (t >= 0 && s >= -1e-9 && s <= 1 + 1e-9) far = Math.max(far, t);
  }
  return far;
}

// How far a point is from the hull: 0 inside it
export function distanceToHull(hull, point) {
  if (!hull.length) return Infinity;
  if (hull.length === 1) return Math.hypot(point[0] - hull[0][0], point[1] - hull[0][1]);
  let inside = hull.length >= 3;
  let nearest = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const p = hull[i];
    const q = hull[(i + 1) % hull.length];
    const e = [q[0] - p[0], q[1] - p[1]];
    const w = [point[0] - p[0], point[1] - p[1]];
    // (anticlockwise: inside is to the left of every edge)
    if (e[0] * w[1] - e[1] * w[0] < 0) inside = false;
    const t = Math.max(0, Math.min(1, (w[0] * e[0] + w[1] * e[1]) / (e[0] * e[0] + e[1] * e[1] || 1)));
    nearest = Math.min(nearest, Math.hypot(w[0] - t * e[0], w[1] - t * e[1]));
  }
  return inside ? 0 : nearest;
}
