// Drawn hydrogens: the implicit H of some atoms as H atoms of their own
// (a proton transfer needs an H to point an arrow at), and back. New H
// atoms go into the widest gaps between the atom's bonds, evenly; an atom
// that ends up with two bonds stays bent (H–O–C, not H–O–C in a line). On a
// chair's ring atom they go on its free places, axial or equatorial, as the
// chair templates draw them.
import { freeChairSlots } from '../chem/ringFlip.js';
import { electronsByAtom } from '../chem/valence.js';
import { addAtom, addBond, bondsByAtom, deleteObjects, otherEnd } from '../model/doc.js';
import { smallestRings } from '../model/graph.js';
import { sproutAngle } from './build.js';
import { chemistry, moleculeAt, smilesOf } from '../chem/chains.js';
import { t } from '../i18n/i18n.js';

const TURN = 2 * Math.PI;

// Directions for `count` new bonds next to bonds at `angles` (or into these `only` gaps, { from, size }).
function newDirections(angles, count, only = null) {
  if (!angles.length) return Array.from({ length: count }, (_, k) => -Math.PI / 2 + (k * TURN) / count);
  const sorted = [...angles].sort((p, q) => p - q);
  const gaps = only ? only.map((g) => ({ ...g, n: 0 })) : sorted.map((a, k) => ({ from: a, size: (k + 1 < sorted.length ? sorted[k + 1] : sorted[0] + TURN) - a, n: 0 }));
  for (let k = 0; k < count; k++) gaps.reduce((best, g) => (g.size / (g.n + 1) > best.size / (best.n + 1) ? g : best)).n++;
  return gaps.flatMap((g) => Array.from({ length: g.n }, (_, k) => g.from + (g.size * (k + 1)) / (g.n + 1)));
}

// The drawn H atoms that can go back to being implicit: plain single
// bonds, no charge, isotope, arrows or orbitals of their own (an arrow from
// its bond, an E2's C–H, counts as its own: it stays with it).
function drawnHydrogens(doc, ids, byAtom) {
  const used = new Set();
  for (const curve of doc.curves.values()) {
    for (const end of [curve.from, curve.to]) {
      for (const id of [end.atom, end.newBond]) if (id !== undefined) used.add(id);
      const bond = end.bond !== undefined ? doc.bonds.get(end.bond) : null;
      if (bond) used.add(bond.a).add(bond.b);
    }
  }
  for (const orbital of doc.orbitals?.values() ?? []) used.add(orbital.atom);
  const found = [];
  for (const id of ids) {
    for (const bond of byAtom.get(id) ?? []) {
      const h = doc.atoms.get(otherEnd(bond, id));
      if (h.el !== 'H' || h.charge || h.isotope || h.radical || used.has(h.id) || bond.order !== 1 || bond.stereo) continue;
      if (byAtom.get(h.id).length === 1 && doc.atoms.get(id).el !== 'H') found.push({ h: h.id, parent: id });
    }
  }
  return found;
}

// What the button does for these atoms: 'draw' (some have implicit H),
// 'hide' (some have drawn H) or null.
export function hydrogenAction(doc, ids) {
  const electrons = electronsByAtom(doc);
  if (ids.some((id) => doc.atoms.get(id)?.el !== 'H' && electrons.get(id)?.hydrogens > 0)) return 'draw';
  return drawnHydrogens(doc, ids, bondsByAtom(doc)).length ? 'hide' : null;
}

// Draws the implicit H of `ids` (the panel's Draw the H), as one undo step. With RDKit (loaded, or loading), each
// atom's R/S is checked: an H that would turn a stereocentre round is put elsewhere, and if nowhere keeps it, left
// implicit (and said so).
export async function drawHydrogens(ed, ids) {
  let RDKit = null;
  try {
    // (loaded here, not at the top: Node, which runs the tests, has the browser's loader not)
    RDKit = await (await import('../io/rdkit.js')).getRDKit();
  } catch {
    // (drawn without the check)
  }
  let kept = [];
  ed.change((doc) => {
    kept = drawHydrogensIn(doc, ids, RDKit);
  });
  if (kept.length) ed.say(t('{n} hydrogens not drawn: drawn, they would have turned a stereocentre round.', { n: kept.length }));
}

// The same in `doc`; returns the atoms whose H stayed implicit (each place would have changed its R/S)
export function drawHydrogensIn(doc, ids, RDKit = null) {
  const electrons = electronsByAtom(doc);
  // the chairs these atoms are in: their free places, read before any H is added
  const onChair = new Map();
  const wanted = new Set(ids);
  // (smallestRings has each ring once for each of its bonds: each chair read once)
  const seen = new Set();
  const rings = [];
  for (const ring of smallestRings(doc).values()) {
    const key = [...ring].sort((p, q) => p - q).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    rings.push(ring);
    if (ring.length !== 6 || !ring.some((id) => wanted.has(id))) continue;
    for (const [id, free] of freeChairSlots(doc, ring) ?? []) onChair.set(id, free);
  }
  // each molecule as drawn now (its SMILES, its labels drawn out: R/S and E/Z), to keep
  const before = new Map();
  const smilesNow = (id) => {
    const members = moleculeAt(doc, id);
    const { drawn, ids: drawnIds } = chemistry(RDKit, doc, members);
    return smilesOf(RDKit, drawn, drawnIds)?.smiles ?? null;
  };
  const smilesBefore = (id) => {
    if (!RDKit) return null;
    const key = Math.min(...moleculeAt(doc, id));
    if (!before.has(key)) before.set(key, smilesNow(id));
    return before.get(key);
  };
  const skipped = [];
  for (const id of ids) {
    const atom = doc.atoms.get(id);
    const count = electrons.get(id)?.hydrogens ?? 0;
    if (!atom || atom.el === 'H' || !count) continue;
    const was = smilesBefore(id);
    const free = onChair.get(id);
    if (free && free.length >= count) {
      for (const { x, y } of free.slice(0, count)) addBond(doc, id, addAtom(doc, x, y, 'H').id);
      if (atom.hCount !== null && atom.hCount !== undefined) atom.hCount = 0;
      continue;
    }
    const byAtom = bondsByAtom(doc);
    const angles = byAtom.get(id).map((bond) => {
      const other = doc.atoms.get(otherEnd(bond, id));
      return Math.atan2(other.y - atom.y, other.x - atom.x);
    });
    // (not into a ring: the gap towards the middle of a ring the atom is in, only if there is no other)
    const inward = rings.filter((ring) => ring.includes(id)).map((ring) => {
      const c = ring.reduce((m, r) => [m[0] + doc.atoms.get(r).x / ring.length, m[1] + doc.atoms.get(r).y / ring.length], [0, 0]);
      return Math.atan2(c[1] - atom.y, c[0] - atom.x);
    });
    // one bond and one H: bent, as a chain goes on
    const options = angles.length === 1 && count === 1 ? [[sproutAngle(doc, id, byAtom)]] : placements(angles, count, inward);
    // (a wedge at the atom: an H also tried as the opposite one, a hashed wedge for a wedge; on an atom of a double
    // bond, a wavy bond: the drawing leaving its side open, as it was, where an H in one place would say E or Z)
    const own = byAtom.get(id).find((b) => b.a === id && (b.stereo === 'wedge' || b.stereo === 'hash'));
    const kinds = own ? ['', own.stereo === 'wedge' ? 'hash' : 'wedge'] : [''];
    if (byAtom.get(id).some((b) => b.order === 2 && !b.kind)) kinds.push('wavy');
    // (a hydrogen count set by hand, a carbene's CH₂, counts the drawn ones too: set before the check, which
    // otherwise sees them twice, CH₂ with two drawn H as CH₄, and keeps them all back)
    const hCount = atom.hCount;
    if (hCount !== null && hCount !== undefined) atom.hCount = 0;
    let done = false;
    for (const directions of options) {
      for (const stereo of kinds) {
        const added = directions.map((a) => {
          const h = addAtom(doc, atom.x + Math.cos(a), atom.y + Math.sin(a), 'H');
          const bond = addBond(doc, id, h.id, 1, stereo ? { stereo } : {});
          return [h.id, bond.id];
        });
        // (kept if the molecule is as it was, R/S and E/Z; without RDKit, the first place)
        if (!RDKit || !was || smilesNow(id) === was) {
          done = true;
          break;
        }
        for (const [h, bond] of added) {
          doc.bonds.delete(bond);
          doc.atoms.delete(h);
        }
      }
      if (done) break;
    }
    if (!done) {
      atom.hCount = hCount;
      skipped.push(id);
    }
  }
  return skipped;
}

// Where `count` new H can go next to bonds at `angles`: first spread into the widest gaps away from `inward` (the
// middles of rings), then each other gap for one H alone (count 1), the inward ones last
function placements(angles, count, inward) {
  const sorted = [...angles].sort((p, q) => p - q);
  const gaps = sorted.map((a, k) => ({ from: a, size: (k + 1 < sorted.length ? sorted[k + 1] : sorted[0] + TURN) - a }));
  const holds = (g, a) => ((((a - g.from) % TURN) + TURN) % TURN) < g.size;
  const isInward = (g) => inward.some((a) => holds(g, a));
  const out = gaps.filter((g) => !isInward(g));
  const first = out.length ? newDirections(out.flatMap((g) => [g.from, g.from + g.size]), count, out) : newDirections(angles, count);
  const options = [first];
  if (count === 1) for (const g of [...out, ...gaps.filter(isInward)]) options.push([g.from + g.size / 2]);
  return options;
}
export function hideHydrogens(ed, ids) {
  ed.change((doc) => {
    const found = drawnHydrogens(doc, ids, bondsByAtom(doc));
    for (const { parent } of found) {
      const atom = doc.atoms.get(parent);
      if (atom.hCount !== null && atom.hCount !== undefined) atom.hCount += 1;
    }
    deleteObjects(doc, found.map((f) => f.h));
  });
}
