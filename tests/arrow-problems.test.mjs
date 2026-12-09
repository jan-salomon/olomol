// A curved arrow kept in the drawing is drawn, and one whose start has no electrons to give any more (an edit
// took them) is marked: scene.js curveProblem, mechanism.js's fallback arc (found by the benchmark audit of
// 8 Dec 2026: B4's edit sequences).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addAtom, addBond, addCurve, emptyDoc } from '../src/model/doc.js';
import { buildScene } from '../src/render/scene.js';

// Me2N–H's N (a lone pair) and a C=O: an arrow from the N to the carbonyl carbon
function amineAndCarbonyl() {
  const doc = emptyDoc();
  const n = addAtom(doc, 0, 0, 'N');
  for (const [x, y] of [[-0.87, 0.5], [-0.87, -0.5]]) addBond(doc, n.id, addAtom(doc, x, y).id, 1);
  const c = addAtom(doc, 2, 0);
  const o = addAtom(doc, 3, 0, 'O');
  addBond(doc, c.id, o.id, 2);
  const arrow = addCurve(doc, { atom: n.id }, { atom: c.id }, 2);
  return { doc, n, arrow };
}

// two methyl radicals, `apart` bond lengths, each with a fishhook to the new C–C bond (a termination)
function termination(apart) {
  const doc = emptyDoc();
  const a = addAtom(doc, 0, 0);
  const b = addAtom(doc, apart, 0);
  a.hCount = 3;
  b.hCount = 3;
  addCurve(doc, { atom: a.id, radical: true }, { atom: b.id, newBond: a.id }, 1);
  addCurve(doc, { atom: b.id, radical: true }, { atom: a.id, newBond: b.id }, 1);
  return { doc, a, b };
}

test('an arrow from an atom with a lone pair is not marked', () => {
  const { doc, arrow } = amineAndCarbonyl();
  const drawn = buildScene(doc).curves.get(arrow.id);
  assert.ok(drawn);
  assert.equal(drawn.problem, undefined);
});

test('an arrow whose start lost its lone pair (the N charged +1) is still drawn, and marked', () => {
  const { doc, n, arrow } = amineAndCarbonyl();
  n.charge = 1;
  const drawn = buildScene(doc).curves.get(arrow.id);
  assert.ok(drawn, 'drawn, not left out');
  assert.deepEqual(drawn.problem, { atom: n.id, el: 'N', why: 'lonePair' });
  n.charge = 0;
  assert.equal(buildScene(doc).curves.get(arrow.id).problem, undefined, 'the charge taken off again: no mark');
});

test('two radicals combining: both fishhooks drawn at every distance, none marked', () => {
  for (const apart of [0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.6, 2]) {
    const { doc } = termination(apart);
    const scene = buildScene(doc);
    assert.equal(scene.curves.size, 2, `${apart} bond lengths apart`);
    assert.ok([...scene.curves.values()].every((g) => !g.problem), `${apart}: none marked`);
  }
});

test('a fishhook from an unpaired electron that is gone (an H added) is marked', () => {
  const { doc, a } = termination(1.6);
  a.hCount = 4;
  const marked = [...buildScene(doc).curves.values()].filter((g) => g.problem);
  assert.equal(marked.length, 1);
  assert.deepEqual(marked[0].problem, { atom: a.id, el: 'C', why: 'unpaired' });
});
