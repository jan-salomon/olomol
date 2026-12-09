// Forked, merging and X reaction arrows (render/fork.js) in the layouts (arrange/cycle.js), a molecule's hull
// (arrange/hull.js), the file (io/olom.js) and Split into separate arrows (model/doc.js)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addArrow, addAtom, addBond, emptyDoc, splitArrow } from '../src/model/doc.js';
import { buildScene } from '../src/render/scene.js';
import { itemsOf } from '../src/arrange/items.js';
import { graphOf, handGraph, handStart, layoutGraph, moveHandNodes } from '../src/arrange/cycle.js';
import { convexHull, distanceToHull, rayExit } from '../src/arrange/hull.js';
import { forkGeometry, forkShapes, stemArrow } from '../src/render/fork.js';
import { readOlom, writeOlom } from '../src/io/olom.js';

const near = (p, q, eps = 1e-6) => Math.hypot(p[0] - q[0], p[1] - q[1]) < eps;
// small molecules (two atoms each) round `centres`; their middles
function molecules(doc, centres) {
  return centres.map(([x, y]) => {
    const [a, b] = [addAtom(doc, x - 0.65, y), addAtom(doc, x + 0.65, y)];
    addBond(doc, a.id, b.id, 1);
    return [x, y];
  });
}
const everything = (doc) => new Set([...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.arrows.keys()]);
const items = (doc) => itemsOf(doc, buildScene(doc), everything(doc));

test('a hull: its corners only, how far a ray from inside goes, how far a point is from it', () => {
  const hull = convexHull([[0, 0], [2, 0], [2, 2], [0, 2], [1, 1], [1, 0]]);
  assert.equal(hull.length, 4, 'the square\'s corners, not the point inside nor the one on an edge');
  assert.ok(Math.abs(rayExit(hull, [1, 1], [1, 0]) - 1) < 1e-9);
  assert.ok(Math.abs(rayExit(hull, [1, 1], [Math.SQRT1_2, Math.SQRT1_2]) - Math.SQRT2) < 1e-9, 'to the corner');
  assert.equal(distanceToHull(hull, [1, 1]), 0, 'inside');
  // (a molecule drawn as a straight line, its hull two points: the ray along it leaves at its end, across it at once)
  const line = convexHull([[-0.75, 0], [0.75, 0], [0, 0]]);
  assert.equal(line.length, 2);
  assert.ok(Math.abs(rayExit(line, [0, 0], [1, 0]) - 0.75) < 1e-9, 'along the line: its end');
  assert.ok(Math.abs(rayExit(line, [0, 0], [-1, 0]) - 0.75) < 1e-9, 'the other way: its other end');
  assert.equal(rayExit(line, [0, 0], [0, 1]), 0, 'across it: at once');
  assert.ok(Math.abs(distanceToHull(hull, [3, 1]) - 1) < 1e-9);
});

test('a merging arrow: its tails curve in without heads to where they join, its stem on to its one head', () => {
  const arrow = { x1: 0, y1: -2, x2: 6, y2: 0, tails: [[0, 2]], kind: 'forward' };
  const g = forkGeometry(arrow);
  assert.equal(g.branches.length, 0);
  assert.equal(g.tails.length, 2);
  assert.ok(near(g.fork, [6, 0]), 'the stem ends at its head');
  assert.ok(Math.abs(g.join[1]) < 1e-6 && g.join[0] > 0 && g.join[0] < 6, `joined on the line between, symmetric: ${g.join}`);
  const shapes = forkShapes(arrow);
  assert.equal(shapes.polygons.length, 1, 'one head');
  assert.equal(shapes.polylines.length, 3, 'the stem and two tails');
  // an X (A + B → C + D): joined, then forked, both on the line from the reactants' middle to the products'
  const x = forkGeometry({ x1: 0, y1: -2, x2: 8, y2: -2, tails: [[0, 2]], branches: [[8, 2]], kind: 'forward' });
  assert.ok(Math.abs(x.join[1]) < 1e-6 && Math.abs(x.fork[1]) < 1e-6 && x.join[0] < x.fork[0], `${x.join} → ${x.fork}`);
});

test('a bent forked arrow (in a cycle): its stem and its own branch along one arc, its other branch leaving it at the fork', () => {
  const arrow = { x1: 0, y1: 0, x2: 10, y2: 0, bend: 0.2, branches: [[5, -5]], kind: 'forward' };
  const g = forkGeometry(arrow);
  // (the circle through the tail, the head and the arc's top, 2 below the middle)
  const top = [5, 2];
  const r = (25 + 4) / 4;
  const centre = [5, top[1] - r];
  const onArc = (p) => Math.abs(Math.hypot(p[0] - centre[0], p[1] - centre[1]) - r) < 1e-6;
  assert.ok(onArc(g.fork) && g.fork[1] > 0, `the fork on the arc: ${g.fork}`);
  assert.ok(onArc(g.branches[0].end), 'its own branch along it');
  const stem = stemArrow(arrow);
  assert.ok(stem.bend > 0 && stem.bend < 0.2, `the stem bent the same way, less: ${stem.bend}`);
});

test('a merging arrow in the graph: an edge from each reactant to the product', () => {
  const doc = emptyDoc();
  const [A, B, C] = molecules(doc, [[0, -2], [0, 2], [8, 0]]);
  addArrow(doc, A[0] + 1.3, A[1] + 0.3, C[0] - 1.3, C[1], 'forward', { tails: [[B[0] + 1.3, B[1] - 0.3]] });
  const graph = graphOf(doc, items(doc));
  assert.equal(graph.edges.length, 2);
  assert.deepEqual(graph.edges.map((e) => [e.tail, e.branch]), [[0, 0], [1, 0]]);
  assert.equal(new Set(graph.edges.map((e) => e.to)).size, 1, 'both into C');
});

test('a cycle with a forked and a merging arrow: their stems bent along the circle, the side product and the extra reactant outside it', () => {
  const doc = emptyDoc();
  const [A, B, C, X, Y] = molecules(doc, [[0, -4], [4, 0], [-4, 0], [2, 4], [-4, -4]]);
  addArrow(doc, A[0] + 1.2, A[1] + 0.6, B[0] - 0.2, B[1] - 0.8);
  addArrow(doc, B[0] - 0.5, B[1] + 0.5, C[0] + 1.5, C[1] + 0.5, 'forward', { branches: [[X[0], X[1] - 0.7]] });
  addArrow(doc, C[0] + 0.4, C[1] - 0.8, A[0] - 1.2, A[1] + 0.6, 'forward', { tails: [[Y[0] + 0.6, Y[1] + 0.6]] });
  const graph = graphOf(doc, items(doc));
  assert.equal(graph.edges.length, 5, 'A→B, B→C, B→X, C→A, Y→A');
  const { middle, radius } = layoutGraph(doc, buildScene(doc), graph);
  const fork = [...doc.arrows.values()].find((a) => a.branches);
  const merge = [...doc.arrows.values()].find((a) => a.tails);
  for (const a of [fork, merge]) assert.ok(Math.abs(a.bend ?? 0) > 0.01, 'bent along the circle');
  const off = (p) => Math.hypot(p[0] - middle[0], p[1] - middle[1]) - radius;
  assert.ok(Math.abs(off(forkGeometry(fork).fork)) < 0.01, 'it forks on the circle (its bend in thousandths)');
  assert.ok(Math.abs(off(forkGeometry(merge).join)) < 0.01, 'they join on the circle');
  const outside = (k) => off(graph.nodes[k].anchor()) > 1;
  const [xNode, yNode] = [graph.edges.find((e) => e.arrow.object === fork && e.branch === 1).to, graph.edges.find((e) => e.arrow.object === merge && e.tail === 1).from];
  assert.ok(outside(xNode), 'the side product outside');
  assert.ok(outside(yNode), 'the extra reactant outside');
  // its other head and tail at those molecules: the side product's head by it, the extra reactant's tail by it
  const hull = (k) => graph.nodes[k].hull();
  assert.ok(distanceToHull(hull(xNode), fork.branches[0]) < 1, 'the branch ends at its product');
  assert.ok(distanceToHull(hull(yNode), merge.tails[0]) < 1, 'the tail starts at its reactant');
});

test('by hand: a merging arrow\'s reactant dragged, its tails aimed again from the molecules\' middles', () => {
  const doc = emptyDoc();
  const [A, B, C] = molecules(doc, [[0, -2], [0, 2], [8, 0]]);
  addArrow(doc, A[0] + 1.3, A[1] + 0.3, C[0] - 1.3, C[1], 'forward', { tails: [[B[0] + 1.3, B[1] - 0.3]] });
  const scene = buildScene(doc);
  const hand = handGraph({ doc, scene, selection: new Set() }, everything(doc));
  const k = hand.graph.edges.find((e) => e.tail === 1).from;
  const start = handStart(hand.graph, [k]);
  moveHandNodes(hand.graph, [k], k, [0, 6], 40, start, { free: true });
  const arrow = [...doc.arrows.values()][0];
  const g = forkGeometry(arrow);
  // (its moved tail on the line from its molecule's middle towards where they join)
  const anchor = hand.graph.nodes[k].anchor();
  const [u, v] = [[arrow.tails[0][0] - anchor[0], arrow.tails[0][1] - anchor[1]], [g.join[0] - anchor[0], g.join[1] - anchor[1]]];
  const cos = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v));
  assert.ok(cos > 0.99, `aimed at the join: ${cos}`);
  assert.ok(arrow.tails[0][1] > 4, `with its molecule: ${arrow.tails[0]}`);
});

test('in the file: a merging arrow\'s tails and join (1.4); a bend with branches kept from 1.4 on, not from an older file', () => {
  const doc = emptyDoc();
  addArrow(doc, 0, 0, 4, 0, 'forward', { tails: [[0, 2]], join: [2, 1], branches: [[4, 2]], bend: 0.1 });
  const text = writeOlom(doc);
  const file = JSON.parse(text);
  assert.equal(file.version, '1.4');
  const back = [...readOlom(text).doc.arrows.values()][0];
  assert.deepEqual(back.tails, [[0, 2]]);
  assert.deepEqual(back.join, [2, 1]);
  assert.equal(back.branches.length, 1);
  assert.equal(back.bend, 0.1);
  const older = [...readOlom({ ...file, version: '1.2', reactionArrows: file.reactionArrows.map(({ tails, join, ...a }) => a) }).doc.arrows.values()][0];
  assert.equal(older.bend, undefined, 'a 1.2 file\'s forked arrow straight');
});

test('Split into separate arrows: an X one from each reactant to each product', () => {
  const doc = emptyDoc();
  const x = addArrow(doc, 0, 0, 4, 0, 'equilibrium', { tails: [[0, 2]], branches: [[4, 2]], bend: 0.1 });
  const made = splitArrow(doc, x.id);
  assert.equal(made.length, 3);
  assert.equal(doc.arrows.size, 4);
  for (const a of doc.arrows.values()) {
    assert.equal(a.kind, 'equilibrium');
    assert.ok(!a.tails && !a.branches && !a.bend);
  }
  const pairs = [...doc.arrows.values()].map((a) => `${a.x1},${a.y1}>${a.x2},${a.y2}`).sort();
  assert.deepEqual(pairs, ['0,0>4,0', '0,0>4,2', '0,2>4,0', '0,2>4,2']);
});

test('by hand, a cycle\'s forked arrow stays bent along it: its side product dragged, its path as it was; its tail\'s molecule dragged, still bent', () => {
  const doc = emptyDoc();
  const [A, B, C, X] = molecules(doc, [[0, -4], [4, 0], [-4, 0], [2, 4]]);
  addArrow(doc, A[0] + 1.2, A[1] + 0.6, B[0] - 0.2, B[1] - 0.8);
  addArrow(doc, B[0] - 0.5, B[1] + 0.5, C[0] + 1.5, C[1] + 0.5, 'forward', { branches: [[X[0], X[1] - 0.7]] });
  addArrow(doc, C[0] + 0.4, C[1] - 0.8, A[0] - 1.2, A[1] + 0.6);
  layoutGraph(doc, buildScene(doc), graphOf(doc, items(doc)));
  const fork = [...doc.arrows.values()].find((a) => a.branches);
  const laid = { ...fork };
  const hand = handGraph({ doc, scene: buildScene(doc), selection: new Set() }, everything(doc));
  const side = hand.graph.edges.find((e) => e.arrow.object === fork && e.branch === 1).to;
  const at = hand.graph.nodes[side].anchor();
  moveHandNodes(hand.graph, [side], side, [at[0] + 1.5, at[1] + 1], 40, handStart(hand.graph, [side]), { free: true });
  assert.deepEqual([fork.x1, fork.y1, fork.x2, fork.y2, fork.bend], [laid.x1, laid.y1, laid.x2, laid.y2, laid.bend], 'its path as it was');
  assert.ok(distanceToHull(hand.graph.nodes[side].hull(), fork.branches[0]) < 1, 'its branch to the side product where it now is');
  const tail = hand.graph.edges.find((e) => e.arrow.object === fork && e.branch === 0).from;
  const t0 = hand.graph.nodes[tail].anchor();
  moveHandNodes(hand.graph, [tail], tail, [t0[0] + 0.5, t0[1] - 0.7], 40, handStart(hand.graph, [tail]), { free: true });
  assert.ok(Math.abs(fork.bend ?? 0) > 0.01, `still bent: ${fork.bend}`);
});

test('a bent forked arrow: its fork set by hand stays where it was put, whichever way the arrow bends', () => {
  for (const bend of [0.2, -0.2]) {
    const arrow = { x1: 0, y1: 0, x2: 10, y2: 0, bend, branches: [[5, bend > 0 ? -5 : 5]] };
    const auto = forkGeometry(arrow).fork;
    assert.ok(near(forkGeometry({ ...arrow, fork: auto }).fork, auto, 1e-6), `bend ${bend}: the fork where it was`);
    const later = forkGeometry({ ...arrow, fork: [7.5, auto[1]] }).fork;
    assert.ok(later[0] > auto[0] + 1, `bend ${bend}: further along, further along`);
  }
});
