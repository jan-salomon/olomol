// A molecule drawn as its sawhorse projection along one bond (the sawhorse tool): the bond clicked seen from above and
// to the side, the end nearer the click in front (lower left), the other behind it (upper right), staggered, the two
// largest groups anti. The first projection drawn the general way: not from a template but from a small model in 3D
// (the two carbons and their groups, tetrahedral), turned to the textbook's view and drawn by rules: each bond as long as
// a bond on the page (the drawing lying a little, as Turn in 3D's does where a bond points at the viewer), a group that
// points towards the viewer a wedge, one away a hashed wedge, and each atom's depth kept (atom.z, bond.z: the mist,
// a bond behind broken where one in front crosses it). So it is read as any drawing with wedges, and checked by its
// SMILES as the other projections are: every atom keeps its id, groups move with their further atoms (turned, never
// mirrored), each stereocentre's groups the way round that keeps its R/S.
//
// Refused as the Newman projection (toNewman.js): 'bond', 'ring', 'ringEnd', 'open', 'stereo'.
import { chemistry, cipOf, moleculeAt, nowOf, smilesOf } from './chains.js';
import { atomicNumber } from './elements.js';
import { electronsOf } from './valence.js';
import { addAtom, addBond, bondsByAtom, otherEnd } from '../model/doc.js';
import { smallestRings } from '../model/graph.js';

const covalent = (bond) => bond.kind !== 'hbond' && bond.kind !== 'link';
const DEGREE = Math.PI / 180;
const TILT = 70.53 * DEGREE; // a group's bond from the C–C axis: 180° − 109.47°
// the view: turned about the upright axis, then tipped forwards, so that the back carbon is up and to the right; of these,
// the one whose bonds at each carbon stand furthest apart on the page (bestView)
const TURNS = [-25, -30, -35, -40, -45, -50, -55, -60, -65].map((d) => d * DEGREE);
const TIPS = [10, 15, 20, 25, 30, 35, 40].map((d) => d * DEGREE);
const AXLE = 1.5; // the C–C bond's length on the page, longer than a bond: the projection's spine, room for the labels
const DEPTH = 0.3; // a group this far towards the viewer or away (in bond lengths) gets a wedge or hashed wedge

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

// A point of the model turned to a view: [x right, y up, z towards the viewer]
function viewed([x, y, z], [turn, tip]) {
  // about the upright axis
  const [x1, z1] = [x * Math.cos(turn) + z * Math.sin(turn), -x * Math.sin(turn) + z * Math.cos(turn)];
  // tipped forwards about the horizontal axis
  return [x1, y * Math.cos(tip) - z1 * Math.sin(tip), y * Math.sin(tip) + z1 * Math.cos(tip)];
}

// The view in which the four bonds at each carbon (its three groups' and the C–C bond) stand furthest apart on the
// page, the back carbon up and to the right, the front's first group (its largest) pointing down and the back's up
function bestView(ends) {
  let best = null;
  for (const turn of TURNS) {
    for (const tip of TIPS) {
      const view = [turn, tip];
      const page = (p) => { const [x, y] = viewed(p, view); return [x, -y]; };
      let spread = Infinity;
      let fits = true;
      for (const { at, other, tips, first } of ends) {
        const c = page(at);
        const angles = [other, ...tips].map((p) => { const q = page(p); return Math.atan2(q[1] - c[1], q[0] - c[0]); });
        const sorted = [...angles].sort((a, b) => a - b);
        for (let k = 0; k < sorted.length; k++) spread = Math.min(spread, ((k + 1 < sorted.length ? sorted[k + 1] : sorted[0] + 2 * Math.PI) - sorted[k]));
        // (the largest group upright: within 40° of straight down in front, of straight up at the back)
        const upright = first === 'down' ? Math.PI / 2 : -Math.PI / 2;
        if (Math.abs(Math.atan2(Math.sin(angles[1] - upright), Math.cos(angles[1] - upright))) > 40 * DEGREE) fits = false;
      }
      const [pf, pb] = [page(ends[0].at), page(ends[1].at)];
      if (!(pb[0] > pf[0] && pb[1] < pf[1])) fits = false;
      if (fits && (!best || spread > best.spread)) best = { view, spread };
    }
  }
  return best?.view ?? [TURNS[3], TIPS[3]];
}

// `turn`: the back carbon turned on by so many thirds (0, 1, 2: the three staggered ones, the panel's turns), each of
// its groups one place on. The bond seen along marked (`sawhorse`: { turn, front: 'a' or 'b', the end in front }), so
// that the panel knows the drawing as the sawhorse projection it is, and the tool clicked on it again draws it flat.
export async function toSawhorse(RDKit, given, bondId, frontId, { turn = 0 } = {}) {
  const axle = given.bonds.get(bondId);
  if (!axle || !covalent(axle) || axle.kind || axle.order !== 1) return { error: 'bond' };
  const front = frontId === axle.b ? axle.b : axle.a;
  const back = otherEnd(axle, front);
  const byAtom = bondsByAtom(given);
  if (inRing(given, front, back, byAtom) || joinedOtherwise(front, back, byAtom)) return { error: 'ring' };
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
      return { root, bond: b.id, members, size: heavy(members) * 200 + (atomicNumber(given.atoms.get(root).el) ?? 0) };
    });
    for (let k = 0; k < hydrogens; k++) groupsAt[end].push({ added: true, size: 1 });
    const seen = new Set();
    for (const g of groupsAt[end].filter((x) => !x.added)) {
      if (g.members.some((id) => seen.has(id))) return { error: 'ringEnd' };
      g.members.forEach((id) => seen.add(id));
    }
  }
  const ids = moleculeAt(given, front, byAtom);
  const before = chemistry(RDKit, given, ids);
  const want = smilesOf(RDKit, before.drawn, before.ids);
  if (!want) return { error: 'stereo' };
  if (want.open) return { error: 'open', n: want.open };
  const wanted = cipOf(RDKit, before.drawn, before.ids);

  const doc = structuredClone(given);
  const [f, b] = [given.atoms.get(front), given.atoms.get(back)];
  const centre = [(f.x + b.x) / 2, (f.y + b.y) / 2];
  const added = [];
  for (const end of [front, back]) {
    for (const g of groupsAt[end].filter((x) => x.added)) {
      const h = addAtom(doc, centre[0], centre[1], 'H');
      const bond = addBond(doc, end, h.id);
      Object.assign(g, { root: h.id, bond: bond.id, members: [h.id] });
      added.push(h.id);
    }
  }
  // the model: the front carbon at the origin, the back one a bond behind it (−z); each one's groups tetrahedral round
  // the axis, leaning away from the other carbon; staggered, the largest groups anti (front down, back up)
  const model = new Map([[front, [0, 0, 0]], [back, [0, 0, -1]]]);
  const direction = (end, angle) => {
    const lean = end === front ? Math.cos(TILT) : -Math.cos(TILT);
    return [Math.sin(TILT) * Math.cos(angle), Math.sin(TILT) * Math.sin(angle), lean];
  };
  const slots = {
    [front]: [-90, 30, 150].map((d) => d * DEGREE),
    [back]: [90, -30, 210].map((d) => d * DEGREE),
  };
  const bySize = (end) => [...groupsAt[end]].sort((p, q) => q.size - p.size);
  const order = { [front]: bySize(front), [back]: bySize(back) };
  // (turned on: each back group a place on round the back carbon; a turn by thirds keeps its R/S)
  const k = ((turn % 3) + 3) % 3;
  if (k) order[back] = [...order[back].slice(k), ...order[back].slice(0, k)];
  // the view: its bonds furthest apart on the page
  const tipOf = (end, k) => model.get(end).map((v, i) => v + direction(end, slots[end][k])[i]);
  const view = bestView([
    { at: model.get(front), other: model.get(back), tips: [0, 1, 2].map((k) => tipOf(front, k)), first: 'down' },
    { at: model.get(back), other: model.get(front), tips: [0, 1, 2].map((k) => tipOf(back, k)), first: 'up' },
  ]);
  // the page: the axle's middle where the bond was; each atom of the model turned to the view, x right, y down
  const axleOnPage = (() => {
    const [p, q] = [viewed(model.get(front), view), viewed(model.get(back), view)];
    return Math.hypot(q[0] - p[0], q[1] - p[1]);
  })();
  const scale = AXLE / axleOnPage;
  const onPage = (point) => {
    const [x, y, z] = viewed(point, view);
    return [x * scale, -y * scale, z];
  };
  const [pf, pb] = [onPage(model.get(front)), onPage(model.get(back))];
  const shift = [centre[0] - (pf[0] + pb[0]) / 2, centre[1] - (pf[1] + pb[1]) / 2];
  const at = (end) => (end === front ? pf : pb);
  const at3 = (id) => (doc.atoms.has(id) ? [doc.atoms.get(id).x, doc.atoms.get(id).y] : null);
  const put = () => {
    for (const end of [front, back]) {
      const [cx, cy, cz] = at(end);
      Object.assign(doc.atoms.get(end), { x: cx + shift[0], y: cy + shift[1], z: Math.round(cz * 1000) / 1000 });
      order[end].forEach((g, k) => {
        const d = direction(end, slots[end][k]);
        const tip = onPage(model.get(end).map((v, i) => v + d[i]));
        // (each bond as long as a bond on the page, whatever its depth)
        const [dx, dy] = [tip[0] - cx, tip[1] - cy];
        const length = Math.hypot(dx, dy) || 1;
        const angle = Math.atan2(dy, dx);
        const spot = [cx + shift[0] + dx / length, cy + shift[1] + dy / length];
        if (g.added) Object.assign(doc.atoms.get(g.root), { x: spot[0], y: spot[1] });
        else {
          // its further atoms turned with it, as they were drawn
          const [fx, fy] = [given.atoms.get(end).x, given.atoms.get(end).y];
          const [rx, ry] = [given.atoms.get(g.root).x, given.atoms.get(g.root).y];
          const turn = angle - Math.atan2(ry - fy, rx - fx);
          const [c, s] = [Math.cos(turn), Math.sin(turn)];
          for (const id of g.members) {
            const [px, py] = [given.atoms.get(id).x - rx, given.atoms.get(id).y - ry];
            Object.assign(doc.atoms.get(id), { x: spot[0] + c * px - s * py, y: spot[1] + s * px + c * py });
          }
        }
        // its depth, and a wedge or hashed wedge where it stands out of the page (the narrow end at its carbon)
        const depth = tip[2] - cz;
        for (const id of g.members) doc.atoms.get(id).z = Math.round(tip[2] * 1000) / 1000;
        const bond = doc.bonds.get(g.bond);
        Object.assign(bond, { a: end, b: g.root, stereo: depth > DEPTH ? 'wedge' : depth < -DEPTH ? 'hash' : '' });
        bond.z = Math.round(((cz + tip[2]) / 2) * 1000) / 1000;
      });
    }
    const axleBond = doc.bonds.get(bondId);
    Object.assign(axleBond, { stereo: '', z: Math.round(((pf[2] + pb[2]) / 2) * 1000) / 1000, sawhorse: { turn: k, front: front === axleBond.a ? 'a' : 'b' } });
    delete axleBond.newman;
  };
  put();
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
  return { doc, atoms: all, removed: [], added, centres: [front, back].filter((id) => wanted.has(id)), front, back, sawhorse: true };
}

// Is this bond a sawhorse projection's, as the sawhorse tool drew it (marked, both its atoms with their depth, as
// long as it was drawn)? Its front atom and turn, or null (drawn otherwise since: the mark stale).
export function sawhorseOf(doc, bond) {
  if (!bond?.sawhorse) return null;
  const [a, b] = [doc.atoms.get(bond.a), doc.atoms.get(bond.b)];
  if (!a || !b || typeof a.z !== 'number' || typeof b.z !== 'number') return null;
  if (Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - AXLE) > 0.3) return null;
  const front = bond.sawhorse.front === 'b' ? bond.b : bond.a;
  return { front, back: front === bond.a ? bond.b : bond.a, turn: bond.sawhorse.turn ?? 0 };
}
