// "A + B": molecules a plus joins into one side of a reaction. A plus joins the nearest molecule on each side of it on
// its line (one whose box reaches the plus's height, its edge at most PLUS_REACH from the plus); a chain of them,
// A + B + C, is one side. Nothing is stored: it is read from where things are, so a plus deleted, or a molecule moved
// off the line or away from it, and they are two again. What rides on a reaction arrow (reagents over it, "H2O + CO2"
// on a side arc) is the arrow's, not a side. Used by the reaction graph (cycle.js: a side one node, moved as one, an
// arrow at either of its molecules joining it) and by the plus tool (lineUpAtPlus: a plus put between two molecules
// lines the three up).
import { attachLabels, attachRiders, centre, itemsOf } from './items.js';

export const PLUS_REACH = 2.5; // how far (bond lengths) a molecule's edge may be from a plus that joins it
const LINE = 0.75; // how far above or below a molecule's box a plus's middle may be and still be on its line (half a bond: a click between two molecules a little apart)

// A molecule's (or a name's) middle line: its atoms' middle, as the select tool's guides take it (a name: its box's)
const middleY = (item) => centre(item.core?.() ?? item.box())[1];

// The two items a plus joins, of `items` (molecules and texts standing for molecules, none riding on an arrow):
// { left, right }, either null
export function plusNeighbours(plus, items) {
  const [x, y] = [plus.x, plus.y];
  let left = null;
  let right = null;
  for (const item of items) {
    const box = item.box();
    if (y < box.minY - LINE || y > box.maxY + LINE) continue;
    if (box.maxX <= x + 0.05 && x - box.maxX <= PLUS_REACH && (!left || box.maxX > left.box().maxX)) left = item;
    if (box.minX >= x - 0.05 && box.minX - x <= PLUS_REACH && (!right || box.minX < right.box().minX)) right = item;
  }
  return { left, right };
}

// What can be in a side: molecules and texts (a name for a molecule) not riding on an arrow and not a molecule's label
const candidates = (items) => items.filter((item) => (item.kind === 'molecule' || (item.kind === 'text' && !item.isLabel)) && !item.rides);

// The sides of `items` (layout items, riders and labels attached): [{ items, pluses }] for each two or more items
// joined by pluses; `pluses`: the plus items, each with its object
export function sidesOf(items) {
  const free = candidates(items);
  const index = new Map(free.map((item, k) => [item, k]));
  const parent = free.map((_, k) => k);
  const find = (k) => (parent[k] === k ? k : (parent[k] = find(parent[k])));
  const joins = [];
  for (const plus of items.filter((item) => item.kind === 'plus' && !item.rides)) {
    const { left, right } = plusNeighbours(plus.object, free);
    if (!left || !right) continue;
    parent[find(index.get(left))] = find(index.get(right));
    joins.push({ plus, left, right });
  }
  const sides = new Map();
  for (const join of joins) {
    const root = find(index.get(join.left));
    if (!sides.has(root)) sides.set(root, { items: [], pluses: [] });
    sides.get(root).pluses.push(join.plus);
  }
  free.forEach((item, k) => sides.get(find(k))?.items.push(item));
  return [...sides.values()];
}

// A plus just put down (`plusId`) lined up with what it joins: between two molecules, the one on the right (and what
// is joined on after it) moved up or down onto the line of the one on the left, the plus on that line in the middle
// of the gap; next to one only (A + … before B is drawn), the plus onto its line. In `doc` (inside a change), `scene`
// as drawn before. Returns whether anything moved.
export function lineUpAtPlus(doc, scene, plusId) {
  const plus = doc.pluses.get(plusId);
  if (!plus) return false;
  const all = new Set([...doc.atoms.keys(), ...doc.arrows.keys(), ...doc.texts.keys(), ...doc.pluses.keys()]);
  const items = itemsOf(doc, scene, all);
  attachRiders(items, doc);
  attachLabels(items);
  const free = candidates(items);
  const { left, right } = plusNeighbours(plus, free);
  if (!left && !right) return false;
  const y = middleY(left ?? right);
  if (left && right) {
    // (the right one with whatever other pluses join on after it, its labels too: one block, moved up or down)
    const others = items.filter((item) => !(item.kind === 'plus' && item.object.id === plusId));
    const side = sidesOf(others).find((s) => s.items.includes(right));
    const block = side && !side.items.includes(left) ? side : { items: [right], pluses: [] };
    const dy = y - middleY(right);
    if (Math.abs(dy) > 1e-6) {
      for (const item of block.items) [item, ...(item.labels ?? [])].forEach((m) => m.move(0, dy));
      for (const p of block.pluses) p.move(0, dy);
    }
    plus.x = (left.box().maxX + right.box().minX) / 2;
  }
  plus.y = y;
  return true;
}

// Where a molecule being dragged (its atoms `moving`, its middle `from` as the select tool takes it) would stand next
// to a plus with a molecule on its other side only: on that molecule's line, as far from the plus as that one is, so
// that a side keeps one gap all along (A + B + C). In `doc` as drawn in `scene` (the drag's start): [{ at: [x, y]
// for `from`, line: [x1, y, x2, y] a guide along the side }]
export function plusGapTargets(doc, scene, moving, from) {
  const all = new Set([...doc.atoms.keys(), ...doc.arrows.keys(), ...doc.texts.keys(), ...doc.pluses.keys()]);
  const items = itemsOf(doc, scene, all);
  attachRiders(items, doc);
  attachLabels(items);
  const mine = items.find((item) => item.kind === 'molecule' && item.atomIds.some((id) => moving.has(id)));
  if (!mine || mine.rides) return [];
  const box = mine.box();
  const lift = from[1] - middleY(mine); // (its middle line below or above the point the drag goes by)
  const free = candidates(items).filter((item) => item !== mine);
  const targets = [];
  for (const plus of items.filter((item) => item.kind === 'plus' && !item.rides && !moving.has(item.object.id))) {
    const p = plus.object;
    const { left, right } = plusNeighbours(p, free);
    if (!left === !right) continue;
    const other = left ?? right;
    const y = middleY(other);
    const ink = other.box();
    if (left) {
      const gap = p.x - ink.maxX;
      const x = p.x + gap + (from[0] - box.minX);
      targets.push({ at: [x, y + lift], line: [ink.minX, y, p.x + gap + (box.maxX - box.minX), y] });
    } else {
      const gap = ink.minX - p.x;
      const x = p.x - gap - (box.maxX - from[0]);
      targets.push({ at: [x, y + lift], line: [p.x - gap - (box.maxX - box.minX), y, ink.maxX, y] });
    }
  }
  return targets;
}
