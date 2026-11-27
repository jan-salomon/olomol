// "A + B": molecules a plus joins into one side of a reaction (arrange/plusSides.js): one node of the reaction graph,
// lined up by the plus tool, two again once the plus is gone or a molecule moved away
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addArrow, addAtom, addBond, addPlus, emptyDoc } from '../src/model/doc.js';
import { buildScene } from '../src/render/scene.js';
import { attachLabels, attachRiders, centre, itemsOf } from '../src/arrange/items.js';
import { graphOf } from '../src/arrange/cycle.js';
import { lineUpAtPlus, sidesOf } from '../src/arrange/plusSides.js';

// an ethanol-ish molecule (C–C–O) at x, y: its atom ids
function molecule(doc, x, y) {
  const atoms = [addAtom(doc, x, y), addAtom(doc, x + 1.3, y + 0.75), addAtom(doc, x + 2.6, y, 'O')];
  addBond(doc, atoms[0].id, atoms[1].id, 1);
  addBond(doc, atoms[1].id, atoms[2].id, 1);
  return atoms.map((a) => a.id);
}
const everything = (doc) => new Set([...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.arrows.keys(), ...doc.pluses.keys(), ...doc.texts.keys()]);
const itemsNow = (doc) => {
  const items = itemsOf(doc, buildScene(doc), everything(doc));
  attachRiders(items, doc);
  attachLabels(items);
  return items;
};
const middleY = (doc, ids) => centre(itemsOf(doc, buildScene(doc), new Set(ids)).find((i) => i.kind === 'molecule').core())[1];

// A + B → C: A at 0, B at 5, C at 13; the plus at 3.6, the arrow from 8.4 to 12
function scheme({ plus = true, bOff = 0 } = {}) {
  const doc = emptyDoc();
  const a = molecule(doc, 0, 0);
  const b = molecule(doc, 5, bOff);
  const c = molecule(doc, 13, 0);
  const p = plus ? addPlus(doc, 4, 0.4) : null;
  addArrow(doc, 8.4, 0.4, 12.2, 0.4);
  return { doc, a, b, c, p };
}

test('a plus between two molecules makes them one side: one node of the reaction graph, the arrow from it', () => {
  const { doc, a, b } = scheme();
  const sides = sidesOf(itemsNow(doc));
  assert.equal(sides.length, 1);
  assert.equal(sides[0].items.length, 2);
  const graph = graphOf(doc, itemsOf(doc, buildScene(doc), everything(doc)));
  assert.equal(graph.nodes.length, 2, 'A + B one node, C the other');
  const from = graph.nodes[graph.edges[0].from];
  const atoms = from.molecules.flatMap((m) => m.atomIds);
  assert.ok([...a, ...b].every((id) => atoms.includes(id)), 'the arrow from A + B, both');
});

test('without the plus, or with B moved away from it, two molecules again', () => {
  const none = scheme({ plus: false });
  assert.equal(sidesOf(itemsNow(none.doc)).length, 0);
  const moved = scheme();
  for (const id of moved.b) moved.doc.atoms.get(id).y += 4;
  assert.equal(sidesOf(itemsNow(moved.doc)).length, 0, 'off its line');
});

test('the plus tool lines A + B up: B onto A\'s line, the plus on it in the middle of the gap', () => {
  const { doc, a, b, p } = scheme({ bOff: 1.2 });
  p.y = 1.1; // (clicked between them, B lower)
  assert.ok(lineUpAtPlus(doc, buildScene(doc), p.id));
  const y = middleY(doc, a);
  assert.ok(Math.abs(middleY(doc, b) - y) < 1e-6, 'B on A\'s line');
  assert.ok(Math.abs(p.y - y) < 1e-6, 'the plus on it too');
  const boxes = itemsOf(doc, buildScene(doc), new Set([...a, ...b])).map((i) => i.box()).sort((m, n) => m.minX - n.minX);
  assert.ok(Math.abs(p.x - (boxes[0].maxX + boxes[1].minX) / 2) < 1e-6, 'in the middle of the gap');
  // (a plus next to one molecule only, A + … before B is drawn: onto its line)
  const lone = emptyDoc();
  const m = molecule(lone, 0, 0);
  const q = addPlus(lone, 4, 1.0);
  assert.ok(lineUpAtPlus(lone, buildScene(lone), q.id));
  assert.ok(Math.abs(q.y - middleY(lone, m)) < 1e-6);
});

test('reagents riding on a reaction arrow are the arrow\'s, not a side', () => {
  const doc = emptyDoc();
  molecule(doc, 0, 0);
  const arrow = addArrow(doc, 4, 0.4, 10, 0.4);
  const r1 = molecule(doc, 4.2, -2);
  const r2 = molecule(doc, 7.4, -2);
  for (const id of [...r1, ...r2]) Object.assign(doc.atoms.get(id), { arrow: arrow.id, arrowSlot: 'above' });
  addPlus(doc, 7.1, -1.6);
  assert.equal(sidesOf(itemsNow(doc)).length, 0);
});

test('a molecule dragged next to a plus with a molecule on its other side: the same gap from the plus, on that one\'s line', async () => {
  const { plusGapTargets } = await import('../src/arrange/plusSides.js');
  const doc = emptyDoc();
  const a = molecule(doc, 0, 0);
  const p = addPlus(doc, 4.1, 0.4);
  const b = molecule(doc, 6, 2.3); // (somewhere lower right, being dragged)
  const xs = b.map((id) => doc.atoms.get(id).x);
  const ys = b.map((id) => doc.atoms.get(id).y);
  const from = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]; // (the select tool's middle)
  const [target] = plusGapTargets(doc, buildScene(doc), new Set(b), from);
  assert.ok(target);
  for (const id of b) Object.assign(doc.atoms.get(id), { x: doc.atoms.get(id).x + target.at[0] - from[0], y: doc.atoms.get(id).y + target.at[1] - from[1] });
  const boxes = itemsOf(doc, buildScene(doc), new Set([...a, ...b])).filter((i) => i.kind === 'molecule').map((i) => i.box()).sort((m, n) => m.minX - n.minX);
  assert.ok(Math.abs((p.x - boxes[0].maxX) - (boxes[1].minX - p.x)) < 1e-6, 'the same gap either side of the plus');
  assert.ok(Math.abs(middleY(doc, b) - middleY(doc, a)) < 1e-6, 'on A\'s line');
});

test('Move by hand: the only arrow between two sides goes on the line between their middles, even if drawn beside it', async () => {
  const { handStart, moveHandNodes } = await import('../src/arrange/cycle.js');
  const doc = emptyDoc();
  molecule(doc, 0, 0); addPlus(doc, 4, 0.4); molecule(doc, 5, 0);
  const arrow = addArrow(doc, 9, 1.4, 12, 1.4); // (a bond below the sides' line)
  molecule(doc, 13, 0); addPlus(doc, 17, 0.4); molecule(doc, 18, 0);
  const graph = graphOf(doc, itemsOf(doc, buildScene(doc), everything(doc)), { bare: true });
  assert.equal(graph.nodes.length, 2);
  const k = graph.edges[0].to;
  const a0 = graph.nodes[k].anchor();
  moveHandNodes(graph, [k], k, [a0[0] - 8, a0[1] + 6], 40, handStart(graph, [k]), { free: true });
  const [p, q] = [graph.nodes[graph.edges[0].from].anchor(), graph.nodes[k].anchor()];
  const mid = [(arrow.x1 + arrow.x2) / 2, (arrow.y1 + arrow.y2) / 2];
  const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
  const off = Math.abs(((mid[0] - p[0]) * dy - (mid[1] - p[1]) * dx) / Math.hypot(dx, dy));
  assert.ok(off < 1e-6, `on the line between the middles (${off.toFixed(3)} off)`);
});
