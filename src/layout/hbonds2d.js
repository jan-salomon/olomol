// A 2D drawing of molecules held together by hydrogen bonds (Redraw of an acid's dimer, a base pair): the layout
// engines don't see hydrogen bonds (a molfile has no place for them) and lay the molecules out side by side anyhow.
// Here each one is turned and moved as a body (never mirrored: its wedges would say the other R/S) until each
// hydrogen bond is as long as one is drawn and leaves both its atoms on their free side, none on another molecule.
// A molecule with no wedge may be mirrored too (no R/S to change; E/Z stays): an engine draws a base the other way
// round as often as not.

const LENGTH = { hydrogen: 1.1, heavy: 1.6 }; // a hydrogen bond drawn from a hydrogen, or between the heavy atoms, in bonds
const ROOM = 1.1; // two molecules' atoms nearer than this lie on each other (labels, in bond lengths)

const sub = (u, v) => [u[0] - v[0], u[1] - v[1]];
const add = (u, v) => [u[0] + v[0], u[1] + v[1]];
const norm = (u) => Math.hypot(u[0], u[1]);
const unit = (u) => {
  const n = norm(u) || 1;
  return [u[0] / n, u[1] / n];
};
const dot = (u, v) => u[0] * v[0] + u[1] * v[1];
const turned = ([x, y], angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];

// `points`: the drawing's atoms ([x, y], the molecule's order); `molecule`: { elements, links }; `stereo`: the
// drawing's wedges ([a, b, kind]). The points with the molecules held by hydrogen bonds put together (the first of
// each set where it is); as they are if none.
export function hydrogenBonded2D(points, molecule, stereo = []) {
  const { elements, links } = molecule;
  const n = points.length;
  const near = Array.from({ length: n }, () => []);
  for (const l of links) {
    if (l.kind === 'hbond' || l.a < 0 || l.b < 0) continue;
    near[l.a].push(l.b);
    near[l.b].push(l.a);
  }
  // the molecules (covalent parts)
  const part = new Array(n).fill(-1);
  let parts = 0;
  for (let s = 0; s < n; s++) {
    if (part[s] >= 0) continue;
    const queue = [s];
    part[s] = parts;
    while (queue.length) for (const j of near[queue.shift()]) if (part[j] < 0) { part[j] = parts; queue.push(j); }
    parts += 1;
  }
  const hbonds = links.filter((l) => l.kind === 'hbond' && l.a >= 0 && l.b >= 0 && part[l.a] !== part[l.b]);
  const within = links.filter((l) => l.kind === 'hbond' && l.a >= 0 && l.b >= 0 && part[l.a] === part[l.b]);
  if (!hbonds.length && !within.length) return points;
  const out = points.map((p) => [...p]);
  // hydrogen bonds within a molecule: its end atoms at them (a C=O's O, an O–H's H) on whichever side of their bond
  // makes the bonds shortest (salicylaldehyde's pseudo-ring)
  if (within.length) turnEnds(out, within);
  // An end atom's two places: as it is, or mirrored across the line of its neighbour's other bond (where that
  // neighbour has two bonds only, the other one not double: no stereocentre, no E/Z changed)
  function flipsOf(e) {
    if (near[e].length !== 1) return null;
    const m0 = near[e][0];
    if (near[m0].length !== 2) return null;
    const other = near[m0].find((j) => j !== e);
    const link = links.find((l) => l.kind !== 'hbond' && ((l.a === m0 && l.b === other) || (l.b === m0 && l.a === other)));
    if ((link?.order ?? 1) === 2 && near[other].length > 1) return null;
    if (stereo.some(([a, b, kind]) => kind && kind !== 'wavy' && [a, b].includes(m0))) return null;
    return { e, m: m0, o: other };
  }
  function turnEnds(pts, bonds) {
    const flips = [];
    for (const l of bonds) for (const x of [l.a, l.b]) {
      const f = flipsOf(x);
      if (f && !flips.some((g) => g.e === f.e)) flips.push(f);
    }
    if (!flips.length || flips.length > 8) return;
    const mirrored = ({ e, m: m0, o }) => {
      // (the end atom across the line from the other neighbour through its own)
      const axis = unit(sub(pts[m0], pts[o]));
      const v = sub(pts[e], pts[m0]);
      const along = dot(v, axis);
      return add(pts[m0], sub([axis[0] * 2 * along, axis[1] * 2 * along], v));
    };
    const original = flips.map(({ e }) => pts[e]);
    const other = flips.map(mirrored);
    let best = null;
    for (let mask = 0; mask < 2 ** flips.length; mask++) {
      flips.forEach(({ e }, k) => { pts[e] = mask & (1 << k) ? other[k] : original[k]; });
      let score = bonds.reduce((sum, l) => sum + norm(sub(pts[l.a], pts[l.b])), 0);
      // (no atom on another)
      for (const { e } of flips) for (let j = 0; j < pts.length; j++) if (j !== e && norm(sub(pts[e], pts[j])) < 0.5) score += 10;
      if (!best || score < best.score - 1e-9) best = { score, mask };
    }
    flips.forEach(({ e }, k) => { pts[e] = best.mask & (1 << k) ? other[k] : original[k]; });
  }
  if (!hbonds.length) return out;

  // where an atom's free side points: a hydrogen along its bond, any other away from its neighbours
  const free = (pts, i) => {
    if (!near[i].length) return null;
    const away = near[i].reduce((sum, j) => add(sum, unit(sub(pts[i], pts[j]))), [0, 0]);
    return norm(away) < 1e-6 ? null : unit(away);
  };
  const lengthOf = (l) => (elements[l.a] === 'H' || elements[l.b] === 'H' ? LENGTH.hydrogen : LENGTH.heavy);
  const placed = new Set();
  for (let start = 0; start < parts; start++) {
    if (placed.has(start) || !hbonds.some((l) => part[l.a] === start || part[l.b] === start)) continue;
    placed.add(start);
    const queue = [start];
    while (queue.length) {
      const here = queue.shift();
      for (const l of hbonds) {
        const next = part[l.a] === here ? part[l.b] : part[l.b] === here ? part[l.a] : null;
        if (next === null || placed.has(next)) continue;
        dock(next);
        placed.add(next);
        queue.push(next);
      }
    }
  }
  return out;

  // part k turned and moved onto the parts placed
  function dock(k) {
    const mine = [...out.keys()].filter((i) => part[i] === k);
    const theirs = [...out.keys()].filter((i) => placed.has(part[i]));
    const bonds = hbonds.filter((l) => (part[l.a] === k && placed.has(part[l.b])) || (part[l.b] === k && placed.has(part[l.a])))
      .map((l) => (part[l.a] === k ? { i: l.a, j: l.b, length: lengthOf(l) } : { i: l.b, j: l.a, length: lengthOf(l) }));
    const ends = new Set(bonds.flatMap(({ i, j }) => [i, j]));
    const centre = mine.reduce((sum, i) => add(sum, out[i]), [0, 0]).map((v) => v / mine.length);
    const local = new Map(mine.map((i) => [i, sub(out[i], centre)]));
    // (mirrored only where nothing of it is wedged: its wedges would say the other R/S)
    const own = new Set(mine);
    const wedged = stereo.some(([a, b, kind]) => kind && kind !== 'wavy' && (own.has(a) || own.has(b)));
    let mirror = false;
    const at = (angle, t) => new Map(mine.map((i) => [i, add(turned(mirror ? [-local.get(i)[0], local.get(i)[1]] : local.get(i), angle), t)]));
    const energy = (pos) => {
      const pts = out.map((p, i) => pos.get(i) ?? p);
      let e = 0;
      for (const { i, j, length } of bonds) {
        const d = norm(sub(pts[j], pts[i]));
        e += 10 * (d - length) ** 2;
        const u = unit(sub(pts[j], pts[i]));
        const [fi, fj] = [free(pts, i), free(pts, j)];
        if (fi) e += 2 * (1 - dot(fi, u));
        if (fj) e += 2 * (1 + dot(fj, u));
      }
      for (const i of mine) {
        for (const j of theirs) {
          if (ends.has(i) && ends.has(j)) continue;
          const d = norm(sub(pts[i], pts[j]));
          if (d < ROOM) e += 5 * (ROOM - d) ** 2;
        }
      }
      return e;
    };
    // starts: 24 turns, each with its first bond's atom where its partner's free side says
    const [first] = bonds;
    const side = free(out, first.j) ?? [1, 0];
    const goal = add(out[first.j], side.map((v) => v * first.length));
    let best = null;
    for (let s = 0; s < (wedged ? 24 : 48); s++) {
      mirror = s >= 24;
      let angle = ((s % 24) * Math.PI) / 12;
      const from = local.get(first.i);
      let t = sub(goal, turned(mirror ? [-from[0], from[1]] : from, angle));
      let e = energy(at(angle, t));
      for (let step = 0.4; step > 0.002; step /= 2) {
        for (let better = true, rounds = 0; better && rounds < 40; rounds++) {
          better = false;
          for (const [da, dt] of [[step, [0, 0]], [-step, [0, 0]], [0, [step, 0]], [0, [-step, 0]], [0, [0, step]], [0, [0, -step]]]) {
            const [a2, t2] = [angle + da * 0.5, add(t, dt)];
            const e2 = energy(at(a2, t2));
            if (e2 < e) [angle, t, e, better] = [a2, t2, e2, true];
          }
        }
      }
      if (!best || e < best.e) best = { e, angle, t, mirror };
    }
    mirror = best.mirror;
    for (const [i, p] of at(best.angle, best.t)) out[i] = p;
  }
}
