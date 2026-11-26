// Groups put on a ring atom by the tools that draw a molecule anew (the chair, the Haworth projection and back):
// a spiro ring set on both of its ring atom's places at once, and a group drawn as its mirror image where that keeps
// it off the rest. A group mirrored across its own bond, its wedges and hashed wedges swapped and its depths turned
// round, is the same group: in space it is turned half round its bond (a double bond's E/Z is a shape, which this
// keeps); the ring atom it hangs on isn't touched. Every tool checks the molecule afterwards anyway (RDKit's SMILES).
import { drawingProblems } from './clean.js';

// (a mirror on the page with everything towards the viewer turned away and back: the group turned half round its own
// bond in space, which no stereocentre can tell from the group as it was. Its wedges swapped, and its depths, where
// it was drawn from a 3D view, the other way)
const swapWedges = (doc, members) => {
  for (const bond of doc.bonds.values()) {
    if (!members.has(bond.a) || !members.has(bond.b)) continue;
    if (bond.stereo === 'wedge') bond.stereo = 'hash';
    else if (bond.stereo === 'hash') bond.stereo = 'wedge';
    if (typeof bond.z === 'number') bond.z = -bond.z;
  }
  for (const id of members) {
    const atom = doc.atoms.get(id);
    if (typeof atom.z === 'number') atom.z = -atom.z;
  }
};

// The wedges and depths of a group's bonds and atoms (`members`) in `doc` as they are in `given`: a group laid out
// again from the drawing it came from (its places worked out from `given` each time) gets its wedges from there too,
// not those of a mirror image drawn before
export function stereoAsGiven(given, doc, members) {
  const set = new Set(members);
  for (const bond of doc.bonds.values()) {
    if (!set.has(bond.a) || !set.has(bond.b) || !given.bonds.has(bond.id)) continue;
    const was = given.bonds.get(bond.id);
    bond.stereo = was.stereo;
    if (typeof was.z === 'number') bond.z = was.z;
  }
  for (const id of set) {
    const was = given.atoms.get(id);
    if (was && typeof was.z === 'number') doc.atoms.get(id).z = was.z;
  }
}

// The group's atoms (`members`) of `doc` mirrored across the line through `origin` along `dir`, its wedges swapped
export function mirrorGroup(doc, members, origin, dir) {
  const set = new Set(members);
  const length = Math.hypot(dir[0], dir[1]) || 1;
  const [ux, uy] = [dir[0] / length, dir[1] / length];
  for (const id of set) {
    const atom = doc.atoms.get(id);
    const [dx, dy] = [atom.x - origin[0], atom.y - origin[1]];
    const along = dx * ux + dy * uy;
    Object.assign(atom, { x: origin[0] + 2 * along * ux - dx, y: origin[1] + 2 * along * uy - dy });
  }
  swapWedges(doc, set);
}

const cross = (p, q) => p[0] * q[1] - p[1] * q[0];
const unit = ([x, y]) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

// A spiro ring on its ring atom: its two bonds (to `firsts`, [a, b], as drawn in `given`) put along `dirs` ([to a,
// to b], each as long as its bond is to be) from the ring atom's new place `centre`, the ring turned (and scaled to
// those bonds) as one piece; where the two bonds can't be turned onto those places (they go round the ring atom
// the other way), the ring's mirror image, its wedges swapped. `members`: the ring's atoms (all beyond the ring atom).
export function placeSpiro(given, doc, ringAtom, firsts, members, centre, dirs) {
  const r0 = given.atoms.get(ringAtom);
  const was = firsts.map((id) => [given.atoms.get(id).x - r0.x, given.atoms.get(id).y - r0.y]);
  const mirror = Math.sign(cross(was[0], was[1])) !== Math.sign(cross(dirs[0], dirs[1]));
  const m = ([x, y]) => (mirror ? [x, -y] : [x, y]);
  const [a, b] = was.map((v) => unit(m(v)));
  const [p, q] = dirs.map(unit);
  const turn = Math.atan2(p[1] + q[1], p[0] + q[0]) - Math.atan2(a[1] + b[1], a[0] + b[0]);
  const scale = (Math.hypot(...dirs[0]) + Math.hypot(...dirs[1])) / ((Math.hypot(...was[0]) + Math.hypot(...was[1])) || 1);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  for (const id of members) {
    const atom = given.atoms.get(id);
    const [x, y] = m([atom.x - r0.x, atom.y - r0.y]);
    Object.assign(doc.atoms.get(id), { x: centre[0] + scale * (c * x - s * y), y: centre[1] + scale * (s * x + c * y) });
  }
  stereoAsGiven(given, doc, members);
  if (mirror) swapWedges(doc, new Set(members));
}

// Each group (`groups`: [{ members, ring (its ring atom's id), first }], spiro rings left out) drawn so that the
// molecule (`ids`) has fewer crossing bonds and atoms on each other, where it can be, the largest groups first: as its
// mirror image (across its own bond, wedges swapped), or with the rest of it turned about its first atom by a sixth or
// a third of a turn (its bond to the ring staying; not where that first atom has a wedge of its own: its R/S is drawn
// by where its bonds point). Changes `doc`.
export function untangle(doc, groups, ids) {
  const cost = () => { const p = drawingProblems(doc, ids); return p.crossings + p.overlaps; };
  let now = cost();
  if (!now) return;
  for (const g of [...groups].sort((p, q) => q.members.length - p.members.length)) {
    if (g.members.length < 2) continue;
    const saved = new Map(g.members.map((id) => [id, [doc.atoms.get(id).x, doc.atoms.get(id).y]]));
    const stereo = new Map([...doc.bonds.values()].filter((b) => g.members.includes(b.a) && g.members.includes(b.b)).map((b) => [b.id, b.stereo]));
    const restore = () => {
      for (const [id, [x, y]] of saved) Object.assign(doc.atoms.get(id), { x, y });
      for (const [id, st] of stereo) doc.bonds.get(id).stereo = st;
    };
    const r = doc.atoms.get(g.ring);
    const f = doc.atoms.get(g.first);
    const wedged = [...doc.bonds.values()].some((b) => b.a === g.first && (b.stereo === 'wedge' || b.stereo === 'hash'));
    const tail = g.members.filter((id) => id !== g.first);
    const bend = (by) => () => {
      const [c, s] = [Math.cos(by), Math.sin(by)];
      for (const id of tail) {
        const a = doc.atoms.get(id);
        const [dx, dy] = [a.x - f.x, a.y - f.y];
        Object.assign(a, { x: f.x + c * dx - s * dy, y: f.y + s * dx + c * dy });
      }
    };
    const options = [() => mirrorGroup(doc, g.members, [r.x, r.y], [f.x - r.x, f.y - r.y])];
    if (!wedged && tail.length) for (const by of [1, -1, 2, -2]) options.push(bend((by * Math.PI) / 3));
    let best = null;
    for (const option of options) {
      option();
      const then = cost();
      if (then < now && (!best || then < best.cost)) best = { option, cost: then };
      restore();
    }
    if (best) {
      best.option();
      now = best.cost;
    }
    if (!now) return;
  }
}
