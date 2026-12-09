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
//
// Its mirror image, several reactants to one product (A + B → C as one reaction): arrow.tails: [[x, y], …], the tails
// after its own (x1, y1), each drawn in as a curve without a head, meeting where they join (arrow.join: [x, y] set by
// hand, else balanced as a fork's is, seen from the head); its stem from there to its head. Both (an X: A + B → C + D):
// the tails meet at the join, the stem runs on to the fork, the branches leave from there; the join and the fork on the
// line from the reactants' middle to the products', the stem between them as long as what is on it needs.
//
// Bent (arrow.bend, as a plain arrow's: in a cycle, Align → Network), from its own tail to its own head along that arc:
// the stem on it, its own head's branch going on along it from the fork, its own tail's coming in along it to the join;
// the other branches and tails leaving it there, curving as they need. Where it forks (joins) on the arc: as far along
// as what is on the stem needs, a hand-set fork (join) the point of the arc nearest it.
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
// several tails (a merging arrow, or an X)
export const isMerge = (arrow) => Boolean(arrow?.tails?.length);
// drawn as a Y (or an X): several heads, or several tails
export const isJunction = (arrow) => isFork(arrow) || isMerge(arrow);
// its heads: its own first, then its branches'
export const headsOf = (arrow) => [[arrow.x2, arrow.y2], ...(arrow.branches ?? [])];
// its tails: its own first, then the others'
export const tailsOf = (arrow) => [[arrow.x1, arrow.y1], ...(arrow.tails ?? [])];
const handSet = (p, from) => (Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && len(sub(p, from)) > 1e-6 ? p : null);
const mean = (points) => [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];
// (level or upright where near: within 35° of it)
const levelled = (d) => {
  const axis = [[1, 0], [0, 1], [-1, 0], [0, -1]].reduce((best, a) => (dot(a, d) > dot(best, d) ? a : best), [1, 0]);
  return dot(axis, d) > Math.cos(35 * DEG) ? axis : d;
};
// the kinds that branch (one reaction, several products; an equilibrium's stem with both harpoons)
export const FORK_KINDS = ['forward', 'equilibrium'];

// The arc from T to H bent by `bend` (as arrowBend bends a plain arrow: its middle that fraction of their distance off
// the line between them, to the left of T → H as y grows down … the same sign as an arrow's bend): { at(t) (t: 0 at
// T … 1 at H), way(t) (its direction there, a unit vector), length, paramOf(point) (the t of the point of it nearest
// that point), sub(t0, t1) (the bend of the part between) }, or null if it is straight
function arcOf(T, H, bend) {
  const chord = len(sub(H, T));
  const b = Math.max(-0.5, Math.min(0.5, Number(bend) || 0));
  if (!(Math.abs(b) > 1e-3) || chord < 1e-6) return null;
  const d = unit(sub(H, T));
  const n = perp(d);
  const h = b * chord;
  const r = (chord * chord / 4 + h * h) / (2 * Math.abs(h));
  const middle = add(T, sub(H, T), 0.5);
  const C = add(middle, n, h - Math.sign(h) * r);
  const angleOf = (p) => Math.atan2(p[1] - C[1], p[0] - C[0]);
  const ahead = (a, z) => ((z - a) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  const [aT, aM, aH] = [angleOf(T), angleOf(add(middle, n, h)), angleOf(H)];
  const total = ahead(aT, aM) < ahead(aT, aH) ? ahead(aT, aH) : -(2 * Math.PI - ahead(aT, aH));
  const at = (t) => [C[0] + r * Math.cos(aT + total * t), C[1] + r * Math.sin(aT + total * t)];
  const way = (t) => {
    const a = aT + total * t;
    return unit([-Math.sin(a) * total, Math.cos(a) * total]);
  };
  const paramOf = (p) => {
    // (how far round from the tail, the way the arc runs: anticlockwise when total > 0, else clockwise)
    const t = (total > 0 ? ahead(aT, angleOf(p)) : ahead(angleOf(p), aT)) / Math.abs(total);
    // (beyond the arc's ends: the nearer end)
    if (t <= 1) return Math.max(0, t);
    return (2 * Math.PI / Math.abs(total) - t) < t - 1 ? 0 : 1;
  };
  const subBend = (t0, t1) => {
    const theta = Math.abs(total * (t1 - t0));
    const c = 2 * r * Math.sin(theta / 2) || 1e-9;
    return Math.sign(b) * Math.min(0.5, (r * (1 - Math.cos(theta / 2))) / c);
  };
  return { at, way, length: r * Math.abs(total), paramOf, sub: subBend, r, total };
}
// the part of an arc from t0 to t1 as a cubic Bézier: [c1, c2]
const arcCubic = (arc, t0, t1) => {
  const k = (4 / 3) * Math.tan(Math.abs(arc.total * (t1 - t0)) / 4) * arc.r * Math.sign(t1 - t0);
  return [add(arc.at(t0), arc.way(t0), k), add(arc.at(t1), arc.way(t1), -k)];
};

// How long the stem of each forked arrow must be for what is on it (drawing units), set as the scene places
// texts and side arcs on it (placeOnArrows); kept by the arrow object, so a new drawing of the document starts
// afresh
const needs = new WeakMap();
export const setStemNeed = (arrow, need) => needs.set(arrow, need);

// Where a Y forks, seen from its tail T towards its heads: { F (the fork), d (the stem's way), s (its length) }; `need`:
// how long what is on the stem needs it; `set`: where it forks, set by hand
function balanced(T, heads, need, set) {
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
  d = levelled(d);
  // (set by hand: from the tail to there)
  if (set) {
    d = unit(sub(set, T));
    s = len(sub(set, T));
  }
  return { F: add(T, d, s), d, s };
}

// The curves from F (the stem going on the way d) to each of `ends`: { head (the end), end (where its line stops:
// under a head, `headed`; at the end itself, a tail's), c1, c2 (its control points), arrive (its way at the end) }
function curvesFrom(F, d, ends, headed = true) {
  const n = perp(d);
  const way = (angle) => add([d[0] * Math.cos(angle), d[1] * Math.cos(angle)], n, Math.sin(angle));
  const L = STYLE.rxnHeadLength;
  return ends.map((H) => {
    const v = sub(H, F);
    const reach = len(v);
    const phi = Math.atan2(dot(v, n), dot(v, d));
    const wide = Math.max(0, Math.min(1, (Math.abs(phi) - 35 * DEG) / (35 * DEG)));
    const leave = clamp(phi * (0.5 + 0.35 * wide), 70 * DEG);
    const arrive = way(phi + clamp((phi - leave) * 0.4, 20 * DEG));
    // (the line stops inside the head, as a straight arrow's does)
    const end = headed ? add(H, arrive, -L * 0.6) : H;
    return { head: H, end, c1: add(F, way(leave), reach * 0.38), c2: add(end, arrive, -reach * 0.3), arrive };
  });
}

// The Y (or X): { tail (its own tail), join (where its tails meet: its tail, one tail), fork (where it branches: its
// head, one head), d (the stem's way, from the join to the fork), n, stem (its length), branches: [{ head, end (where
// its line stops, under the head), c1, c2 (its curve's control points, from the fork), arrive (its way into the
// head) }] (none: one head, the stem's own, at the fork), tails: [{ head (the tail), end, c1, c2 (from the join),
// arrive (its way out at the tail, away from the join) }] (none: one tail, the stem from it) }
export function forkGeometry(arrow) {
  const T = [arrow.x1, arrow.y1];
  const heads = headsOf(arrow);
  const tails = tailsOf(arrow);
  const need = needs.get(arrow) ?? 0;
  const arc = arcOf(T, heads[0], arrow.bend);
  if (arc) return bentGeometry(arrow, arc, heads, tails, need);
  if (!isMerge(arrow)) {
    const { F, d, s } = balanced(T, heads, need, handSet(arrow.fork, T));
    return { tail: T, join: T, fork: F, d, n: perp(d), stem: s, branches: curvesFrom(F, d, heads), tails: [] };
  }
  if (!isFork(arrow)) {
    // (a fork seen from the head: its tails the fork's heads; the stem from where they join on to the head)
    const H = heads[0];
    const { F: J, d: back, s } = balanced(H, tails, need, handSet(arrow.join, H));
    const d = [-back[0], -back[1]];
    return { tail: T, join: J, fork: H, d, n: perp(d), stem: s, branches: [], tails: curvesFrom(J, back, tails, false) };
  }
  // an X: on the line from the reactants' middle to the products', the stem in the middle
  const [from, to] = [mean(tails), mean(heads)];
  const span = len(sub(to, from));
  let d = levelled(unit(sub(to, from)));
  if (!len(d)) d = [1, 0];
  const middle = add(from, sub(to, from), 0.5);
  const s = Math.min(0.5 * span, Math.max(0.15 * span, need));
  let J = handSet(arrow.join, [Infinity, Infinity]) ?? add(middle, d, -s / 2);
  let F = handSet(arrow.fork, [Infinity, Infinity]) ?? add(middle, d, s / 2);
  if (len(sub(F, J)) > 1e-6) d = unit(sub(F, J));
  else F = add(J, d, 1e-3);
  return { tail: T, join: J, fork: F, d, n: perp(d), stem: len(sub(F, J)), branches: curvesFrom(F, d, heads), tails: curvesFrom(J, [-d[0], -d[1]], tails, false) };
}

// A bent one's Y: on its arc (forkGeometry), with `stemAt(u)` (u: 0 at the join … 1 at the fork: { p, d }) and `stemT`
// (the join's and the fork's t on the arc)
function bentGeometry(arrow, arc, heads, tails, need) {
  const [forks, merges] = [heads.length > 1, tails.length > 1];
  const L = arc.length;
  const share = Math.min(0.75, Math.max(0.45, need / L)); // (of the arc, the stem's: as much as what is on it needs)
  let [tj, tf] = forks && merges ? [0.5 - share / 2, 0.5 + share / 2] : forks ? [0, share] : merges ? [1 - share, 1] : [0, 1];
  if (forks && merges) [tj, tf] = [Math.max(0.12, tj), Math.min(0.88, tf)];
  // (set by hand: the nearest point of the arc, not past the other)
  const joinSet = merges ? handSet(arrow.join, [Infinity, Infinity]) : null;
  const forkSet = forks ? handSet(arrow.fork, [Infinity, Infinity]) : null;
  if (joinSet) tj = Math.min(Math.max(0.05, arc.paramOf(joinSet)), (forks ? tf : 1) - 0.1);
  if (forkSet) tf = Math.max(Math.min(0.95, arc.paramOf(forkSet)), (merges ? tj : 0) + 0.1);
  const [J, F] = [arc.at(tj), arc.at(tf)];
  const d = arc.way(forks ? tf : 1);
  const headInset = (STYLE.rxnHeadLength * 0.6) / L;
  // (its own head's branch on along the arc, the others curving off it; its own tail's in along it, the others onto it)
  const own = forks ? (() => {
    const tEnd = Math.max(tf + 0.01, 1 - headInset);
    const [c1, c2] = arcCubic(arc, tf, tEnd);
    return [{ head: heads[0], end: arc.at(tEnd), c1, c2, arrive: arc.way(1) }];
  })() : [];
  const ownTail = merges ? (() => {
    const [c1, c2] = arcCubic(arc, tj, 0);
    return [{ head: tails[0], end: tails[0], c1, c2, arrive: [-arc.way(0)[0], -arc.way(0)[1]] }];
  })() : [];
  const back = arc.way(tj);
  return {
    tail: tails[0], join: J, fork: F, d, n: perp(d), stem: L * (tf - tj),
    branches: forks ? [...own, ...curvesFrom(F, arc.way(tf), heads.slice(1))] : [],
    tails: merges ? [...ownTail, ...curvesFrom(J, [-back[0], -back[1]], tails.slice(1), false)] : [],
    stemAt: (u) => ({ p: arc.at(tj + (tf - tj) * u), d: arc.way(tj + (tf - tj) * u) }),
    stemBend: arc.sub(tj, tf),
    tailWay: [-arc.way(0)[0], -arc.way(0)[1]],
    headWay: arc.way(1),
  };
}

// The stem as an arrow of its own (from the tail to the fork, the arrow's kind): where what is on a forked arrow
// goes, its side arcs and its frame (arrowFrame)
export function stemArrow(arrow) {
  const { join, fork, stemBend } = forkGeometry(arrow);
  return { ...arrow, x1: join[0], y1: join[1], x2: fork[0], y2: fork[1], branches: undefined, tails: undefined, bend: stemBend, lean: undefined };
}

// a point of a cubic Bézier curve
const cubic = (p0, c1, c2, p3, t) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * p3[k]);
};

// Its lines and heads as straightArrowShapes gives a straight arrow's (lines: [x1, y1, x2, y2], polygons), its
// branches' and tails' curves in short pieces; `polylines`: the stem, each branch (when it forks: 0 the arrow's own
// head, then its branches') and each tail (when it merges: its own, then the others') as points, to find it under the
// pointer and to draw its halo
export function forkShapes(arrow) {
  const g = forkGeometry(arrow);
  const L = STYLE.rxnHeadLength;
  const W = STYLE.rxnHeadHalfWidth;
  const lines = [];
  const polygons = [];
  const merging = !g.branches.length; // (one head: the stem's, at its end)
  const headAt = (H, arrive) => {
    const n = perp(arrive);
    polygons.push([H, add(add(H, arrive, -L), n, W), add(H, arrive, -L * 0.78), add(add(H, arrive, -L), n, -W)]);
  };
  // (the stem: straight from the join to the fork, or along a bent one's arc; `path(from, to, across)`: its points from
  // `from` to `to` along it (drawing units from the join), `across` to the side of it (+: g.n's way))
  const stemAt = g.stemAt ?? ((u) => ({ p: add(g.join, sub(g.fork, g.join), u), d: g.d }));
  const frameAt = (along) => {
    const { p, d } = stemAt(Math.max(0, Math.min(1, along / (g.stem || 1))));
    return { p, d, n: perp(d) };
  };
  const path = (from, to, across) => {
    const steps = g.stemAt ? 16 : 1;
    return Array.from({ length: steps + 1 }, (_, k) => {
      const { p, n } = frameAt(from + ((to - from) * k) / steps);
      return add(p, n, across);
    });
  };
  const draw = (points) => {
    for (let k = 1; k < points.length; k++) lines.push([...points[k - 1], ...points[k]]);
  };
  const S = g.stem;
  if (arrow.kind === 'equilibrium') {
    // the stem with both harpoons' lines: the forward one on to the fork (its heads are the branches'; merging, a
    // harpoon at the head), the one back ending in a harpoon where the tails join (or at the one tail)
    const gap = 0.07;
    const h = STYLE.line / 2;
    const at = (along, ahead, across) => {
      const { p, d, n } = frameAt(along);
      return add(add(p, d, ahead), n, across);
    };
    const back = L * 0.78;
    draw(path(0, merging ? S - back : S, -gap));
    if (merging) polygons.push([at(S, 0, -gap + h), at(S, -L, -gap - W), at(S, -back, -gap - h), at(S, -back, -gap + h)]);
    draw(path(S, back, gap));
    polygons.push([at(0, 0, gap - h), at(0, L, gap + W), at(0, back, gap + h), at(0, back, gap - h)]);
  } else if (merging) {
    draw(path(0, S - L * 0.6, 0));
    headAt(g.fork, frameAt(S).d);
  } else draw(path(0, S, 0));
  const polylines = [g.stemAt ? path(0, S, 0) : [g.join, g.fork]];
  for (const b of g.branches) {
    const points = Array.from({ length: 21 }, (_, k) => cubic(g.fork, b.c1, b.c2, b.end, k / 20));
    for (let k = 1; k < points.length; k++) lines.push([...points[k - 1], ...points[k]]);
    headAt(b.head, b.arrive);
    polylines.push([g.fork, ...points.slice(1), b.head]);
  }
  for (const c of g.tails) {
    // (from the tail in to where they join: no head)
    const points = Array.from({ length: 21 }, (_, k) => cubic(g.join, c.c1, c.c2, c.end, 1 - k / 20));
    for (let k = 1; k < points.length; k++) lines.push([...points[k - 1], ...points[k]]);
    polylines.push(points);
  }
  return { lines, polygons, polylines };
}
// Which part of a forked or merging arrow its polyline `k` (forkShapes) is: { branch } (-1: the stem), or { tail }
export function polylinePart(arrow, k) {
  const branches = isFork(arrow) ? headsOf(arrow).length : 0;
  if (k === 0) return { branch: -1 };
  return k <= branches ? { branch: k - 1 } : { tail: k - 1 - branches };
}

// A head of a two-headed forked arrow (`k`: 0 its own, 1 its branch) dragged to `point`: where it would make the Y
// symmetric, the mirror image of the other head, if `point` is within `reach` of it; mirrored across its stem where
// it forks by hand (arrow.fork), else across the upright or the level line through its tail. { point, line (the line
// mirrored across, [x1, y1, x2, y2], for a guide) } or null.
export function symmetricHead(arrow, k, point, reach) {
  const heads = headsOf(arrow);
  if (heads.length !== 2 || isMerge(arrow)) return null;
  const T = [arrow.x1, arrow.y1];
  return mirrored(T, heads[1 - k], point, reach, handSet(arrow.fork, T));
}
// The same for a tail of a two-tailed merging arrow (`k`: 0 its own, 1 the other): the other tail's mirror image
// across the upright or the level line through its head, or across its stem where they join by hand (arrow.join)
export function symmetricTail(arrow, k, point, reach) {
  const tails = tailsOf(arrow);
  if (tails.length !== 2 || isFork(arrow)) return null;
  const H = [arrow.x2, arrow.y2];
  return mirrored(H, tails[1 - k], point, reach, handSet(arrow.join, H));
}
// `O` mirrored across a line through `T` (along `set` from T if given, else upright or level), if that comes within
// `reach` of `point`: { point, line } or null
function mirrored(T, O, point, reach, set) {
  const axes = set ? [unit(sub(set, T))] : [[0, 1], [1, 0]];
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
