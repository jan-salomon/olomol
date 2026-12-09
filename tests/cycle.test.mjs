// Reaction cycles from their arrows (arrange/cycle.js): the graph, a cycle round a circle with its arrows bent along
// it, a shortcut as a lane inside by what it bypasses, what comes in outside; the ferris wheel
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addArrow, addAtom, addBond, addPlus, emptyDoc } from '../src/model/doc.js';
import { buildScene } from '../src/render/scene.js';
import { itemsOf } from '../src/arrange/items.js';
import { cycleSize, cyclesOf, graphOf, layoutGraph, longestCycle, stepLayout } from '../src/arrange/cycle.js';

// n ethanes in a row, arrows from each to the next and from the last back to the first; `extra`: [from, to] more
function drawing(n, extra = []) {
  const doc = emptyDoc();
  const middles = [];
  for (let k = 0; k < n; k++) {
    const [a, b] = [addAtom(doc, k * 5, 0), addAtom(doc, k * 5 + 1.3, 0.75)];
    addBond(doc, a.id, b.id, 1);
    middles.push([k * 5 + 0.65, 0.375]);
  }
  const arrow = (i, j) => addArrow(doc, middles[i][0] + 0.9, middles[i][1] + 0.1, middles[j][0] - 0.9, middles[j][1] + 0.1);
  for (let k = 0; k < n - 1; k++) arrow(k, k + 1);
  addArrow(doc, middles[n - 1][0], middles[n - 1][1] + 2, middles[0][0], middles[0][1] + 2);
  for (const [i, j] of extra) arrow(i, j);
  return doc;
}
const items = (doc) => itemsOf(doc, buildScene(doc), new Set([...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.arrows.keys()]));

test('the graph from the arrows: each from the molecule nearest its tail to the one nearest its head; the longest cycle', () => {
  const doc = drawing(5);
  const graph = graphOf(doc, items(doc));
  assert.equal(graph.nodes.length, 5);
  assert.equal(graph.edges.length, 5);
  assert.equal(longestCycle(graph).length, 5);
});

test('a cycle round a circle, clockwise, its arrows bent along it, the molecules not turned', () => {
  const doc = drawing(6);
  const graph = graphOf(doc, items(doc));
  const { middle, radius } = layoutGraph(doc, buildScene(doc), graph);
  const centres = graph.nodes.map((node) => node.anchor());
  for (const c of centres) assert.ok(Math.abs(Math.hypot(c[0] - middle[0], c[1] - middle[1]) - radius) < 1e-6, 'each on the circle');
  // clockwise on the page (y down: the angle grows) in the arrows' order
  const angle = (c) => Math.atan2(c[1] - middle[1], c[0] - middle[0]);
  const turns = centres.map((c, k) => { let d = angle(centres[(k + 1) % 6]) - angle(c); while (d < 0) d += 2 * Math.PI; return d; });
  assert.ok(turns.every((d) => d < Math.PI), `each next one clockwise on: ${turns.map((d) => d.toFixed(2))}`);
  assert.ok([...doc.arrows.values()].every((a) => Math.abs(a.bend ?? 0) > 0.01), 'each arrow bent along the circle');
  const atoms = [...doc.atoms.values()];
  for (let k = 0; k < atoms.length; k += 2) assert.deepEqual([atoms[k + 1].x - atoms[k].x, atoms[k + 1].y - atoms[k].y].map((v) => +v.toFixed(6)), [1.3, 0.75]);
});

test('evenly round: four molecules a square, at 12, 3, 6 and 9 o\'clock; made larger (Size), still even, round the same middle, kept by a step round', () => {
  const doc = drawing(4);
  const graph = graphOf(doc, items(doc));
  const { middle, radius, cycle } = layoutGraph(doc, buildScene(doc), graph);
  const angles = () => graph.nodes.map((node) => { const [x, y] = node.anchor(); return Math.atan2(y - middle[1], x - middle[0]); });
  const gaps = (list) => list.map((a, k) => { let d = list[(k + 1) % list.length] - a; while (d <= 0) d += 2 * Math.PI; return d; });
  for (const d of gaps(angles())) assert.ok(Math.abs(d - Math.PI / 2) < 1e-6, `a quarter round each: ${gaps(angles()).map((v) => v.toFixed(3))}`);
  const found = () => ({ graph: graphOf(doc, items(doc)), cycle, middle, radius: Math.hypot(...graph.nodes[0].anchor().map((v, i) => v - middle[i])) });
  const { least, now } = cycleSize(buildScene(doc), found());
  assert.ok(least <= now + 1e-9, `the smallest (${least}) no larger than it is (${now})`);
  // twice as large, round the same middle, still a square
  layoutGraph(doc, buildScene(doc), found().graph, { centre: middle, main: cycle, radius: 2 * radius });
  for (const node of graph.nodes) assert.ok(Math.abs(Math.hypot(...node.anchor().map((v, i) => v - middle[i])) - 2 * radius) < 1e-6, 'on the larger circle');
  for (const d of gaps(angles())) assert.ok(Math.abs(d - Math.PI / 2) < 1e-6, 'still a quarter round each');
  // too small a size asked for: as small as fits, no smaller
  const tight = layoutGraph(doc, buildScene(doc), found().graph, { centre: middle, main: cycle, radius: 0.1 });
  assert.ok(tight.radius >= least - 1e-6, `not smaller than fits: ${tight.radius} < ${least}`);
  // a step round keeps the size it was given
  layoutGraph(doc, buildScene(doc), found().graph, { centre: middle, main: cycle, radius: 2 * radius });
  stepLayout(doc, buildScene(doc), found(), true);
  for (const node of graph.nodes) assert.ok(Math.abs(Math.hypot(...node.anchor().map((v, i) => v - middle[i])) - 2 * radius) < 1e-6, 'as large after a step');
});

test('a shortcut: a lane inside, by the part of the cycle it bypasses, its molecule nearer the middle', () => {
  // a cycle of six (0…5) and a shortcut 1 → 6 → 4 bypassing 2 and 3
  const doc = drawing(7);
  [...doc.arrows.values()].forEach((a, k) => { if (k >= 5) doc.arrows.delete(a.id); }); // (only 0→1…4→5 kept)
  const middles = [...Array(7)].map((_, k) => [k * 5 + 0.65, 0.375]);
  addArrow(doc, middles[5][0], 2, middles[0][0], 2); // 5 → 0
  doc.arrows.delete([...doc.arrows.values()].find((a) => a.x1 > 25 && a.x1 < 27 && a.y1 < 1)?.id); // (5 → 6 of the row: none)
  addArrow(doc, middles[1][0], -2, middles[6][0], -2);
  addArrow(doc, middles[6][0], -2.5, middles[4][0], -2.5);
  const graph = graphOf(doc, items(doc));
  const { middle, radius, cycle } = layoutGraph(doc, buildScene(doc), graph);
  assert.equal(cycle.length, 6);
  const centre = (k) => { const b = graph.nodes[k].box(); return [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2]; };
  const lane = graph.nodes.findIndex((_, k) => !cycle.includes(k));
  const [p, q, r] = [centre(lane), centre(2), centre(3)];
  assert.ok(Math.hypot(p[0] - middle[0], p[1] - middle[1]) < radius * 0.8, 'inside the circle');
  const towards = (x) => Math.hypot(p[0] - x[0], p[1] - x[1]);
  assert.ok(Math.min(towards(q), towards(r)) < Math.min(towards(centre(0)), towards(centre(5))), 'by the steps it bypasses, not across');
});

test('made larger (Size) on the graph it was laid out on: a shortcut inside follows, as do the arrows round the circle', () => {
  // (the slider lays out the same graph again at each step: the arrows it placed the step before placed again)
  const doc = drawing(4, [[0, 2]]);
  const chord = [...doc.arrows.values()].at(-1);
  const graph = graphOf(doc, items(doc));
  const first = layoutGraph(doc, buildScene(doc), graph);
  const ends = (a) => [[a.x1, a.y1], [a.x2, a.y2]];
  const gap = (point, k) => { const b = graph.nodes[k].box(); return Math.hypot(Math.max(b.minX - point[0], 0, point[0] - b.maxX), Math.max(b.minY - point[1], 0, point[1] - b.maxY)); };
  for (const radius of [1.5 * first.radius, 2 * first.radius]) {
    layoutGraph(doc, buildScene(doc), graph, { centre: first.middle, main: first.cycle, radius });
    const [p, q] = ends(chord);
    assert.ok(gap(p, 0) < 0.8 && gap(q, 2) < 0.8, `the shortcut from molecule to molecule at ${radius.toFixed(2)}: ${gap(p, 0).toFixed(2)}, ${gap(q, 2).toFixed(2)}`);
    for (const a of [...doc.arrows.values()].slice(0, 4)) {
      const [s, t] = ends(a);
      assert.ok(Math.min(...[0, 1, 2, 3].map((k) => gap(s, k))) < 0.8 && Math.min(...[0, 1, 2, 3].map((k) => gap(t, k))) < 0.8, 'each arrow round the circle from molecule to molecule');
    }
  }
});

test('arranged again, a cycle stays where it is: nothing drifts; stepped round and back, each molecule where it was', () => {
  const doc = drawing(6);
  const run = () => { const graph = graphOf(doc, items(doc)); return [graph, layoutGraph(doc, buildScene(doc), graph)]; };
  const places = () => [...doc.atoms.values()].map((a) => `${(Math.abs(a.x) < 5e-7 ? 0 : a.x).toFixed(5)},${(Math.abs(a.y) < 5e-7 ? 0 : a.y).toFixed(5)}`).join(' ');
  run();
  const once = places();
  run();
  run();
  assert.equal(places(), once);
  const step = (clockwise) => {
    const graph = graphOf(doc, items(doc));
    const anchors = graph.nodes.map((node) => node.anchor());
    const { cycle, middle, radius } = layoutGraph(doc, buildScene(doc), graph, { centre: null });
    void anchors;
    return stepLayout(doc, buildScene(doc), { graph: graphOf(doc, items(doc)), cycle, middle, radius }, clockwise);
  };
  // each step: every molecule one place round, upright, the arrows laid out again; six steps round six: back
  const tops = [];
  for (let k = 0; k < 6; k++) {
    step(true);
    tops.push([...doc.atoms.values()].reduce((best, a) => (a.y < best.y ? a : best)).id);
  }
  assert.equal(new Set(tops).size, 6, 'a different molecule at the top at each step');
  const atoms = [...doc.atoms.values()];
  for (let k = 0; k < atoms.length; k += 2) assert.deepEqual([atoms[k + 1].x - atoms[k].x, atoms[k + 1].y - atoms[k].y].map((v) => +v.toFixed(6)), [1.3, 0.75]);
});

test('a group (Ctrl+G) is one node of the cycle: grouped molecules move together, as grouped', () => {
  // a cycle of five, the third with a counter-ion grouped with it (a sixth ethane, near it, no arrow)
  const doc = drawing(5);
  const [c, d] = [addAtom(doc, 10.65, 3), addAtom(doc, 11.95, 3.75)];
  addBond(doc, c.id, d.id, 1);
  const third = [...doc.atoms.values()][4];
  doc.groups = new Map([[999, { id: 999, members: [third.id, c.id] }]]);
  const offset = () => [c.x - third.x, c.y - third.y].map((v) => +v.toFixed(6));
  const before = offset();
  const graph = graphOf(doc, items(doc));
  assert.equal(graph.nodes.length, 5, 'the grouped pair one node');
  layoutGraph(doc, buildScene(doc), graph);
  assert.deepEqual(offset(), before, 'moved together');
});

test('a bent arrow with a side arc made as long as its arc needs: round the middle of its ends, not out by its bulge', () => {
  const doc = emptyDoc();
  // a short arrow bent a little, an arc beside it that needs it longer, and a length as drawn shorter still
  const arrow = addArrow(doc, 0, 0, 1, 0, 'forward', { bend: -0.2, ownLength: 1, sides: [{ id: 99, side: 'above', way: 'in', reach: 1.2 }] });
  const scene = buildScene(doc, {});
  const fit = scene.arrowFits.find(([id]) => id === arrow.id);
  assert.ok(fit, 'made longer');
  const [, ends] = fit;
  assert.ok(Math.hypot((ends.x1 + ends.x2) / 2 - 0.5, (ends.y1 + ends.y2) / 2) < 1e-9, `its ends' middle where it was: ${JSON.stringify(ends)}`);
});

test('laid out as a cycle, an arrow with a side arc stays on the circle: not back to the length it was drawn at', () => {
  const doc = drawing(4);
  const first = [...doc.arrows.values()][0];
  first.sides = [{ id: 98, side: 'above', way: 'in', reach: 1.2 }];
  first.ownLength = 0.5;
  layoutGraph(doc, buildScene(doc), graphOf(doc, items(doc)));
  assert.equal(first.ownLength, undefined);
});

// ethanes at these places, arrows between them ([from, to], by index)
function scheme(places, links) {
  const doc = emptyDoc();
  for (const [x, y] of places) addBond(doc, addAtom(doc, x - 0.65, y).id, addAtom(doc, x + 0.65, y + 0.75).id, 1);
  const mid = places.map(([x, y]) => [x, y + 0.375]);
  for (const [i, j] of links) {
    const [p, q] = [mid[i], mid[j]];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
    addArrow(doc, p[0] + 1.3 * u[0], p[1] + 1.3 * u[1], q[0] - 1.3 * u[0], q[1] - 1.3 * u[1]);
  }
  return doc;
}
// the circle through a cycle's molecules: { c, r }
const circleOf = (graph, cycle) => {
  const [[ax, ay], [bx, by], [cx, cy]] = cycle.slice(0, 3).map((k) => graph.nodes[k].anchor());
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  const [a2, b2, c2] = [ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy];
  const c = [(a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d];
  return { c, r: Math.hypot(ax - c[0], ay - c[1]) };
};
// its arrows' ends on the circle through its molecules (each laid out round its own)
const onCircle = (graph, cycle) => {
  const { c, r } = circleOf(graph, cycle);
  const along = graph.edges.filter((e) => cycle.includes(e.from) && cycle.includes(e.to));
  return along.length === cycle.length && along.every(({ arrow: { object: a } }) => [[a.x1, a.y1], [a.x2, a.y2]].every(([x, y]) => Math.abs(Math.hypot(x - c[0], y - c[1]) - r) < 0.02));
};

test('two cycles, an arrow between them: each round its own circle, side by side, the one whose arrows run round the main one', () => {
  // left: two routes from 0 to 1 (0 → 1, 0 → 2 → 1), no cycle by its arrows; right: 3 → 4 → 5 → 3, one; 2 → 3 between
  const doc = scheme([[0, 0], [-3, 4], [3, 4], [9, 6], [14, 6], [11, 11]], [[0, 1], [0, 2], [2, 1], [2, 3], [3, 4], [4, 5], [5, 3]]);
  const graph = graphOf(doc, items(doc));
  const cycles = cyclesOf(graph);
  assert.equal(cycles.length, 2);
  assert.deepEqual([...cycles[0]].sort(), [3, 4, 5], 'the one running round first');
  layoutGraph(doc, buildScene(doc), graph);
  for (const cycle of cycles) assert.ok(onCircle(graph, cycle), 'each on a circle');
  for (const { arrow } of graph.edges.filter((e) => !(e.from === 2 && e.to === 3))) assert.ok(arrow.object.bend, 'its arrows bent along it');
  // side by side: the two middles level, the arrow between them level, the other on the side it was (left)
  const [main, other] = cycles.map((cycle) => circleOf(graph, cycle).c);
  assert.ok(Math.abs(main[1] - other[1]) < 1e-6 && other[0] < main[0], `level, left of it: ${main} ${other}`);
  const bridge = graph.edges.find((e) => e.from === 2 && e.to === 3).arrow.object;
  assert.ok(Math.abs(bridge.y1 - bridge.y2) < 1e-6, 'the arrow between them level');
});

test('two cycles sharing a molecule (a figure eight): both round circles, side by side, through it', () => {
  const doc = scheme([[0, 0], [-3, 3], [0, 6], [3, 9], [6, 6]], [[0, 1], [1, 2], [2, 0], [2, 3], [3, 4], [4, 2]]);
  const graph = graphOf(doc, items(doc));
  const cycles = cyclesOf(graph);
  assert.equal(cycles.length, 2);
  layoutGraph(doc, buildScene(doc), graph);
  for (const cycle of cycles) assert.ok(onCircle(graph, cycle), 'each on a circle');
  // side by side, level, touching at the molecule they share
  const [a, b] = cycles.map((cycle) => circleOf(graph, cycle));
  assert.ok(Math.abs(a.c[1] - b.c[1]) < 1e-6, `level: ${a.c} ${b.c} shared ${graph.nodes[2].anchor()}`);
  const shared = graph.nodes[2].anchor();
  assert.ok(Math.abs(shared[1] - a.c[1]) < 1e-6, 'the shared one between them');
});

test('a shortcut is no second cycle: it shares more than one molecule, a lane inside', () => {
  const graph = graphOf(...(() => { const doc = drawing(6, [[1, 4]]); return [doc, items(doc)]; })());
  assert.equal(cyclesOf(graph).length, 1);
});

test('a forked arrow (one reaction, two products) with an equilibrium between its products: no cycle, a tree', async () => {
  // F1,6BP → DHAP + G3P (aldolase, one arrow, two heads), DHAP ⇌ G3P (isomerase)
  const doc = scheme([[0, 0], [-3, 4], [3, 4]], [[1, 2]]);
  const [eq] = [...doc.arrows.values()];
  eq.kind = 'equilibrium';
  addArrow(doc, 0, 1.6, -2.2, 3.2, 'forward', { branches: [[2.2, 3.2]] });
  const graph = graphOf(doc, items(doc));
  assert.equal(graph.edges.length, 3, 'the fork an edge for each head');
  assert.deepEqual(graph.edges.filter((e) => e.branch !== undefined).map((e) => e.branch).sort(), [0, 1]);
  assert.equal(cyclesOf(graph).length, 0, 'no cycle: it turns at the fork');
  layoutGraph(doc, buildScene(doc), graph);
  const fork = [...doc.arrows.values()].find((a) => a.branches);
  assert.equal(fork.branches.length, 1, 'still forked');
});

// a pathway with a fork: 0 → 1 → (fork) 2 + 3, 2 ⇌ 3, 2 → 4 → 5 → 6 → 7, in one long row as drawn
function pathway() {
  const doc = scheme([[0, 0], [5, 0], [10, -2], [10, 3], [15, -2], [20, -2], [25, -2], [30, -2]], [[0, 1], [2, 3], [2, 4], [4, 5], [5, 6], [6, 7]]);
  addArrow(doc, 6.3, 0.2, 8.7, -1.6, 'forward', { branches: [[8.7, 2.6]] });
  return doc;
}

test('a branched scheme in snake rows: its main line broken into rows, the fork’s products in one column, the turn upright', () => {
  const doc = pathway();
  const graph = graphOf(doc, items(doc));
  layoutGraph(doc, buildScene(doc), graph, { rows: { rows: 2, z: false } });
  const at = graph.nodes.map((node) => node.anchor());
  // (nodes are in the order drawn: 0 … 7)
  const ys = [...new Set(at.map(([, y]) => Math.round(y * 100) / 100))];
  assert.ok(ys.length >= 3, `two rows and what hangs off: ${ys}`);
  assert.ok(Math.abs(at[2][0] - at[3][0]) < 1e-6, 'the fork’s two products under each other');
  assert.ok(Math.abs(at[0][1] - at[1][1]) < 1e-6, 'a row level');
  assert.ok(at[7][1] > at[0][1] + 2, 'the second row under the first');
  const turn = [...doc.arrows.values()].find((a) => Math.abs(a.x2 - a.x1) < 1e-6 && Math.abs(a.y2 - a.y1) > 0.5 && !a.branches);
  assert.ok(turn, 'an upright arrow (the turn, or the one between the fork’s products)');
});

test('a scheme in Z rows reads back as the same network: an arrow at a row’s end leads to the next row’s first molecule', () => {
  const doc = pathway();
  const before = graphOf(doc, items(doc)).edges.length;
  layoutGraph(doc, buildScene(doc), graphOf(doc, items(doc)), { rows: { rows: 3, z: true } });
  const after = graphOf(doc, items(doc));
  assert.equal(after.edges.length, before);
  assert.equal(cyclesOf(after).length, 0, 'still no cycle');
});

test('a row that starts with an arrow coming from nothing carries on from the last molecule of the row above', () => {
  // A → B on the first row; on the next one, under them, an arrow from nothing → C → D (y down)
  const doc = scheme([[0, 0], [6, 0], [2, 5], [8, 5]], [[0, 1], [2, 3]]);
  addArrow(doc, -4, 5.375, -2, 5.375);
  const graph = graphOf(doc, items(doc));
  const at = (x) => graph.nodes.findIndex((node) => Math.abs(node.anchor()[0] - x) < 0.5);
  const links = graph.edges.map((e) => [e.from, e.to].join('>')).sort();
  assert.deepEqual(links, [[at(0), at(6)], [at(6), at(2)], [at(2), at(8)]].map((l) => l.join('>')).sort(), 'A → B, B → C, C → D');
  // (written both ways, an arrow at the first row's end too: one step from B to C, not two)
  addArrow(doc, 8, 0.375, 10, 0.375);
  const both = graphOf(doc, items(doc));
  const step = both.edges.filter((e) => e.from === at(6) && e.to === at(2));
  assert.equal(step.length, 1);
  // (the arrow at the row's end the step, the one at the next row's start its twin: still part of the scheme)
  const [rowEnd, rowStart] = [[...doc.arrows.values()].at(-1), [...doc.arrows.values()].at(-2)];
  assert.equal(step[0].arrow.object, rowEnd);
  assert.deepEqual(step[0].twins.map((t) => t.object), [rowStart]);
  // laid out in Z rows: one at the end of the first row, the other at the start of the second, apart
  layoutGraph(doc, buildScene(doc), both, { rows: { rows: 2, z: true } });
  assert.ok(rowStart.y1 > rowEnd.y1 + 2, 'the twin on the next row');
  assert.ok(Math.abs(rowStart.y2 - rowStart.y1) < 1e-6 && rowStart.x2 > rowStart.x1, 'level, pointing on');
  const again = graphOf(doc, items(doc)).edges.filter((e) => e.twins);
  assert.equal(again.length, 1, 'read back as the same step and twin');
});

test('moved by hand: a molecule snaps level with another, its arrow following straight', async () => {
  const { handGraph, moveHandNode } = await import('../src/arrange/cycle.js');
  const doc = drawing(3);
  const scene = buildScene(doc);
  const ed = { doc, scene, selection: new Set() };
  const hand = handGraph(ed, new Set([...doc.atoms.keys(), ...doc.arrows.keys()]));
  const [first, , last] = hand.graph.nodes;
  const y0 = first.anchor()[1];
  // dragged a little off the row (3 px at 40 px a unit): back on it
  const guides = moveHandNode(hand.graph, 2, [last.anchor()[0] + 1, y0 + 0.075], 40);
  assert.ok(guides.length >= 1);
  assert.ok(Math.abs(last.anchor()[1] - y0) < 1e-9, 'level with the others');
  const arrow = hand.graph.edges.find((e) => e.from === 1 && e.to === 2).arrow.object;
  assert.ok(Math.abs(arrow.y2 - arrow.y1) < 1e-9, 'its arrow level');
});

test('a "+" in a scheme joins the molecules either side of it into one node, the plus with them (it broke the Align menu once)', () => {
  const doc = scheme([[0, 0], [4, 0], [10, 0]], [[1, 2]]);
  const plus = addPlus(doc, 2, 0.4);
  const graph = graphOf(doc, itemsOf(doc, buildScene(doc), new Set([...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.arrows.keys(), plus.id])));
  assert.equal(graph.nodes.length, 2, 'the first two, A + B, one side');
  assert.equal(graph.nodes.filter((node) => node.members.some((m) => m.kind === 'plus')).length, 1);
  assert.equal(graph.nodes.find((node) => node.members.some((m) => m.kind === 'plus')).molecules.length, 2);
  // (a "+" by one molecule only: with it, as before)
  const lone = scheme([[0, 0], [10, 0]], [[0, 1]]);
  const alone = addPlus(lone, 4.2, 0.4);
  const g = graphOf(lone, itemsOf(lone, buildScene(lone), new Set([...lone.atoms.keys(), ...lone.bonds.keys(), ...lone.arrows.keys(), alone.id])));
  assert.equal(g.nodes.length, 2);
  assert.equal(g.nodes.filter((node) => node.members.some((m) => m.kind === 'plus')).length, 1);
});

test('a forked arrow\'s second head near the mirror image of the first: snapped there (across the upright through its tail, or its stem set by hand)', async () => {
  const { symmetricHead } = await import('../src/render/fork.js');
  const arrow = { x1: 0, y1: 0, x2: -2, y2: 3, branches: [[2.1, 2.9]] };
  const near = symmetricHead(arrow, 1, [2.1, 2.9], 0.3);
  assert.deepEqual(near.point, [2, 3]);
  assert.equal(symmetricHead(arrow, 1, [3, 1], 0.3), null, 'not near: none');
  // (where it forks set by hand, tilted: mirrored across that stem)
  const tilted = symmetricHead({ ...arrow, fork: [1, 1] }, 1, [3, -2], 0.3);
  assert.ok(tilted && Math.abs(tilted.point[0] - 3) < 1e-9 && Math.abs(tilted.point[1] + 2) < 1e-9, JSON.stringify(tilted));
});
