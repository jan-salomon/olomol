// A molecule drawn as its Newman projection along one bond (the Newman projection tool): the bond clicked seen end on,
// the end nearer the click in front. Like the Fischer projection (chains.js), the molecule is drawn anew, not made
// again: every atom keeps its id (curved arrows, charges, lone pairs and texts on it stay), each group moved with its
// further atoms as they were drawn (turned, never mirrored), and the whole checked by its SMILES, drawing nothing that
// would change it.
//
// The conformation: staggered, the front's largest group up and the back's largest down (anti), the most stable
// one, as books start; the panel turns the back carbon by 60° from there. Largest: the most heavy atoms, then the
// heavier first atom. Each of the two carbons' other groups go the way round that keeps its R/S (RDKit's CIP labels),
// as the Fischer projection decides its crossings. An implicit hydrogen on either carbon is drawn as an H: a Newman
// projection shows all three groups on each.
//
// A bond in a six-membered ring drawn as a chair: the ring seen along it and along the bond parallel to it (C1–C2 and
// C5–C4, the end nearer the click C1), as the template draws cyclohexane (newman.js cyclohexaneNewmanShape): each group
// in its slot, axial or equatorial as in the chair, an H drawn in each empty slot of the four carbons seen end on.
//
// Refused: not a single bond between two atoms with three groups each besides each other ('bond': a double bond, an
// end with a double bond, a carbonyl carbon), a bond in a ring not drawn as a chair ('ring': a flat ring, another size;
// 'fused'), a bond already seen end on ('already'),
// a stereocentre whose side isn't drawn ('open', n), the SMILES changed ('stereo').
import { chemistry, cipOf, moleculeAt, nowOf, smilesOf } from './chains.js';
import { NEWMAN_REACH, cyclohexaneNewmanShape, isEndOn, newmanAngles } from './newman.js';
import { readChair } from './ringFlip.js';
import { atomicNumber } from './elements.js';
import { electronsOf } from './valence.js';
import { addAtom, addBond, bondsByAtom, otherEnd } from '../model/doc.js';
import { smallestRings } from '../model/graph.js';

const covalent = (bond) => bond.kind !== 'hbond' && bond.kind !== 'link';
const DEGREE = Math.PI / 180;

// Is the bond a–b in a ring of any size (its two ends joined another way: a macrocycle too, which smallestRings,
// up to twelve atoms, doesn't list)?
function joinedOtherwise(a, b, byAtom) {
  const seen = new Set([a]);
  for (const stack = [a]; stack.length;) {
    const id = stack.pop();
    for (const bond of byAtom.get(id) ?? []) {
      if (bond.kind === 'link') continue;
      const to = otherEnd(bond, id);
      if ((id === a && to === b) || seen.has(to)) continue;
      if (to === b) return true;
      seen.add(to);
      stack.push(to);
    }
  }
  return false;
}

// Is the bond a–b one of a ring's bonds?
function inRing(doc, a, b, byAtom) {
  for (const ring of smallestRings(doc, byAtom).values()) {
    const at = ring.indexOf(a);
    if (at >= 0 && (ring[(at + 1) % ring.length] === b || ring[(at - 1 + ring.length) % ring.length] === b)) return true;
  }
  return false;
}

export async function toNewman(RDKit, given, bondId, frontId) {
  const axle = given.bonds.get(bondId);
  if (!axle || !covalent(axle) || axle.kind) return { error: 'bond' };
  if (isEndOn(given, axle)) return { error: 'already' };
  const front = frontId === axle.b ? axle.b : axle.a;
  const back = otherEnd(axle, front);
  if (axle.order !== 1) return { error: 'bond' };
  const byAtom = bondsByAtom(given);
  if (inRing(given, front, back, byAtom)) return ringNewman(RDKit, given, axle, front, back, byAtom);
  // (a larger ring, a macrocycle: its two sides one ring, not two groups apart)
  if (joinedOtherwise(front, back, byAtom)) return { error: 'ring' };

  // each end's groups besides the other end: three, all on single bonds (implicit hydrogens counted)
  const links = (id) => (byAtom.get(id) ?? []).filter(covalent);
  const groupOf = (root, from) => {
    const members = new Set([root]);
    for (const stack = [root]; stack.length;) {
      const id = stack.pop();
      for (const b of byAtom.get(id) ?? []) {
        const to = otherEnd(b, id);
        if (to === from || to === front || to === back || members.has(to) || b.kind === 'link') continue;
        members.add(to);
        stack.push(to);
      }
    }
    return [...members];
  };
  const heavy = (members) => members.filter((id) => given.atoms.get(id).el !== 'H').length;
  const groupsAt = {};
  for (const end of [front, back]) {
    const bonds = links(end).filter((b) => otherEnd(b, end) !== otherEnd(axle, end));
    if (bonds.some((b) => b.order !== 1 || b.kind)) return { error: 'bond' };
    const hydrogens = electronsOf(given.atoms.get(end), links(end)).hydrogens;
    if (bonds.length + hydrogens !== 3) return { error: 'bond' };
    groupsAt[end] = bonds.map((b) => {
      const root = otherEnd(b, end);
      const members = groupOf(root, end);
      return { root, members, size: heavy(members) * 200 + (atomicNumber(given.atoms.get(root).el) ?? 0) };
    });
    for (let k = 0; k < hydrogens; k++) groupsAt[end].push({ added: true, size: 1 });
    // (a ring through this carbon: its two groups are one ring, which can't be put on two sides apart)
    const seen = new Set();
    for (const g of groupsAt[end].filter((x) => !x.added)) {
      if (g.members.some((id) => seen.has(id))) return { error: 'ringEnd' };
      g.members.forEach((id) => seen.add(id));
    }
  }

  // what is to be kept: the SMILES (its labels drawn out) and each stereocentre's CIP label
  const ids = moleculeAt(given, front, byAtom);
  const before = chemistry(RDKit, given, ids);
  const want = smilesOf(RDKit, before.drawn, before.ids);
  if (!want) return { error: 'stereo' };
  if (want.open) return { error: 'open', n: want.open };
  const wanted = cipOf(RDKit, before.drawn, before.ids);

  const doc = structuredClone(given);
  // the bond seen end on, the front atom its first (newman.js: bond.a in front)
  const bond = doc.bonds.get(bondId);
  Object.assign(bond, { a: front, b: back, newman: true, stereo: '' });
  delete bond.z;
  const [f, b] = [given.atoms.get(front), given.atoms.get(back)];
  const centre = [(f.x + b.x) / 2, (f.y + b.y) / 2];
  for (const id of [front, back]) Object.assign(doc.atoms.get(id), { x: centre[0], y: centre[1] });

  // the hydrogens drawn: an H atom for each implicit one
  const added = [];
  for (const end of [front, back]) {
    for (const g of groupsAt[end].filter((x) => x.added)) {
      const h = addAtom(doc, centre[0], centre[1], 'H');
      addBond(doc, end, h.id);
      Object.assign(g, { root: h.id, members: [h.id] });
      added.push(h.id);
    }
  }

  // a group put on its carbon towards `angle` (radians, y down), its first atom a bond away, its further atoms
  // turned with it as they were drawn: the bond to the carbon pointing where the group goes
  const at = (id) => (given.atoms.has(id) ? [given.atoms.get(id).x, given.atoms.get(id).y] : null);
  const place = (group, from, angle) => {
    const dir = [Math.cos(angle), Math.sin(angle)];
    const spot = [centre[0] + NEWMAN_REACH * dir[0], centre[1] + NEWMAN_REACH * dir[1]];
    if (group.added) {
      Object.assign(doc.atoms.get(group.root), { x: spot[0], y: spot[1] });
      return;
    }
    const [fx, fy] = at(from);
    const [rx, ry] = at(group.root);
    const turn = angle - Math.atan2(ry - fy, rx - fx);
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    for (const id of group.members) {
      const [x, y] = at(id);
      const [dx, dy] = [x - rx, y - ry];
      Object.assign(doc.atoms.get(id), { x: spot[0] + c * dx - s * dy, y: spot[1] + s * dx + c * dy });
    }
  };

  // staggered: the front's largest up, the back's largest down (anti); the others round them
  const angles = newmanAngles(60, groupsAt[front].some((g) => !g.added && heavy(g.members) > 0));
  const bySize = (end) => [...groupsAt[end]].sort((p, q) => q.size - p.size);
  const order = { [front]: bySize(front), [back]: bySize(back) };
  // (front: up, lower right, lower left; back: upper right, down, upper left: the largest at index 1)
  const slots = { [front]: [0, 1, 2], [back]: [1, 0, 2] };
  const put = () => {
    for (const end of [front, back]) {
      order[end].forEach((g, k) => place(g, end, angles[end === front ? 'front' : 'back'][slots[end][k]]));
    }
  };
  put();

  // no wedges at the two carbons: their bonds are read as the projection's
  for (const other of doc.bonds.values()) {
    if (other.id === bondId) continue;
    if ([front, back].includes(other.a) || [front, back].includes(other.b)) {
      other.stereo = '';
      delete other.z;
    }
  }

  // each carbon's two smaller groups the way round that keeps its R/S
  const all = [...ids, ...added];
  const got = nowOf(RDKit, doc, all).cip;
  let swapped = false;
  for (const end of [front, back]) {
    if (!wanted.has(end) || wanted.get(end) === got.get(end)) continue;
    const list = order[end];
    [list[1], list[2]] = [list[2], list[1]];
    swapped = true;
  }
  if (swapped) put();
  if (nowOf(RDKit, doc, all).smiles !== want.smiles) return { error: 'stereo' };
  return { doc, atoms: all, removed: [], added, centres: [front, back].filter((id) => wanted.has(id)), front, back };
}

// The ring through `front` and `back` seen along that bond (see above), or { error }
async function ringNewman(RDKit, given, axle, front, back, byAtom) {
  const ring = [...smallestRings(given, byAtom).values()].find((r) => r.length === 6 && r.includes(front) && r.includes(back));
  if (!ring) return { error: 'ring' };
  const read = readChair(given, ring, byAtom);
  if (read.error) return { error: read.error === 'fused' ? 'fused' : 'ring' };
  // (a spiro ring: its two bonds would each take a slot, and the ring on them can't sit in both)
  if (read.groups.some((g) => g.spiro)) return { error: 'spiro' };
  // C1 the end clicked, C2 the other, on round the ring
  const at = ring.indexOf(front);
  const step = ring[(at + 1) % 6] === back ? 1 : 5;
  const order = Array.from({ length: 6 }, (_, k) => ring[(at + step * k) % 6]);
  const ids = moleculeAt(given, front, byAtom);
  const before = chemistry(RDKit, given, ids);
  const want = smilesOf(RDKit, before.drawn, before.ids);
  if (!want) return { error: 'stereo' };
  const middle = order.reduce((m, id) => [m[0] + given.atoms.get(id).x / 6, m[1] + given.atoms.get(id).y / 6], [0, 0]);
  const inRingIds = new Set(ring);
  const links = (id) => (byAtom.get(id) ?? []).filter(covalent);
  // the chair drawn, or the other one; and seen so, or mirrored on the page: the one that is the same stereoisomer
  for (const flip of [false, true]) {
    for (const mirror of [1, -1]) {
      const shape = cyclohexaneNewmanShape(flip);
      const point = (k) => [middle[0] + mirror * shape.ring[k][0], middle[1] + shape.ring[k][1]];
      const dirOf = (k, slot) => [mirror * shape.slots[k][slot].dir[0], shape.slots[k][slot].dir[1]];
      const doc = structuredClone(given);
      order.forEach((id, k) => Object.assign(doc.atoms.get(id), { x: point(k)[0], y: point(k)[1] }));
      // the two bonds seen end on, the front carbon first; no wedges at the ring
      const bondOf = (p, q) => [...doc.bonds.values()].find((b) => (b.a === p && b.b === q) || (b.a === q && b.b === p));
      for (const [f, b] of [[order[0], order[1]], [order[4], order[3]]]) Object.assign(bondOf(f, b), { a: f, b, newman: true });
      for (const bond of doc.bonds.values()) {
        if (inRingIds.has(bond.a) || inRingIds.has(bond.b)) {
          bond.stereo = '';
          delete bond.z;
        }
      }
      // each group in its slot, its further atoms turned with it as drawn
      const taken = new Map(order.map((id) => [id, new Set()]));
      const place = (g, dir) => {
        const k = order.indexOf(g.ring);
        const [rx, ry] = [given.atoms.get(g.first).x, given.atoms.get(g.first).y];
        const [cx, cy] = [given.atoms.get(g.ring).x, given.atoms.get(g.ring).y];
        const turn = Math.atan2(dir[1], dir[0]) - Math.atan2(ry - cy, rx - cx);
        const [c, sn] = [Math.cos(turn), Math.sin(turn)];
        const spot = [point(k)[0] + NEWMAN_REACH * dir[0], point(k)[1] + NEWMAN_REACH * dir[1]];
        for (const id of g.members) {
          const [dx, dy] = [given.atoms.get(id).x - rx, given.atoms.get(id).y - ry];
          Object.assign(doc.atoms.get(id), { x: spot[0] + c * dx - sn * dy, y: spot[1] + sn * dx + c * dy });
        }
      };
      // the four carbons seen end on: each group in its slot as it projects
      const between = [];
      for (const g of read.groups) {
        taken.get(g.ring).add(g.slot);
        const k = order.indexOf(g.ring);
        if (k === 2 || k === 5) between.push(g);
        else place(g, dirOf(k, g.slot));
      }
      // the hydrogens of the four carbons seen end on, drawn in their empty slots
      const added = [];
      for (const k of [0, 1, 3, 4]) {
        const id = order[k];
        let hydrogens = electronsOf(given.atoms.get(id), links(id)).hydrogens;
        for (const slot of ['axial', 'equatorial']) {
          if (!hydrogens || taken.get(id).has(slot)) continue;
          const dir = dirOf(k, slot);
          const h = addAtom(doc, point(k)[0] + NEWMAN_REACH * dir[0], point(k)[1] + NEWMAN_REACH * dir[1], 'H');
          addBond(doc, id, h.id);
          added.push(h.id);
          hydrogens -= 1;
        }
      }
      const all = [...ids, ...added];
      // C3 and C6, between the two projections: an axial group straight out (up from the upper one, down from the
      // lower), an equatorial one, which points nearly at the viewer or away, tilted 35° to one side as a wedge or a
      // hashed wedge (the drawing lies a little, as a perspective drawing does); each way tried, the one that is the
      // same stereoisomer kept (an axial bond in the page's plane says nothing of its side: it may need a wedge too)
      const TILT = 35 * DEGREE;
      const ways = between.map((g) => {
        const k = order.indexOf(g.ring);
        const out = Math.sign(shape.ring[k][1]) || 1;
        if (g.slot === 'axial') return ['', 'wedge', 'hash'].map((stereo) => ({ dir: [0, out], stereo }));
        return [-1, 1].flatMap((side) => ['wedge', 'hash'].map((stereo) => ({ dir: [mirror * side * Math.sin(TILT), out * Math.cos(TILT)], stereo })));
      });
      const tries = ways.reduce((list, options) => list.flatMap((done) => options.map((o) => [...done, o])), [[]]);
      for (const choice of tries) {
        between.forEach((g, n) => {
          place(g, choice[n].dir);
          const bond = bondOf(g.ring, g.first);
          Object.assign(bond, { a: g.ring, b: g.first, stereo: choice[n].stereo });
        });
        if (nowOf(RDKit, doc, all).smiles === want.smiles) {
          const wanted = cipOf(RDKit, before.drawn, before.ids);
          return { doc, atoms: all, removed: [], added, centres: order.filter((id) => wanted.has(id)), front, back, ring: order };
        }
      }
    }
  }
  return { error: 'stereo' };
}
