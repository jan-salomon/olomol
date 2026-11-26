// Is a drawing clean: no bonds crossing, no atoms on each other (Redraw's test: layout/geometry.js layoutProblems).
// The tools that draw a molecule anew (a chair, a Haworth projection) keep what they draw only if it is clean or at
// least no worse than what they were given: a part already crossed as it was drawn (a macrocycle as a layout engine
// left it) moves with the rest and isn't held against them. Clean or refuse: a drawing that is right but can't be
// read is no better than a wrong one.
import { layoutProblems, medianBondLength } from '../layout/geometry.js';

// Atoms on each other: closer than this many bond lengths (Redraw's 0.4); where one is a hydrogen, 0.2 (a molecule
// with every H drawn has the H of neighbouring carbons 0.35 apart, and that reads well)
const CLOSE = 0.4;
const CLOSE_H = 0.2;

// { crossings, overlaps } among these atoms of `doc` and their bonds (hydrogen bonds and links left out)
export function drawingProblems(doc, ids) {
  const list = ids.filter((id) => doc.atoms.has(id));
  const index = new Map(list.map((id, i) => [id, i]));
  const points = list.map((id) => [doc.atoms.get(id).x, doc.atoms.get(id).y]);
  const pairs = [...doc.bonds.values()].filter((b) => !b.kind && index.has(b.a) && index.has(b.b)).map((b) => [index.get(b.a), index.get(b.b)]);
  const { crossings } = layoutProblems(points, pairs);
  const bond = medianBondLength(points, pairs) || 1;
  const isH = list.map((id) => doc.atoms.get(id).el === 'H');
  // (two atoms bonded to each other aren't on each other, however short the bond: a Haworth's inward groups)
  const bonded = new Set(pairs.map(([i, j]) => (i < j ? `${i}-${j}` : `${j}-${i}`)));
  let overlaps = 0;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      if (bonded.has(`${i}-${j}`)) continue;
      const limit = (isH[i] || isH[j] ? CLOSE_H : CLOSE) * bond;
      if (Math.hypot(points[i][0] - points[j][0], points[i][1] - points[j][1]) < limit) overlaps += 1;
    }
  }
  return { crossings, overlaps };
}

// Does `after` (the molecule drawn anew) have more crossing bonds or more atoms on each other than `before` had?
export function addsProblems(before, after, ids) {
  const was = drawingProblems(before, ids);
  const now = drawingProblems(after, ids);
  return now.crossings > was.crossings || now.overlaps > was.overlaps;
}
