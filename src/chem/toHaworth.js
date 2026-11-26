// A ring drawn as its Haworth projection (the Haworth projection tool), and a Haworth projection drawn as a flat ring
// with wedges again. Like the Fischer and Newman projections (chains.js, toNewman.js), the molecule is drawn anew, not
// made again: every atom keeps its id, each group moves with its further atoms as they were drawn (turned, never
// mirrored), each stereocentre is decided by RDKit's CIP labels, and the whole is checked by its SMILES, drawing
// nothing that would change it. It starts from the molecule, not from one way of drawing it: a flat ring with wedges,
// a chair, a ring seen in a Newman projection all give the same Haworth projection.
//
// Haworth: the ring as the templates draw it (projections.js RINGS): a six-membered ring as a pyranose, a five-
// membered one as a furanose, a ring O (else N, S) at the back right, C1 (its neighbour with a heteroatom on it, the
// anomeric carbon; else the one without a carbon on it) on the right, the ring's sides tapered (perspective) and its
// front bold. Each ring atom's groups straight up and down (the top face up); on the left written backwards (HO).
// A ring without a heteroatom keeps the way round it was drawn. Implicit hydrogens stay implicit, as in the templates.
//
// Flat: a Haworth projection clicked again: a regular ring where it was, each ring atom's groups pointing out from it,
// on a stereocentre the one on the top face a wedge, the one below a hashed wedge.
//
// Refused: no ring of five or six ('noRing'), a ring with a double bond in it or on it ('double'), fused or bridged
// rings ('fused'), more than two groups on a ring atom ('crowded'), a stereocentre whose side isn't drawn ('open', n),
// the SMILES changed ('stereo').
import { chemistry, cipOf, moleculeAt, nowOf, smilesOf } from './chains.js';
import { RINGS } from './projections.js';
import { bondsByAtom, otherEnd } from '../model/doc.js';
import { smallestRings } from '../model/graph.js';

const covalent = (bond) => bond.kind !== 'hbond' && bond.kind !== 'link';
const SCALE = 1.45; // as the templates (projections.js haworthDoc)
const UP = 0.85; // a group's bond, straight up or down; 0.65 of it where it points into the ring
const HETERO = ['O', 'N', 'S'];

// The ring at or nearest `start` (five or six atoms) and its groups, or { error }
function ringAt(given, start, byAtom) {
  // (each ring once: smallestRings lists one for each of its bonds)
  const unique = new Map();
  for (const r of smallestRings(given, byAtom).values()) unique.set([...r].sort((p, q) => p - q).join(), r);
  const rings = [...unique.values()];
  const molecule = new Set(moleculeAt(given, start, byAtom));
  const mine = rings.filter((r) => r.every((id) => molecule.has(id)));
  const ring = mine.find((r) => r.includes(start) && (r.length === 5 || r.length === 6))
    ?? (mine.filter((r) => r.length === 5 || r.length === 6).length === 1 ? mine.find((r) => r.length === 5 || r.length === 6) : null);
  if (!ring) return { error: 'noRing' };
  const inRing = new Set(ring);
  if (rings.some((r) => r !== ring && r.filter((id) => inRing.has(id)).length >= 2)) return { error: 'fused' };
  const links = (id) => (byAtom.get(id) ?? []).filter(covalent);
  for (const id of ring) if (links(id).some((b) => b.order !== 1)) return { error: 'double' };
  const groups = new Map();
  for (const id of ring) {
    const own = links(id).filter((b) => !inRing.has(otherEnd(b, id)));
    if (own.length > 2) return { error: 'crowded' };
    groups.set(id, own.map((b) => {
      const root = otherEnd(b, id);
      const members = new Set([root]);
      for (const stack = [root]; stack.length;) {
        const at = stack.pop();
        for (const x of byAtom.get(at) ?? []) {
          const to = otherEnd(x, at);
          if (to === id || members.has(to) || x.kind === 'link') continue;
          if (inRing.has(to)) return null;
          members.add(to);
          stack.push(to);
        }
      }
      return { root, bond: b.id, members: [...members] };
    }));
    if (groups.get(id).some((g) => g === null)) return { error: 'fused' };
  }
  return { ring, groups };
}

// A group put on its ring atom (now at `centre`) towards `dir`, its first atom `reach` away, its further atoms turned
// with it as they were drawn
function placeGroup(given, doc, group, from, centre, dir, reach) {
  const [fx, fy] = [given.atoms.get(from).x, given.atoms.get(from).y];
  const [rx, ry] = [given.atoms.get(group.root).x, given.atoms.get(group.root).y];
  const turn = Math.atan2(dir[1], dir[0]) - Math.atan2(ry - fy, rx - fx);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const spot = [centre[0] + reach * dir[0], centre[1] + reach * dir[1]];
  for (const id of group.members) {
    const [dx, dy] = [given.atoms.get(id).x - rx, given.atoms.get(id).y - ry];
    Object.assign(doc.atoms.get(id), { x: spot[0] + c * dx - s * dy, y: spot[1] + s * dx + c * dy });
  }
}

// What is kept: the SMILES (labels drawn out) and the CIP labels; or { error }
function keeping(RDKit, given, ids) {
  const before = chemistry(RDKit, given, ids);
  const want = smilesOf(RDKit, before.drawn, before.ids);
  if (!want) return { error: 'stereo' };
  if (want.open) return { error: 'open', n: want.open };
  return { want, wanted: cipOf(RDKit, before.drawn, before.ids) };
}

// Is this ring drawn as a Haworth projection (its sides tapered)?
export function isHaworth(doc, ring) {
  const inRing = new Set(ring);
  return [...doc.bonds.values()].some((b) => b.stereo === 'perspective' && inRing.has(b.a) && inRing.has(b.b));
}

// `turn`: a Haworth projection drawn again turned ('left', 'right': each ring atom one place round, as seen from above;
// 'over': turned upside down about the upright line through its middle, left and right swapped), not flat
export async function toHaworth(RDKit, given, start, { turn = null } = {}) {
  const byAtom = bondsByAtom(given);
  const found = ringAt(given, start, byAtom);
  if (found.error) return found;
  const { ring } = found;
  const haworth = isHaworth(given, ring);
  if (haworth && !turn) return toFlat(RDKit, given, start, found, byAtom);
  if (!haworth && turn) return { error: 'notHaworth' };
  // a ring carbon's H drawn beside another group: implicit, as the templates have it (a carbon at the ring's left
  // or right end with both its groups drawn upright says nothing of its side, projections.js)
  const removed = [];
  const groups = new Map([...found.groups].map(([id, list]) => {
    const own = list.filter((g) => !(list.length === 2 && g.members.length === 1 && given.atoms.get(g.root).el === 'H'));
    for (const g of list) if (!own.includes(g)) removed.push(g.root);
    return [id, own];
  }));
  const ids = moleculeAt(given, start, byAtom);
  const kept = keeping(RDKit, given, ids);
  if (kept.error) return kept;
  const { want, wanted } = kept;
  const n = ring.length;
  const template = RINGS[n === 6 ? 'pyranose' : 'furanose'].atoms.map(([, x, y]) => [SCALE * x, SCALE * y]);
  // the ring's order on the template: the heteroatom first (the back right), C1 next; or as drawn
  const hetero = ring.find((id) => HETERO.includes(given.atoms.get(id).el));
  const element = (id) => given.atoms.get(id).el;
  const orders = [];
  for (const way of [1, -1]) {
    for (let at = 0; at < n; at++) orders.push(Array.from({ length: n }, (_, k) => ring[(at + way * k + n * n) % n]));
  }
  const score = (order) => {
    if (hetero !== undefined) {
      if (order[0] !== hetero) return Infinity;
      // C1: the anomeric carbon (a heteroatom on it), else the one without a carbon group (C5 has CH2OH)
      const onIt = (id) => groups.get(id).map((g) => element(g.root));
      const c1 = onIt(order[1]).some((el) => HETERO.includes(el)) ? 0 : 2;
      const c5 = onIt(order[n - 1]).some((el) => HETERO.includes(el)) ? 1 : 0;
      return c1 + c5 + (onIt(order[1]).includes('C') ? 0.5 : 0);
    }
    // (no heteroatom: each ring atom on the corner nearest where it was drawn, round the ring as drawn)
    const mid = ring.reduce((m, id) => [m[0] + given.atoms.get(id).x / n, m[1] + given.atoms.get(id).y / n], [0, 0]);
    const tmid = template.reduce((m, p) => [m[0] + p[0] / n, m[1] + p[1] / n], [0, 0]);
    return order.reduce((sum, id, k) => {
      const a = Math.atan2(given.atoms.get(id).y - mid[1], given.atoms.get(id).x - mid[0]);
      const b = Math.atan2(template[k][1] - tmid[1], template[k][0] - tmid[0]);
      return sum + Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    }, 0);
  };
  orders.sort((p, q) => score(p) - score(q));
  // (turned: the order it is drawn in now, one place on, or the other way round)
  if (turn) {
    const now = haworthOrder(given, ring, template);
    if (!now) return { error: 'notHaworth' };
    // (turned over: about the upright line through the ring's middle, each corner to its mirror one, back right to back
    // left, right to left, front right to front left; its groups up for down, RDKit deciding below)
    const tmid = template.reduce((s, p) => s + p[0] / n, 0);
    const mirror = template.map(([x, y]) => template.reduce((best, [x2, y2], j) => {
      const d = Math.hypot(x2 - (2 * tmid - x), y2 - y);
      return !best || d < best.d ? { j, d } : best;
    }, null).j);
    const next = turn === 'over' ? (() => { const out = []; now.forEach((id, k) => { out[mirror[k]] = id; }); return out; })()
      : turn === 'left' ? [...now.slice(1), now[0]] : [now[n - 1], ...now.slice(0, n - 1)];
    orders.splice(0, orders.length, next);
  }
  const mid = ring.reduce((m, id) => [m[0] + given.atoms.get(id).x / n, m[1] + given.atoms.get(id).y / n], [0, 0]);
  const tmid = template.reduce((m, p) => [m[0] + p[0] / n, m[1] + p[1] / n], [0, 0]);
  const tried = new Set();
  for (const order of orders.slice(0, 2)) {
    if (tried.has(order.join())) continue;
    tried.add(order.join());
    const doc = structuredClone(given);
    for (const id of removed) {
      doc.atoms.delete(id);
      for (const [bid, b] of doc.bonds) if (b.a === id || b.b === id) doc.bonds.delete(bid);
    }
    const spot = (k) => [mid[0] + template[k][0] - tmid[0], mid[1] + template[k][1] - tmid[1]];
    order.forEach((id, k) => Object.assign(doc.atoms.get(id), { x: spot(k)[0], y: spot(k)[1] }));
    // the ring's bonds: C1→C2 and C4←C3 tapered (their wide end in front), the rest plain; no wedges at the ring
    const bondOf = (p, q) => [...doc.bonds.values()].find((b) => (b.a === p && b.b === q) || (b.a === q && b.b === p));
    for (let k = 0; k < n; k++) Object.assign(bondOf(order[k], order[(k + 1) % n]), { stereo: '' });
    Object.assign(bondOf(order[1], order[2]), { a: order[1], b: order[2], stereo: 'perspective' });
    Object.assign(bondOf(order[3], order[4]), { a: order[4], b: order[3], stereo: 'perspective' });
    for (const bond of doc.bonds.values()) {
      if (ring.includes(bond.a) || ring.includes(bond.b)) delete bond.z;
      if ((ring.includes(bond.a) || ring.includes(bond.b)) && bond.stereo !== 'perspective') bond.stereo = '';
    }
    // each ring atom's two places, [up, down]: its groups the first up, the second down (a lone group up); then
    // swapped where that keeps its R/S
    const ringMiddle = order.reduce((sum, id) => sum + doc.atoms.get(id).y / n, 0);
    const centreX = order.reduce((sum, id) => sum + doc.atoms.get(id).x / n, 0);
    const places = new Map(order.map((id) => [id, [groups.get(id)[0] ?? null, groups.get(id)[1] ?? null]]));
    const put = () => {
      for (const id of order) {
        const atom = doc.atoms.get(id);
        const depth = atom.y - ringMiddle;
        places.get(id).forEach((g, k) => {
          if (!g) return;
          const dy = k === 0 ? -1 : 1;
          // (shorter where it points into the ring: up from the front, down from the back)
          const inward = Math.abs(depth) > 0.2 && Math.sign(dy) !== Math.sign(depth);
          placeGroup(given, doc, g, id, [atom.x, atom.y], [0, dy], inward ? 0.65 * UP : UP);
          // (on the left, written backwards: HO)
          const root = doc.atoms.get(g.root);
          if (atom.x < centreX - 0.3 && !inward) root.hSide = 'left';
          else delete root.hSide;
        });
      }
    };
    put();
    const all = ids.filter((id) => !removed.includes(id));
    const got = nowOf(RDKit, doc, all).cip;
    let changed = false;
    for (const id of order) {
      if (!wanted.has(id) || wanted.get(id) === got.get(id)) continue;
      places.get(id).reverse();
      changed = true;
    }
    if (changed) put();
    if (nowOf(RDKit, doc, all).smiles === want.smiles) return { doc, atoms: all, removed, added: [], centres: order.filter((id) => wanted.has(id)), ring: order, haworth: true, turned: turn };
  }
  return { error: 'stereo' };
}

// The ring atoms of a Haworth projection in the template's order (the back right first, C1 on the right…), by where
// each is drawn, or null (not one atom on each corner)
function haworthOrder(doc, ring, template) {
  const n = ring.length;
  const mid = ring.reduce((m, id) => [m[0] + doc.atoms.get(id).x / n, m[1] + doc.atoms.get(id).y / n], [0, 0]);
  const tmid = template.reduce((m, p) => [m[0] + p[0] / n, m[1] + p[1] / n], [0, 0]);
  const order = template.map(([x, y]) => {
    const want = [x - tmid[0] + mid[0], y - tmid[1] + mid[1]];
    return ring.reduce((best, id) => {
      const d = Math.hypot(doc.atoms.get(id).x - want[0], doc.atoms.get(id).y - want[1]);
      return !best || d < best.d ? { id, d } : best;
    }, null).id;
  });
  return new Set(order).size === n ? order : null;
}

// Any drawing of a ring of five or six (a chair, a ring seen in a Newman projection, a Haworth projection, a flat ring)
// drawn as a flat ring with wedges: by way of its Haworth projection, which starts from the molecule. The zigzag tool
// on a molecule whose main chain is a ring, a projection's "flat with wedges". Errors: toHaworth's.
export async function flatRing(RDKit, given, start) {
  const found = ringAt(given, start, bondsByAtom(given));
  if (found.error) return found;
  if (isHaworth(given, found.ring)) return toHaworth(RDKit, given, start);
  const haworth = await toHaworth(RDKit, given, start);
  if (haworth.error) return haworth;
  const flat = await toHaworth(RDKit, haworth.doc, start);
  return flat.error ? flat : { ...flat, removed: [...new Set([...(haworth.removed ?? []), ...(flat.removed ?? [])])] };
}

// A Haworth projection drawn as a flat ring with wedges (see the top)
async function toFlat(RDKit, given, start, { ring, groups }, byAtom) {
  const ids = moleculeAt(given, start, byAtom);
  const kept = keeping(RDKit, given, ids);
  if (kept.error) return kept;
  const { want, wanted } = kept;
  const n = ring.length;
  const doc = structuredClone(given);
  const mid = ring.reduce((m, id) => [m[0] + given.atoms.get(id).x / n, m[1] + given.atoms.get(id).y / n], [0, 0]);
  // a regular ring, a bond long; each atom at its angle as drawn, in the same order round
  const radius = 1 / (2 * Math.sin(Math.PI / n));
  const first = Math.atan2(given.atoms.get(ring[0]).y - mid[1], given.atoms.get(ring[0]).x - mid[0]);
  const turnWay = (() => {
    const a1 = Math.atan2(given.atoms.get(ring[1]).y - mid[1], given.atoms.get(ring[1]).x - mid[0]);
    return Math.sin(a1 - first) >= 0 ? 1 : -1;
  })();
  const angle = (k) => first + turnWay * (2 * Math.PI * k) / n;
  ring.forEach((id, k) => Object.assign(doc.atoms.get(id), { x: mid[0] + radius * Math.cos(angle(k)), y: mid[1] + radius * Math.sin(angle(k)) }));
  for (const bond of doc.bonds.values()) {
    if (ring.includes(bond.a) || ring.includes(bond.b)) {
      bond.stereo = '';
      delete bond.z;
    }
  }
  // each ring atom's groups out from the ring: one straight out, two either side of that; on a stereocentre the one
  // that was up a wedge, the one that was down a hashed wedge (narrow end at the ring); elsewhere plain bonds (a
  // methylcyclohexane's methyl says nothing by its side)
  const plan = ring.map((id, k) => ({ id, k, list: groups.get(id).map((g) => ({ ...g, up: given.atoms.get(g.root).y < given.atoms.get(id).y })) }));
  const put = () => {
    for (const { id, k, list } of plan) {
      const out = angle(k);
      const at = [doc.atoms.get(id).x, doc.atoms.get(id).y];
      const spread = list.length === 2 ? [-0.5, 0.5] : [0];
      list.forEach((g, i) => {
        const a = out + spread[i];
        placeGroup(given, doc, g, id, at, [Math.cos(a), Math.sin(a)], 1);
        Object.assign(doc.bonds.get(g.bond), { a: id, b: g.root, stereo: wanted.has(id) ? (g.up ? 'wedge' : 'hash') : '' });
        delete doc.atoms.get(g.root).hSide;
      });
    }
  };
  put();
  // (each ring atom's side checked: where its R/S came out the other way, its wedges the other way round)
  const got = nowOf(RDKit, doc, ids).cip;
  let changed = false;
  for (const p of plan) {
    if (!wanted.has(p.id) || wanted.get(p.id) === got.get(p.id)) continue;
    for (const g of p.list) g.up = !g.up;
    changed = true;
  }
  if (changed) put();
  if (nowOf(RDKit, doc, ids).smiles !== want.smiles) return { error: 'stereo' };
  return { doc, atoms: ids, removed: [], added: [], centres: ring.filter((id) => wanted.has(id)), ring, flat: true };
}
