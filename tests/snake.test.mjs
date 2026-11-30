// A reaction scheme in rows (Align → Reaction scheme in rows: arrange/align.js snakeLayout)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addArrow, addAtom, addBond, addText, emptyDoc } from '../src/model/doc.js';
import { buildScene } from '../src/render/scene.js';
import { itemsOf } from '../src/arrange/items.js';
import { snakeLayout } from '../src/arrange/align.js';

// seven ethanes, an arrow between each two, in one long row
function scheme() {
  const doc = emptyDoc();
  doc.ethanes = [];
  for (let k = 0; k < 7; k++) {
    const [a, b] = [addAtom(doc, k * 5, 0), addAtom(doc, k * 5 + 1.3, 0.75)];
    addBond(doc, a.id, b.id, 1);
    doc.ethanes.push([a.id, b.id]);
    if (k) addArrow(doc, k * 5 - 3, 0.4, k * 5 - 1, 0.4);
  }
  return doc;
}
const run = (doc, width) => {
  const ids = new Set([...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.arrows.keys()]);
  snakeLayout(doc, buildScene(doc), itemsOf(doc, buildScene(doc), ids), width);
};
const ways = (doc) => [...doc.arrows.values()].map((a) => (Math.abs(a.y2 - a.y1) > Math.abs(a.x2 - a.x1) ? 'down' : a.x2 > a.x1 ? 'right' : 'left'));

test('a scheme in rows: as many steps as fit in a row, the next row back the other way, the arrow between them turned down', () => {
  const doc = scheme();
  run(doc, 12);
  const way = ways(doc);
  assert.ok(way.includes('down') && way.includes('left'), way.join(' '));
  // (in reading order: right… down, left… down, right…)
  const first = way.indexOf('down');
  assert.ok(way.slice(0, first).every((w) => w === 'right') && way[first + 1] === 'left', way.join(' '));
  // nothing turned: each ethane as it was drawn
  const ethane = (k) => { const [a, b] = doc.ethanes[k].map((id) => doc.atoms.get(id)); return [b.x - a.x, b.y - a.y].map((v) => +v.toFixed(6)); };
  for (let k = 0; k < 7; k++) assert.deepEqual(ethane(k), [1.3, 0.75]);
});

test('a scheme in rows read back in its order: arranged again, wider, the same arrows between the same molecules', () => {
  const doc = scheme();
  const pairs = () => [...doc.arrows.values()].map((a) => {
    const near = (x, y) => [...doc.atoms.values()].reduce((best, at) => (Math.hypot(at.x - x, at.y - y) < Math.hypot(best.x - x, best.y - y) ? at : best)).id;
    return `${near(a.x1, a.y1)}>${near(a.x2, a.y2)}`;
  }).join(' ');
  run(doc, 12);
  const narrow = pairs();
  run(doc, 30);
  run(doc, 12);
  assert.equal(pairs(), narrow);
  run(doc, 1000);
  assert.ok(ways(doc).every((w) => w === 'right'), 'wide enough: one row');
});

test('a scheme in rows arranged again stays where it is: the first molecule in its place, nothing drifts', () => {
  const doc = scheme();
  const fix = (v) => (Math.abs(v) < 5e-7 ? 0 : v).toFixed(6); // (−0.000000 and 0.000000 the same place)
  const places = () => [...doc.atoms.values()].map((a) => `${fix(a.x)},${fix(a.y)}`).join(' ');
  const first = () => [doc.atoms.get(doc.ethanes[0][0]).x, doc.atoms.get(doc.ethanes[0][0]).y];
  const start = first();
  run(doc, 12);
  assert.deepEqual(first(), start, 'the first molecule where it was');
  const once = places();
  run(doc, 12);
  run(doc, 12);
  assert.equal(places(), once);
});

test('a scheme in as many rows as asked, broken where they come out most evenly wide', () => {
  for (const rows of [1, 2, 3]) {
    const doc = scheme();
    const ids = new Set([...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.arrows.keys()]);
    snakeLayout(doc, buildScene(doc), itemsOf(doc, buildScene(doc), ids), 1000, { rows });
    const way = ways(doc);
    assert.equal(way.filter((w) => w === 'down').length, rows - 1, `${rows} rows: ${way.join(' ')}`);
    // seven like steps: 4 + 3 in two rows, 3 + 2 + 2 (or 2 + 3 + 2…) in three; never one row of 5 and one of 2
    const runs = way.join(' ').split('down').map((part) => part.trim().split(' ').filter(Boolean).length + 1);
    assert.ok(Math.max(...runs) - Math.min(...runs) <= 1, `${rows} rows: steps per row ${runs.join(', ')}`);
  }
});

test('a scheme in rows is a rectangle: the shorter rows stretched to the longest (their arrows longer), from one left edge to one right edge', () => {
  const doc = scheme();
  const ids = new Set([...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.arrows.keys()]);
  snakeLayout(doc, buildScene(doc), itemsOf(doc, buildScene(doc), ids), 1000, { rows: 2 });
  const lying = [...doc.arrows.values()].filter((a) => Math.abs(a.x2 - a.x1) > Math.abs(a.y2 - a.y1));
  const rowsOf = new Map();
  for (const a of lying) rowsOf.set(a.y1.toFixed(3), [...(rowsOf.get(a.y1.toFixed(3)) ?? []), a]);
  const xs = (y) => [...doc.atoms.values()].filter((at) => Math.abs(at.y - Number(y)) < 1.2).map((at) => at.x);
  const edges = [...rowsOf.keys()].map((y) => [Math.min(...xs(y)), Math.max(...xs(y))].map((v) => v.toFixed(3)).join('…'));
  assert.equal(new Set(edges).size, 1, `each row from the same left to the same right edge: ${edges.join(', ')}`);
  const length = (a) => Math.hypot(a.x2 - a.x1, a.y2 - a.y1);
  const [top, bottom] = [...rowsOf.values()];
  assert.ok(length(bottom[0]) > length(top[0]) + 1, 'the shorter row\'s arrows longer');
});

test('Z rows: every row left to right, the arrow where a row breaks at its end, the next row from the left edge; arranged again the same', () => {
  const doc = scheme();
  const ids = new Set([...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.arrows.keys()]);
  const z = () => snakeLayout(doc, buildScene(doc), itemsOf(doc, buildScene(doc), ids), 1000, { rows: 3, z: true });
  z();
  assert.ok(ways(doc).every((w) => w === 'right'), ways(doc).join(' '));
  const firstOfRow = (y) => Math.min(...[...doc.atoms.values()].filter((at) => Math.abs(at.y - y) < 1.2).map((at) => at.x));
  const ys = [...new Set([...doc.atoms.values()].map((at) => at.y.toFixed(2)))].map(Number).sort((p, q) => p - q);
  const rowsY = ys.filter((y, k) => !k || y - ys[k - 1] > 1);
  assert.equal(rowsY.length, 3);
  assert.equal(new Set(rowsY.map((y) => firstOfRow(y).toFixed(3))).size, 1, 'each row from the same left edge');
  const fix = (v) => (Math.abs(v) < 5e-7 ? 0 : v).toFixed(6);
  const places = () => [...doc.atoms.values()].map((a) => `${fix(a.x)},${fix(a.y)}`).join(' ');
  const once = places();
  z();
  assert.equal(places(), once);
});

test('a scheme in rows with a reagent on every arrow: the arrow turned down long enough for its reagent, no error', () => {
  const doc = scheme();
  for (const arrow of doc.arrows.values()) addText(doc, (arrow.x1 + arrow.x2) / 2, arrow.y1 - 0.3, 'H2O', { arrow: arrow.id });
  const ids = new Set([...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.arrows.keys(), ...doc.texts.keys()]);
  snakeLayout(doc, buildScene(doc), itemsOf(doc, buildScene(doc), ids), 12);
  assert.ok(ways(doc).includes('down'), ways(doc).join(' '));
});
