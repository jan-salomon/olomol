// A reaction arrow with several heads: one reaction with several products (fructose-1,6-bisphosphate to DHAP and
// G3P), drawn as a smooth Y. arrow.branches: [[x, y], …], the heads after its own (x2, y2), each where a branch
// ends. Its stem runs from its tail (x1, y1) to the fork, its branches from there to each head.
//
// Balanced at the fork: the stem along the bisector of the branches as seen from the fork (found by moving the
// fork and looking again), so that each branch turns away from it by the same angle. The stem as long as what is
// on it needs (its texts, its side arcs: stemNeed), but a little over half the way to the nearest product at most
// (the branches the longer part, no hook in them), and shorter where the Y opens wide. Each branch leaves the fork
// half way to its own direction where the Y is narrow, nearly in it where it is wide, and arrives a little beyond
// the straight line to its head: its turn spread along it. Its stem level or upright where that is near its balanced
// way (within 35°): a fork in a row leaves along the row, only its branches turning. Where it forks can be set by
// hand (arrow.fork: [x, y], the selected arrow's handle there): then its stem runs straight from its tail to there.
import { STYLE } from './style.js';

const DEG = Math.PI / 180;
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const len = (a) => Math.hypot(a[0], a[1]);
const unit = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l];
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const perp = (a) => [-a[1], a[0]];
const clamp = (v, most) => Math.max(-most, Math.min(most, v));

export const isFork = (arrow) => Boolean(arrow?.branches?.length);
// its heads: its own first, then its branches'
export const headsOf = (arrow) => [[arrow.x2, arrow.y2], ...(arrow.branches ?? [])];
// the kinds that branch (one reaction, several products; an equilibrium's stem with both harpoons)
export const FORK_KINDS = ['forward', 'equilibrium'];

// How long the stem of each forked arrow must be for what is on it (drawing units), set as the scene places
// texts and side arcs on it (placeOnArrows); kept by the arrow object, so a new drawing of the document starts
// afresh
const needs = new WeakMap();
export const setStemNeed = (arrow, need) => needs.set(arrow, need);

// The Y: { tail, fork, d (the stem's way), n, stem (its length), branches: [{ head, end (where its line stops,
// under the head), c1, c2 (its curve's control points), arrive (its way into the head) }] }
export function forkGeometry(arrow) {
  const T = [arrow.x1, arrow.y1];
  const heads = headsOf(arrow);
  const need = needs.get(arrow) ?? 0;
  const set = Array.isArray(arrow.fork) && arrow.fork.every(Number.isFinite) && len(sub(arrow.fork, T)) > 1e-6 ? arrow.fork : null;
  const near = Math.max(1e-6, Math.min(...heads.map((H) => len(sub(H, T)))));
  // (how wide the Y opens, 0 narrow … 1 wide: a branch 35° or less from the stem, 70° or more, seen from the fork)
  const openness = (F, d) => Math.max(...heads.map((H) => {
    const v = sub(H, F);
    const phi = Math.abs(Math.atan2(dot(v, perp(d)), dot(v, d)));
    return Math.max(0, Math.min(1, (phi - 35 * DEG) / (35 * DEG)));
  }));
  let d = unit(heads.reduce((acc, H) => add(acc, unit(sub(H, T))), [0, 0]));
  if (!len(d)) d = unit(sub(heads[0], T));
  let open = openness(T, d);
  let s = 0;
  for (let pass = 0; pass < 12; pass++) {
    s = Math.min(0.55 * near, Math.max((0.4 - 0.15 * open) * near, need));
    const F = add(T, d, s);
    const seen = heads.reduce((acc, H) => add(acc, unit(sub(H, F))), [0, 0]);
    if (len(seen) > 1e-9) d = unit(add(d, unit(seen))); // (half way each pass: it settles)
    open = openness(F, d);
  }
  // (level or upright where near: within 35° of it)
  const axis = [[1, 0], [0, 1], [-1, 0], [0, -1]].reduce((best, a) => (dot(a, d) > dot(best, d) ? a : best), [1, 0]);
  if (dot(axis, d) > Math.cos(35 * DEG)) d = axis;
  // (set by hand: from the tail to there)
  if (set) {
    d = unit(sub(set, T));
    s = len(sub(set, T));
  }
  const F = add(T, d, s);
  const n = perp(d);
  const way = (angle) => add([d[0] * Math.cos(angle), d[1] * Math.cos(angle)], n, Math.sin(angle));
  const L = STYLE.rxnHeadLength;
  const branches = heads.map((H) => {
    const v = sub(H, F);
    const reach = len(v);
    const phi = Math.atan2(dot(v, n), dot(v, d));
    const wide = Math.max(0, Math.min(1, (Math.abs(phi) - 35 * DEG) / (35 * DEG)));
    const leave = clamp(phi * (0.5 + 0.35 * wide), 70 * DEG);
    const arrive = way(phi + clamp((phi - leave) * 0.4, 20 * DEG));
    // (the line stops inside the head, as a straight arrow's does)
    const end = add(H, arrive, -L * 0.6);
    return { head: H, end, c1: add(F, way(leave), reach * 0.38), c2: add(end, arrive, -reach * 0.3), arrive };
  });
  return { tail: T, fork: F, d, n, stem: s, branches };
}

// The stem as an arrow of its own (from the tail to the fork, the arrow's kind): where what is on a forked arrow
// goes, its side arcs and its frame (arrowFrame)
export function stemArrow(arrow) {
  const { fork } = forkGeometry(arrow);
  return { ...arrow, x2: fork[0], y2: fork[1], branches: undefined, bend: undefined, lean: undefined };
}

// a point of a cubic Bézier curve
const cubic = (p0, c1, c2, p3, t) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * p3[k]);
};

// Its lines and heads as straightArrowShapes gives a straight arrow's (lines: [x1, y1, x2, y2], polygons), its
// branches' curves in short pieces; `polylines`: the stem and each branch as points, to find it under the pointer
// and to draw its halo (each branch's index: 0 the arrow's own head, then its branches')
export function forkShapes(arrow) {
  const g = forkGeometry(arrow);
  const L = STYLE.rxnHeadLength;
  const W = STYLE.rxnHeadHalfWidth;
  const lines = [];
  const polygons = [];
  if (arrow.kind === 'equilibrium') {
    // the stem with both harpoons' lines: the forward one on to the fork (its heads are the branches'), the one
    // back ending in a harpoon at the tail
    const gap = 0.07;
    const h = STYLE.line / 2;
    const at = (p, along, across) => add(add(p, g.d, along), g.n, across);
    lines.push([...at(g.tail, 0, -gap), ...at(g.fork, 0, -gap)]);
    const back = L * 0.78;
    lines.push([...at(g.fork, 0, gap), ...at(g.tail, back, gap)]);
    polygons.push([at(g.tail, 0, gap - h), at(g.tail, L, gap + W), at(g.tail, back, gap + h), at(g.tail, back, gap - h)]);
  } else lines.push([...g.tail, ...g.fork]);
  const polylines = [[g.tail, g.fork]];
  for (const b of g.branches) {
    const points = Array.from({ length: 21 }, (_, k) => cubic(g.fork, b.c1, b.c2, b.end, k / 20));
    for (let k = 1; k < points.length; k++) lines.push([...points[k - 1], ...points[k]]);
    const n = perp(b.arrive);
    const [b1, b2] = [add(add(b.head, b.arrive, -L), n, W), add(add(b.head, b.arrive, -L), n, -W)];
    polygons.push([b.head, b1, add(b.head, b.arrive, -L * 0.78), b2]);
    polylines.push([g.fork, ...points.slice(1), b.head]);
  }
  return { lines, polygons, polylines };
}

// A head of a two-headed forked arrow (`k`: 0 its own, 1 its branch) dragged to `point`: where it would make the Y
// symmetric, the mirror image of the other head, if `point` is within `reach` of it; mirrored across its stem where
// it forks by hand (arrow.fork), else across the upright or the level line through its tail. { point, line (the line
// mirrored across, [x1, y1, x2, y2], for a guide) } or null.
export function symmetricHead(arrow, k, point, reach) {
  const heads = headsOf(arrow);
  if (heads.length !== 2) return null;
  const T = [arrow.x1, arrow.y1];
  const O = heads[1 - k];
  const axes = Array.isArray(arrow.fork) && len(sub(arrow.fork, T)) > 1e-6 ? [unit(sub(arrow.fork, T))] : [[0, 1], [1, 0]];
  let best = null;
  for (const a of axes) {
    const r = sub(O, T);
    const mirror = add(T, sub(add([0, 0], a, 2 * dot(r, a)), r));
    const d = len(sub(mirror, point));
    if (d < reach && (!best || d < best.d)) {
      const far = Math.max(len(r), len(sub(point, T))) + 0.5;
      best = { d, point: mirror, line: [...add(T, a, -0.5), ...add(T, a, far)] };
    }
  }
  return best && { point: best.point, line: best.line };
}
