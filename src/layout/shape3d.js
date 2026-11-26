// The 3D shape of a drawing from a 3D view (Turn in 3D), read back from the drawing itself: each atom's place on the
// page as seen and its depth (atom.z, the mist's), and for an end atom drawn further out than seen (its bond seen
// nearly end on: threeD.js's lengthenEnds) how long its bond is seen (atom.seenLength). Nothing else is kept: the
// panel's sliders turn the drawing on from there, and Turn in 3D opens on it as drawn, its stick model the shape with
// hydrogens placed on it by RDKit's geometry (the same every time; no 3D model built anew, which can come out another
// conformer).
import { molfile3D } from './threeD.js';

// The shape of a molecule (`atomIds`, its atoms) as drawn now: [x, y, z] each (x right, y up, z towards the viewer,
// in the drawing's units), centred; null when an atom has no depth (not drawn from a 3D view, or drawn anew since).
export function shapeOf(doc, atomIds) {
  if (atomIds.length < 2) return null;
  const atoms = atomIds.map((id) => doc.atoms.get(id));
  if (atoms.some((a) => !a || typeof a.z !== 'number')) return null;
  const index = new Map(atomIds.map((id, k) => [id, k]));
  const points = atoms.map((a) => [a.x, -a.y, a.z]);
  // (an end atom drawn further out than seen: where it is seen, along its bond)
  atoms.forEach((a, k) => {
    if (!(a.seenLength > 0 && a.seenLength < 1)) return;
    const bonds = [...doc.bonds.values()].filter((b) => b.kind !== 'link' && b.kind !== 'hbond' && (b.a === a.id || b.b === a.id) && index.has(b.a === a.id ? b.b : b.a));
    if (bonds.length !== 1) return;
    const n = points[index.get(bonds[0].a === a.id ? bonds[0].b : bonds[0].a)];
    points[k] = [n[0] + (points[k][0] - n[0]) * a.seenLength, n[1] + (points[k][1] - n[1]) * a.seenLength, points[k][2]];
  });
  const middle = [0, 1, 2].map((q) => points.reduce((sum, p) => sum + p[q], 0) / points.length);
  return { points3: points.map((p) => p.map((v, q) => v - middle[q])) };
}

// The end atoms a drawing from a 3D view draws further out than they are seen (`points3`: the view, `points`: the
// drawing, `links`: the molecule's bonds by index): Map atom index -> how long its bond is seen, as a fraction of how
// long it is drawn.
export function shortenedEnds(points3, points, links) {
  const out = new Map();
  const neighbours = points.map(() => []);
  for (const l of links) {
    if (l.kind === 'hbond') continue;
    neighbours[l.a].push(l.b);
    neighbours[l.b].push(l.a);
  }
  neighbours.forEach((list, i) => {
    if (list.length !== 1) return;
    const n = list[0];
    const seen = Math.hypot(points3[i][0] - points3[n][0], points3[i][1] - points3[n][1]);
    const drawn = Math.hypot(points[i][0] - points[n][0], points[i][1] - points[n][1]);
    if (drawn > 1e-6 && seen < drawn - 1e-4) out.set(i, Math.round((seen / drawn) * 10000) / 10000);
  });
  return out;
}

const ANGSTROM = 1.54; // a bond of the drawing in Å (C–C): RDKit puts the hydrogens at their own bond lengths in Å

// The stick model of a shape, as Turn in 3D shows one ({ elements, bonds, groups, drawn, base }): the molecule's atoms
// where the shape has them, and its hydrogens where RDKit's geometry puts them on that (tetrahedral, trigonal, a
// methyl staggered); null for a molecule with labels (their groups aren't in the shape) or one RDKit can't read.
export function shapeSticks(RDKit, molecule, points3) {
  if (molecule.elements.includes('*')) return null;
  let block = null;
  const mol = RDKit.get_mol(molfile3D(molecule.molfile, points3.map((p) => p.map((v) => v * ANGSTROM))), JSON.stringify({ removeHs: false }));
  if (!mol) return null;
  try {
    mol.add_hs_in_place();
    block = mol.get_molblock();
  } catch {
    return null;
  } finally {
    mol.delete();
  }
  // (the molblock's atoms with their z, and its bonds)
  const lines = block.split('\n');
  const counts = lines.findIndex((line) => /V2000/.test(line));
  if (counts < 0) return null;
  const [nAtoms, nBonds] = [Number.parseInt(lines[counts].slice(0, 3), 10), Number.parseInt(lines[counts].slice(3, 6), 10)];
  const atoms = lines.slice(counts + 1, counts + 1 + nAtoms).map((line) => ({ x: Number(line.slice(0, 10)), y: Number(line.slice(10, 20)), z: Number(line.slice(20, 30)) }));
  const bonds = lines.slice(counts + 1 + nAtoms, counts + 1 + nAtoms + nBonds).map((line) => ({ a: Number.parseInt(line.slice(0, 3), 10) - 1, b: Number.parseInt(line.slice(3, 6), 10) - 1 }));
  const own = molecule.elements.length;
  if (atoms.length < own) return null;
  const elements = [...molecule.elements];
  const base = points3.map((p) => [...p]);
  const sticks = molecule.links.map((l) => [l.a, l.b, l.order ?? 1, l.kind ?? null]);
  for (let k = own; k < atoms.length; k++) {
    elements.push('H');
    base.push([atoms[k].x / ANGSTROM, atoms[k].y / ANGSTROM, atoms[k].z / ANGSTROM]);
  }
  for (const b of bonds) if (b.a >= own || b.b >= own) sticks.push([b.a, b.b, 1, null]);
  return { elements, bonds: sticks, groups: [], drawn: own, base };
}
