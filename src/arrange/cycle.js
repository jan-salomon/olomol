// Reaction cycles and networks laid out from their arrows (Align → Reaction network): the molecules are the nodes,
// the reaction arrows the edges (each from the molecule nearest its tail to the one nearest its head: drawn roughly
// between them is enough), and nothing else is asked. Each cycle goes round a circle, its arrows bent along it
// (a biochemical cycle, a catalytic one): the main one (cyclesOf) where it is, the others hung on where they join it;
// a shortcut (the glyoxylate bypass of the citric acid cycle) runs inside as a
// lane, smoothly curved, with its own molecules along it; molecules going into or out of the cycle stand outside it,
// in line with where they join; anything without a cycle is laid out by springs (each arrow pulling its two molecules
// to a good distance, all molecules pushing apart). Molecules are only moved, never turned: a cycle turned (the
// ferris wheel, turnCycle) moves each round, upright. One undo step each.
import { arcToOtherSide } from '../model/doc.js';
import { fragments } from '../model/graph.js';
import { arrowBend, arrowFrame } from '../render/scene.js';
import { forkGeometry, headsOf, isJunction, tailsOf } from '../render/fork.js';
import { t } from '../i18n/i18n.js';
import { arrowNeeds } from './needs.js';
import { groupChain } from '../editor/grouping.js';
import { attachLabels, attachRiders, centre, height, itemsOf, labelsOnOneLine, outlineOf, unionBox, width } from './items.js';
import { convexHull, distanceToHull, rayExit } from './hull.js';
import { sidesOf } from './plusSides.js';

const GAP = 0.65; // between a molecule (its labels and charges too) and the end of an arrow
const ARROW = 2; // an arrow's length at least (as one clicked in)
const EVEN_AT_MOST = 1.3; // a cycle's molecules evenly round its circle, unless that makes it this much larger than it need be
const LANE = 0.85; // a shortcut's lane: at most this much of the cycle's radius from its middle (as near the ring as it can)

// --- the graph ---

// { nodes: [{ item, members (what moves with it), box(), move }], edges: [{ arrow (item), from, to }] } of what is
// selected (items: selectedItems). A "+" goes with the molecule nearest it.
export function graphOf(doc, items, { bare = false } = {}) {
  // (where a molecule is: the middle of its atoms, which stays as it moves; the middle of its box would not, a label
  // written the other way round as its partners move, HO for OH, and it drifted a little at every turn)
  // (where a molecule is, as one sees it: the middle of its atoms with their symbols written, not its charges, lone
  // pairs or name, which move about; PPh3 written to one side of its P counts)
  const atomsMiddle = (list) => centre(unionBox(list.map((item) => item.core?.() ?? item.box())));
  attachRiders(items, doc);
  attachLabels(items);
  // (arranging by hand, `bare`: 3D models are nodes too, and molecules without arrows)
  const molecules = items.filter((item) => (item.kind === 'molecule' || (bare && item.kind === 'model')) && !item.rides);
  // (what is grouped (Ctrl+G) one node, moved as one: a complex with its counter-ion, a molecule with a note; not a
  // group with an arrow of it in it, nor one round all of it)
  const chainOf = (item) => (item.atomIds?.length ? groupChain(doc, item.atomIds[0]) : item.object ? groupChain(doc, item.object.id) : []);
  const arrowGroups = new Set(items.filter((item) => item.kind === 'arrow').flatMap(chainOf));
  const chains = molecules.map(chainOf);
  // (no free molecule: only arrows, texts, or a reagent on an arrow: an empty graph)
  const everywhere = new Set((chains[0] ?? []).filter((g) => chains.every((chain) => chain.includes(g))));
  const groupOf = (chain) => chain.filter((g) => !arrowGroups.has(g) && !everywhere.has(g)).at(-1) ?? null;
  const nodes = [];
  const byGroup = new Map();
  molecules.forEach((item, k) => {
    const group = groupOf(chains[k]);
    if (group !== null && byGroup.has(group)) {
      const node = byGroup.get(group);
      node.molecules.push(item);
      node.members.push(item, ...(item.labels ?? []));
      return;
    }
    const node = { item, molecules: [item], members: [item, ...(item.labels ?? [])], group };
    nodes.push(node);
    if (group !== null) byGroup.set(group, node);
  });
  // (a text or a "+" grouped with them goes with them too)
  for (const other of items.filter((item) => (item.kind === 'text' || item.kind === 'plus') && !item.rides && !item.isLabel)) {
    const group = groupOf(chainOf(other));
    if (group !== null && byGroup.has(group)) byGroup.get(group).members.push(other);
  }
  // (a text standing on its own, where a molecule would be: a name written instead of a structure, glucose → …, one a
  // lookup didn't find; a node too, but in a layout only where a reaction arrow joins it: a caption stays out)
  for (const text of items.filter((item) => item.kind === 'text' && !item.rides && !item.isLabel && !nodes.some((node) => node.members.includes(item)))) {
    nodes.push({ item: text, molecules: [text], members: [text], group: null, text: true });
  }
  // (molecules a plus joins, A + B, one side of a reaction: one node, the plus with them; plusSides.js)
  for (const side of sidesOf(items)) {
    const joined = nodes.filter((node) => node.molecules.some((m) => side.items.includes(m)));
    if (joined.length < 2) continue;
    const [first, ...rest] = joined;
    for (const node of rest) {
      first.molecules.push(...node.molecules);
      first.members.push(...node.members);
      nodes.splice(nodes.indexOf(node), 1);
    }
    first.members.push(...side.pluses.filter((plus) => !first.members.includes(plus)));
    first.text = first.text && rest.every((node) => node.text);
  }
  if (nodes.length < (bare ? 1 : 2)) return null;
  const boxOf = (node) => unionBox(node.members.map((m) => m.box()));
  const distance = ([x, y], box) => Math.hypot(Math.max(box.minX - x, 0, x - box.maxX), Math.max(box.minY - y, 0, y - box.maxY));
  const nearest = (point) => nodes.reduce((best, node) => {
    const d = distance(point, boxOf(node));
    return !best || d < best.d ? { node, d } : best;
  }, null).node;
  for (const plus of items.filter((item) => item.kind === 'plus' && !nodes.some((node) => node.members.includes(item)))) nearest(centre(plus.box())).members.push(plus);
  for (const node of nodes) {
    node.box = () => boxOf(node);
    node.anchor = () => atomsMiddle(node.molecules);
    node.move = (dx, dy) => node.members.forEach((m) => m.move(dx, dy));
    // its convex hull (hull.js), with its middle in it: worked out once, from its middle then (a node is only moved
    // as a whole), and `reach`: how far from its middle the hull goes on in a way (a unit vector)
    let own = null;
    const relative = () => {
      if (own) return own;
      const [ax, ay] = node.anchor();
      own = convexHull([...node.members.flatMap(outlineOf), [ax, ay]]).map(([x, y]) => [x - ax, y - ay]);
      return own;
    };
    node.hull = () => {
      const [ax, ay] = node.anchor();
      return relative().map(([x, y]) => [x + ax, y + ay]);
    };
    node.reach = (way) => rayExit(relative(), [0, 0], way);
  }
  // an arrow's end: the molecule it points into (its head) or out of (its tail), of those near it: near, and in the
  // way its end points (along its arc, a bent one), so that two molecules close to its end aren't mistaken
  // (how near: to its hull, as the layouts end arrows there)
  const joined = (point, way) => nodes.reduce((best, node) => {
    const [cx, cy] = centre(boxOf(node));
    const [dx, dy] = [cx - point[0], cy - point[1]];
    const off = 1 - (dx * way[0] + dy * way[1]) / (Math.hypot(dx, dy) || 1);
    const score = distanceToHull(node.hull(), point) + 1.5 * off;
    return !best || score < best.score ? { node, score } : best;
  }, null).node;
  const nextRowStart = ([x, y], from) => {
    const under = nodes.filter((node) => node !== from && centre(boxOf(node))[1] > y + 1.5);
    if (!under.length) return null;
    const left = Math.min(...under.map((node) => boxOf(node).minX));
    const edge = under.filter((node) => boxOf(node).minX < left + 1.5);
    return edge.reduce((best, node) => (boxOf(node).minY < boxOf(best).minY ? node : best), edge[0]);
  };
  // (the mirror: an arrow coming from nothing at the start of a row, as a scheme carried on to the next line is often
  // written, comes from the last molecule of the row over it: of those above it, at the right edge, the lowest)
  const rowAboveEnd = ([x, y], to) => {
    const over = nodes.filter((node) => node !== to && centre(boxOf(node))[1] < y - 1.5);
    if (!over.length) return null;
    const right = Math.max(...over.map((node) => boxOf(node).maxX));
    const edge = over.filter((node) => boxOf(node).maxX > right - 1.5);
    return edge.reduce((best, node) => (boxOf(node).maxY > boxOf(best).maxY ? node : best), edge[0]);
  };
  const edges = [];
  for (const arrow of items.filter((item) => item.kind === 'arrow')) {
    const a = arrow.object;
    // (a forked or merging one: an edge from each of its tails to each of its heads, `tail` and `branch` which (0 its
    // own); out of each tail along its curve (one: against its stem), into each head along its branch (one: its stem))
    if (isJunction(a)) {
      const g = forkGeometry(a);
      const out = g.tailWay ?? [-g.d[0], -g.d[1]];
      const into = g.headWay ?? g.d;
      const froms = tailsOf(a).map((tail, i) => joined(tail, g.tails[i]?.arrive ?? out));
      const tos = headsOf(a).map((head, k) => joined(head, g.branches[k]?.arrive ?? into));
      froms.forEach((from, i) => tos.forEach((to, k) => {
        if (from !== to) edges.push({ arrow, from: nodes.indexOf(from), to: nodes.indexOf(to), branch: k, tail: i });
      }));
      continue;
    }
    const bent = arrowBend(a);
    const length = Math.hypot(a.x2 - a.x1, a.y2 - a.y1) || 1;
    const unit = (p, q) => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    };
    const ahead = bent ? unit(bent.map(length - 0.05, 0), [a.x2, a.y2]) : unit([a.x1, a.y1], [a.x2, a.y2]);
    const behind = bent ? unit(bent.map(0.05, 0), [a.x1, a.y1]) : unit([a.x2, a.y2], [a.x1, a.y1]);
    let [from, to] = [joined([a.x1, a.y1], behind), joined([a.x2, a.y2], ahead)];
    // (an arrow pointing right at nothing, at the end of a row: Z rows, as read, the first molecule of the next row:
    // of those under it, at the left edge, the nearest; not one hanging under the middle of its own row. At nothing:
    // far from every molecule, or the nearest the one it comes out of)
    // (`guessed`: which end was, 'to' (an arrow at a row's end), 'from' (at a row's start) or 'both')
    let guessed = null;
    if ((to === from || distanceToHull(to.hull(), [a.x2, a.y2]) > 2.5) && ahead[0] > 0.95) {
      const start = nextRowStart([a.x2, a.y2], from);
      if (start) [to, guessed] = [start, 'to'];
    }
    if ((from === to || distanceToHull(from.hull(), [a.x1, a.y1]) > 2.5) && ahead[0] > 0.95) {
      const end = rowAboveEnd([a.x1, a.y1], to);
      if (end) [from, guessed] = [end, guessed ? 'both' : 'from'];
    }
    if (from === to) continue;
    const [i, j] = [nodes.indexOf(from), nodes.indexOf(to)];
    // (a row's break written both ways, an arrow at its end and one at the next row's start: one step, the arrow at
    // the row's end, the other its twin: part of the scheme (selected, moved, laid out at the next row's start with it))
    const same = guessed && edges.find((e) => e.guessed && e.from === i && e.to === j);
    if (same) {
      let twin = arrow;
      if (guessed === 'to' && same.guessed !== 'to') [same.arrow, same.guessed, twin] = [arrow, guessed, same.arrow];
      (same.twins ??= []).push(twin);
      continue;
    }
    edges.push({ arrow, from: i, to: j, ...(guessed && { guessed }) });
  }
  // (texts no arrow joins: not in a layout)
  if (!bare) {
    const keep = nodes.map((node, k) => !node.text || edges.some((e) => e.from === k || e.to === k));
    const index = [];
    let next = 0;
    keep.forEach((kept, k) => { index[k] = kept ? next++ : -1; });
    nodes.splice(0, nodes.length, ...nodes.filter((_, k) => keep[k]));
    for (const e of edges) [e.from, e.to] = [index[e.from], index[e.to]];
  }
  return edges.length || bare ? { nodes, edges, arrows: items.filter((item) => item.kind === 'arrow') } : null;
}

// The cycles to lay out round circles (node indices in order), the main one first: of all cycles (the arrows' directions
// not minding: a scheme drawn as a loop is one), those whose arrows all run one way round first (an equilibrium goes
// either way: a catalytic cycle, not two routes from one molecule to another), then the longest; then each other one
// that shares at most one molecule with those taken (two cycles meeting at an intermediate; one sharing more with
// them is a shortcut, a lane inside: layoutGraph). Searched whole (a drawing's few molecules), a little at most.
export function cyclesOf(graph) {
  const n = graph.nodes.length;
  const near = Array.from({ length: n }, () => new Set());
  for (const { from, to } of graph.edges) {
    near[from].add(to);
    near[to].add(from);
  }
  const found = [];
  let tries = 0;
  const walk = (path, seen) => {
    if (++tries > 200000 || found.length > 5000) return;
    const last = path.at(-1);
    for (const next of near[last]) {
      // (each cycle once: from its smallest node, the way its second node is smaller than its last)
      if (next === path[0] && path.length >= 3 && path[1] < last) found.push([...path]);
      if (seen.has(next) || next < path[0]) continue;
      seen.add(next);
      path.push(next);
      walk(path, seen);
      path.pop();
      seen.delete(next);
    }
  };
  for (let s = 0; s < n; s++) walk([s], new Set([s]));
  // (not one that turns at a fork: in by one branch of a forked arrow and out by another of the same, as the
  // aldolase's two products with the isomerase between them; the reaction goes on to both, it is no loop)
  const between = (a, b) => graph.edges.filter((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
  const turnsAtFork = (cycle) => cycle.some((k, i) => {
    const [before, after] = [between(k, cycle[(i + cycle.length - 1) % cycle.length]), between(k, cycle[(i + 1) % cycle.length])];
    const fork = before[0]?.branch !== undefined ? before[0].arrow : null;
    return fork && [...before, ...after].every((e) => e.arrow === fork && e.branch !== undefined);
  });
  found.splice(0, found.length, ...found.filter((cycle) => !turnsAtFork(cycle)));
  const goes = (a, b) => graph.edges.some((e) => (e.from === a && e.to === b) || (e.to === a && e.from === b && e.arrow.object?.kind === 'equilibrium'));
  const oneWay = (cycle) => [cycle, [...cycle].reverse()].some((c) => c.every((k, i) => goes(k, c[(i + 1) % c.length])));
  const ranked = found.map((cycle) => ({ cycle, oneWay: oneWay(cycle) })).sort((p, q) => q.oneWay - p.oneWay || q.cycle.length - p.cycle.length);
  const taken = new Set();
  const chosen = [];
  for (const { cycle } of ranked) {
    if (cycle.filter((k) => taken.has(k)).length > 1) continue;
    chosen.push(cycle);
    cycle.forEach((k) => taken.add(k));
  }
  return chosen;
}
// The main cycle (cyclesOf), or null
export const longestCycle = (graph) => cyclesOf(graph)[0] ?? null;

// --- placing ---

const size = (box) => (width(box) + height(box)) / 2; // (a molecule's room along a curve, roughly)
// (a molecule put somewhere by the middle of its atoms: anchor)
const placeNode = (node, [x, y]) => {
  const [cx, cy] = node.anchor();
  node.move(x - cx, y - cy);
};
// a molecule's room along a circle at `angle`: its box across the circle's way there, either side of its atoms' middle
// (radians of the circle's radius), so that an arrow along the circle stops clear of it
function roomOnCircle(node, angle, radius) {
  const [ax, ay] = node.anchor();
  const t = [-Math.sin(angle), Math.cos(angle)];
  // (its hull, not its box: the corners of a large, uneven molecule's box stand far out)
  const along = node.hull().map(([x, y]) => (x - ax) * t[0] + (y - ay) * t[1]);
  return [Math.max(0, ...along.map((v) => v)), Math.max(0, ...along.map((v) => -v))].map((v) => (v + GAP) / radius);
}
// where a line from a node's middle towards `to` leaves its hull, and a gap further
// (from the middle of its atoms, as the layout places it, not of its box: a name under one molecule and not the other
// made the box's middle lower, and an arrow between two level molecules slanted)
function edgeOf(node, to) {
  const [cx, cy] = node.anchor();
  const [dx, dy] = [to[0] - cx, to[1] - cy];
  const length = Math.hypot(dx, dy) || 1;
  const [ux, uy] = [dx / length, dy / length];
  const reach = node.reach([ux, uy]);
  return [cx + ux * (reach + GAP), cy + uy * (reach + GAP)];
}
// where a circle (round `middle`, `radius`) leaves a node's hull, and a gap further, from the node at `angle` on it
// the way `way` (1: as the angle grows, -1: back): that angle, or null if it doesn't within half the circle
function arcExit(node, middle, radius, angle, way) {
  const hull = node.hull();
  const clear = (d) => distanceToHull(hull, [middle[0] + radius * Math.cos(angle + way * d), middle[1] + radius * Math.sin(angle + way * d)]) >= GAP;
  const step = Math.min(0.02, 0.1 / Math.max(radius, 1e-6));
  let hi = null;
  for (let d = step; d < Math.PI; d += step) {
    if (clear(d)) {
      hi = d;
      break;
    }
  }
  if (hi === null) return null;
  let lo = Math.max(0, hi - step);
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (clear(m)) hi = m;
    else lo = m;
  }
  return angle + way * hi;
}
// an arrow between two points (its riders moved with its middle), bent so that its middle passes `through` (or
// straight), pointing from `p` to `q`
function setArrow(arrow, p, q, through = null) {
  const a = arrow.object;
  // (a forked or merging one: its own tail and head, its stem on the arc through `through`; what is on it moved with
  // its stem; its other ends aimed later, aimJunction)
  const old = isJunction(a) ? arrowFrame(a).mid : [(a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2];
  Object.assign(a, { x1: p[0], y1: p[1], x2: q[0], y2: q[1] });
  delete a.lengthByHand;
  if (a.sides?.length) delete a.ownLength; // (as long as the layout makes it, as Align does: not back to as drawn)
  delete a.bend;
  if (through) {
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const n = [-(q[1] - p[1]) / length, (q[0] - p[0]) / length];
    const h = (through[0] - (p[0] + q[0]) / 2) * n[0] + (through[1] - (p[1] + q[1]) / 2) * n[1];
    const bend = Math.max(-0.5, Math.min(0.5, h / length));
    if (Math.abs(bend) > 0.01) a.bend = Math.round(bend * 1000) / 1000;
  }
  if (isJunction(a)) {
    delete a.fork; // (where it forks or joins, set by hand: olomol's again, its ends moved)
    delete a.join;
  }
  const now = isJunction(a) ? arrowFrame(a).mid : [(a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2];
  arrow.riders?.forEach((rider) => rider.move(now[0] - old[0], now[1] - old[1]));
}

// A forked or merging arrow made the edge `edge` of its own tail and head (edge.tail and edge.branch 0): that tail and
// head swapped with its own, the indices of its graph's edges with them
function ownEnds(graph, edge) {
  const a = edge.arrow.object;
  const [i, k] = [edge.tail ?? 0, edge.branch ?? 0];
  if (i > 0) [[a.x1, a.y1], a.tails[i - 1]] = [a.tails[i - 1], [a.x1, a.y1]];
  if (k > 0) [[a.x2, a.y2], a.branches[k - 1]] = [a.branches[k - 1], [a.x2, a.y2]];
  for (const e of graph.edges.filter((x) => x.arrow === edge.arrow)) {
    if (i > 0 && e.tail === i) e.tail = 0;
    else if (i > 0 && e.tail === 0) e.tail = i;
    if (k > 0 && e.branch === k) e.branch = 0;
    else if (k > 0 && e.branch === 0) e.branch = k;
  }
}

// A forked or merging arrow's ends aimed at its molecules (graph's edges of it) from their middles: each tail where
// the line from its molecule towards the products' middle (one tail: the fork; several: where they join) leaves it,
// each head where the line from the reactants' middle (one head: where they join; several: the fork) does. An end no
// molecule of the graph holds stays. `onCircle`: its own tail and head as they are (on a cycle's circle, bent along
// it), its other ends aimed at its fork and join on that arc. `keepHand`: where it forks and joins, set by hand, kept.
function aimJunction(graph, arrow, { onCircle = false, keepHand = false } = {}) {
  const a = arrow.object;
  const { nodes } = graph;
  const mine = graph.edges.filter((e) => e.arrow === arrow);
  if (!mine.length) return;
  const old = arrowFrame(a).mid;
  const tails = tailsOf(a);
  const heads = headsOf(a);
  const tailNode = tails.map((_, i) => mine.find((e) => (e.tail ?? 0) === i)?.from);
  const headNode = heads.map((_, k) => mine.find((e) => (e.branch ?? 0) === k)?.to);
  const write = () => {
    [a.x1, a.y1] = tails[0];
    [a.x2, a.y2] = heads[0];
    if (a.tails) a.tails = tails.slice(1).map((p) => [...p]);
    if (a.branches) a.branches = heads.slice(1).map((p) => [...p]);
  };
  // (where the line from a molecule's middle to `to` leaves it; the molecule so near `to` that that is past it, or
  // nearly: a short end, MIN_END from it, towards the molecule)
  const MIN_END = 0.5;
  const endAt = (node, to) => {
    const end = edgeOf(node, to);
    const [ax, ay] = node.anchor();
    const far = Math.hypot(to[0] - ax, to[1] - ay);
    if (Math.hypot(end[0] - ax, end[1] - ay) <= far - MIN_END || far < 1e-6) return end;
    return [to[0] + ((ax - to[0]) / far) * MIN_END, to[1] + ((ay - to[1]) / far) * MIN_END];
  };
  const aimAt = (tailTo, headTo, first) => {
    tails.forEach((_, i) => {
      if (tailNode[i] !== undefined && !(first && onCircle && i === 0)) tails[i] = endAt(nodes[tailNode[i]], tailTo);
    });
    heads.forEach((_, k) => {
      if (headNode[k] !== undefined && !(first && onCircle && k === 0)) heads[k] = endAt(nodes[headNode[k]], headTo);
    });
    write();
  };
  const middleOf = (list, node) => {
    const points = list.map((p, i) => (node[i] !== undefined ? nodes[node[i]].anchor() : p));
    return [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];
  };
  if (!keepHand) {
    delete a.fork;
    delete a.join;
  }
  if (!onCircle) {
    delete a.bend;
    // (first from the molecules' middles, then from where the Y they give forks and joins)
    aimAt(middleOf(heads, headNode), middleOf(tails, tailNode), false);
  }
  for (let pass = 0; pass < 2; pass++) {
    const g = forkGeometry(a);
    aimAt(tails.length > 1 ? g.join : g.fork, heads.length > 1 ? g.fork : g.join, true);
  }
  const now = arrowFrame(a).mid;
  arrow.riders?.forEach((rider) => rider.move(now[0] - old[0], now[1] - old[1]));
}
// The circle through three points: { c (its middle), r }; three in a line: a very large one through them
function circleOf3([ax, ay], [bx, by], [cx, cy]) {
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return { c: [(ax + cx) / 2 + (cy - ay) * 1e6, (ay + cy) / 2 - (cx - ax) * 1e6], r: Math.hypot(cx - ax, cy - ay) * 1e6 };
  const [a2, b2, c2] = [ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy];
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  return { c: [ux, uy], r: Math.hypot(ax - ux, ay - uy) };
}

// The bend (arrow.bend) of an arc from p to q through `point`
function bendThrough(p, q, point) {
  const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const n = [-(q[1] - p[1]) / length, (q[0] - p[0]) / length];
  return clampBend(((point[0] - (p[0] + q[0]) / 2) * n[0] + (point[1] - (p[1] + q[1]) / 2) * n[1]) / length);
}
const clampBend = (b) => Math.max(-0.5, Math.min(0.5, b));
// an arrow from p to q bent so (its riders moved with its middle)
function setArrowBent(arrow, p, q, bend) {
  setArrow(arrow, p, q);
  if (Math.abs(bend) > 0.01) arrow.object.bend = Math.round(bend * 1000) / 1000;
}

// its side arcs (NAD⁺ → NADH) turned to the side away from `middle` (outside a cycle: its inside kept clear)
function arcsOutward(doc, arrow, middle) {
  const a = arrow.object;
  // (not an equilibrium's: each of its arcs goes the way of the half-arrow on its side, and on the other it would
  // go the other way round)
  if (!a.sides?.length || a.kind === 'equilibrium') return;
  const frame = arrowFrame(a);
  const outward = [frame.mid[0] - middle[0], frame.mid[1] - middle[1]];
  const outside = outward[0] * frame.n[0] + outward[1] * frame.n[1] >= 0 ? 'above' : 'below';
  for (const entry of [...a.sides]) if (entry.side !== outside) arcToOtherSide(doc, a, entry);
}

// The reaction networks the selection is part of: all that their reaction arrows join, found in the whole drawing
// from a whole molecule or a reaction arrow selected (any one of them: what to select for a layout or the panel's
// cycle is then never a question), with what goes with each (what is on its arrows, its labels, a "+", a bracket
// round several). A Set of ids (atoms, bonds, arrows, signs, texts), or null (none: the selection only parts of
// molecules, or nothing joined by an arrow).
export function networkIds(ed, selection = ed.selection) {
  const { doc } = ed;
  if (!selection.size || !doc.arrows.size) return null;
  const all = new Set([...doc.atoms.keys(), ...doc.arrows.keys(), ...doc.pluses.keys(), ...doc.texts.keys()]);
  const graph = graphOf(doc, itemsOf(doc, ed.scene, all, [...doc.atoms.keys()]));
  if (!graph) return null;
  const { nodes, edges } = graph;
  const whole = (item) => item.atomIds?.length > 0 && item.atomIds.every((id) => selection.has(id));
  const touched = new Set();
  nodes.forEach((node, k) => {
    if (node.molecules.some(whole) || (node.text && selection.has(node.item.object.id))) touched.add(k);
  });
  for (const e of edges) {
    if (!selection.has(e.arrow.object.id)) continue;
    touched.add(e.from);
    touched.add(e.to);
  }
  if (!touched.size) return null;
  const near = nodes.map(() => []);
  for (const e of edges) {
    near[e.from].push(e.to);
    near[e.to].push(e.from);
  }
  const seen = new Set(touched);
  const queue = [...touched];
  while (queue.length) for (const j of near[queue.shift()]) if (!seen.has(j)) { seen.add(j); queue.push(j); }
  const ids = new Set();
  const take = (item) => {
    item.atomIds?.forEach((id) => ids.add(id));
    if (item.object?.id !== undefined) ids.add(item.object.id);
    [...(item.members ?? []), ...(item.riders ?? []), ...(item.labels ?? [])].forEach(take);
  };
  for (const k of seen) nodes[k].members.forEach(take);
  for (const e of edges) if (seen.has(e.from) && seen.has(e.to)) [e.arrow, ...(e.twins ?? [])].forEach(take);
  for (const bond of doc.bonds.values()) if (ids.has(bond.a) && ids.has(bond.b)) ids.add(bond.id);
  return ids;
}
// Whether the network of these ids (networkIds) has a cycle in it, laid out round or not
export function networkHasCycle(ed, ids) {
  const graph = ids && graphOf(ed.doc, itemsOf(ed.doc, ed.scene, ids));
  return Boolean(graph && cyclesOf(graph).length);
}
// The schemes the Align menu acts on: the selection's (networkIds); nothing selected, every scheme on the page
export function schemeIds(ed) {
  if (ed.selection.size) return networkIds(ed);
  return networkIds(ed, new Set([...ed.doc.atoms.keys(), ...ed.doc.arrows.keys()]));
}
// What Arrange by hand takes: nothing selected, everything on the page (its schemes with their arrows, molecules on
// their own as they are); else the selection's schemes and the molecules it has atoms of
export function arrangeIds(ed) {
  const { doc } = ed;
  if (!ed.selection.size) {
    const all = new Set([...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.arrows.keys(), ...doc.texts.keys(), ...doc.pluses.keys(), ...(doc.models?.keys() ?? [])]);
    return [...all].some((id) => doc.atoms.has(id) || doc.models?.has(id)) ? all : null;
  }
  const ids = new Set(networkIds(ed) ?? []);
  const atoms = new Set(ed.selectedAtoms());
  for (const members of fragments(doc)) {
    if (!members.some((id) => atoms.has(id))) continue;
    for (const id of members) ids.add(id);
  }
  for (const bond of doc.bonds.values()) if (ids.has(bond.a) && ids.has(bond.b)) ids.add(bond.id);
  for (const id of ed.selection) if (doc.models?.has(id)) ids.add(id); // (3D models selected)
  return [...ids].some((id) => doc.atoms.has(id) || doc.models?.has(id)) ? ids : null;
}
const SELECT_SCHEME = () => t('Select a molecule or a reaction arrow of the scheme.');

// Lays out the reaction network(s) of the selection (networkIds), selected whole then, as cycles round circles (or a
// tree). `clockwise`: the cycles' arrows running clockwise (else anticlockwise); the molecule at the top stays at the
// top, the middle where it was.
export function arrangeCycle(ed, { clockwise = true } = {}) {
  const ids = networkIds(ed);
  const graph = ids && graphOf(ed.doc, itemsOf(ed.doc, ed.scene, ids));
  if (!graph) {
    ed.say(SELECT_SCHEME());
    return;
  }
  ed.checkpoint();
  const result = layoutGraph(ed.doc, ed.scene, graph, { clockwise });
  ed.select([...ids]);
  ed.touched();
  againStraight(ed, ids, result);
}
// A cycle found (selectedCycle) laid out afresh, its arrows running clockwise or not, it the main one
export function rearrangeCycle(ed, found, clockwise) {
  ed.checkpoint();
  layoutGraph(ed.doc, ed.scene, found.graph, { clockwise, main: found.cycle, radius: found.radius });
  ed.touched();
}

// `top`: the molecule (node index) that goes at the top (default: the one highest now); `turn`: the circle turned that
// far further (radians, clockwise), `centre`: its middle there (default: under the top molecule, where that is now).
// (how long an arrow of the network must be: a forked arrow's stem holds what is on it and runs about half the way,
// its products twice as far)
const arrowLengthIn = (scene) => (edge) => Math.max(ARROW, arrowNeeds(edge.arrow, scene) / (isJunction(edge.arrow.object) ? 0.5 : 1));

// `radius`: the main cycle's circle that large (drawing units), if it fits (the panel's Size; default: as cycleAngles
// chooses)
export function layoutGraph(doc, scene, graph, { clockwise = true, top: given = null, turn = 0, centre: around = null, main = null, rows = null, radius: size = null } = {}) {
  const { nodes, edges } = graph;
  const arrowLength = arrowLengthIn(scene);
  const placed = new Set();
  const middles = new Map(); // a molecule on a circle -> that circle's middle
  graph.onCircle = new Map(); // a forked or merging arrow whose stem runs along a circle -> that circle's middle
  // (each arrow placed afresh: a graph laid out again, as Size does at each step of its slider, keeps none from before)
  for (const e of edges) delete e.done;
  // (`main`: a cycle (its molecules) laid out as the main one, the others hung on it: the one the panel turns)
  let cycles = cyclesOf(graph);
  const same = (c) => main && c.length === main.length && c.every((k) => main.includes(k));
  if (main && cycles.some(same)) cycles = [cycles.find(same), ...cycles.filter((c) => !same(c))];
  const [cycle = null, ...others] = cycles;
  let middle = null;
  let radius = 0;
  // (laid out afresh, a second cycle beside it, level: the main one turned so that where the other joins it, by a
  // molecule they share or an arrow between them, is at its side, the one the other is on now; the other hung on
  // there, outwards: so its middle level with the main one's; dual catalysis, the Wacker oxidation, the Krebs bicycle)
  let sideTurn = turn;
  let sideCentre = around;
  if (cycle && others.length && given === null && turn === 0 && around === null) {
    const inMain = new Set(cycle);
    const other = others.find((c) => c.some((k) => inMain.has(k)) || edges.some((e) => (inMain.has(e.from) && c.includes(e.to)) || (inMain.has(e.to) && c.includes(e.from))));
    if (other) {
      const shared = other.find((k) => inMain.has(k));
      const bridge = shared === undefined ? edges.find((e) => (inMain.has(e.from) && other.includes(e.to)) || (inMain.has(e.to) && other.includes(e.from))) : null;
      const join = shared ?? (inMain.has(bridge.from) ? bridge.from : bridge.to);
      const meanX = (list) => list.reduce((s, k) => s + nodes[k].anchor()[0], 0) / list.length;
      const target = meanX(other.filter((k) => !inMain.has(k))) >= meanX(cycle) ? 0 : Math.PI;
      const norm = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      // (each molecule's room along the circle changes a little as it is turned: until it is there)
      for (let pass = 0; pass < 30; pass++) {
        const { angles } = cycleAngles(graph, cycle, arrowLength, { clockwise, turn: sideTurn });
        const off = norm(target - angles[cycle.indexOf(join)]);
        sideTurn += off;
        if (Math.abs(off) < 1e-9) break;
      }
      // (round the circle it lies on, if it does: arranged again, it stays put; else under its top molecule as it was)
      const points = cycle.map((k) => nodes[k].anchor());
      const fitted = circleThrough(points);
      const r = fitted && points.reduce((s, p) => s + Math.hypot(p[0] - fitted[0], p[1] - fitted[1]), 0) / points.length;
      if (fitted && points.every((p) => Math.abs(Math.hypot(p[0] - fitted[0], p[1] - fitted[1]) - r) < 0.15 * r)) sideCentre = fitted;
      else {
        const { radius: r0 } = cycleAngles(graph, cycle, arrowLength, { clockwise });
        const top0 = nodes[cycle[0]].anchor();
        sideCentre = [top0[0], top0[1] + r0];
      }
    }
  }
  if (cycle) ({ middle, radius } = placeCycle(doc, graph, cycle, placed, middles, arrowLength, { clockwise, top: given, turn: sideTurn, centre: sideCentre, radius: size }));
  // the rest: molecules going in or out (outside a cycle, in line with where they join), the other cycles hung on where
  // they join (outwards, round the molecule they share or the one an arrow comes to), or a network without a cycle:
  // by springs
  const hang = (other, top, out) => placeCycle(doc, graph, other, placed, middles, arrowLength, { clockwise, top, pinOut: out });
  // (`rows`: a network without a cycle in rows, { rows, z, maxWidth }: rowsTree; what it gives back, Z rows' breaks)
  const breaks = springs(nodes, edges, placed, middles, arrowLength, others, hang, rows, pinsOf(graph, placed)) ?? [];
  // (the molecules standing level, not round a circle, a row's: their names on one line, as Align puts them)
  const level = new Map();
  nodes.forEach((node, k) => {
    if (middles.has(k)) return;
    const y = Math.round(node.anchor()[1] * 20) / 20;
    level.set(y, [...(level.get(y) ?? []), node]);
  });
  for (const row of level.values()) if (row.length > 1) labelsOnOneLine(row.flatMap((node) => node.molecules));
  const free = edges.filter((e) => !e.done);
  straighten(graph, free, breaks, arrowLength, graph.onCircle);
  for (const edge of free) {
    const near = middles.get(edge.from) ?? middles.get(edge.to);
    if (near) arcsOutward(doc, edge.arrow, near);
  }
  // (what was placed straight, and where Z rows break: placed again once the drawing has its names where they now go,
  // againStraight)
  return { cycle, middle, radius, straight: new Set(free.map((e) => e.arrow.object)), breaks: new Set(breaks.map((e) => e.arrow.object)), onCircle: graph.onCircle };
}

// The arrows `edges` of a graph straight from molecule to molecule (a forked one's tail towards its products' middle);
// Z rows' `breaks` at their row's end, pointing on
function straighten(graph, edges, breaks, arrowLength, onCircle = new Set()) {
  const { nodes } = graph;
  // (a forked or merging one once, all its ends: aimJunction; one on a circle, its other ends only)
  const junctions = new Set();
  for (const edge of edges) {
    if (isJunction(edge.arrow.object)) {
      junctions.add(edge.arrow);
      continue;
    }
    if (breaks.includes(edge)) continue;
    const [u, v] = [nodes[edge.from], nodes[edge.to]];
    setArrow(edge.arrow, edgeOf(u, v.anchor()), edgeOf(v, u.anchor()));
  }
  for (const edge of breaks) {
    if (isJunction(edge.arrow.object)) continue;
    const u = nodes[edge.from];
    const [ax, ay] = u.anchor();
    const p = edgeOf(u, [ax + 1e3, ay]);
    setArrow(edge.arrow, p, [p[0] + arrowLength(edge), p[1]]);
    // (its twin, the break written at the next row's start too: there, coming into its first molecule)
    const v = nodes[edge.to];
    const [bx, by] = v.anchor();
    for (const twin of edge.twins ?? []) {
      const q = edgeOf(v, [bx - 1e3, by]);
      setArrow(twin, [q[0] - arrowLength({ ...edge, arrow: twin }), q[1]], q);
    }
  }
  for (const arrow of junctions) aimJunction(graph, arrow, { onCircle: onCircle.has(arrow.object) });
}

// After a layout (its result: layoutGraph's) and the drawing made again: the arrows it placed straight placed again,
// against the molecules' boxes as they now are (their names moved onto one line: an arrow had started inside one)
function againStraight(ed, ids, result) {
  if (!result?.straight?.size) return;
  const graph = graphOf(ed.doc, itemsOf(ed.doc, ed.scene, ids));
  if (!graph) return;
  const arrowLength = arrowLengthIn(ed.scene);
  const mine = graph.edges.filter((e) => result.straight.has(e.arrow.object));
  straighten(graph, mine, mine.filter((e) => result.breaks.has(e.arrow.object)), arrowLength, result.onCircle);
  ed.touched();
}

// The reaction network of the selection (networkIds) in rows, { rows, z, maxWidth } (rowsTree): one without a cycle
// in it (a cycle goes round its circle: Reaction network). One undo step; it selected whole after.
export function arrangeNetworkRows(ed, rows) {
  const ids = networkIds(ed);
  const graph = ids && graphOf(ed.doc, itemsOf(ed.doc, ed.scene, ids));
  if (!graph) {
    ed.say(SELECT_SCHEME());
    return;
  }
  ed.checkpoint();
  const result = layoutGraph(ed.doc, ed.scene, graph, { rows });
  ed.select([...ids]);
  ed.touched();
  againStraight(ed, ids, result);
}
// Whether the network of these ids branches (a forked arrow, or a molecule with more than two arrows): laid out in rows
// by arrangeNetworkRows; one that doesn't, a plain chain, by Reaction scheme in rows (texts and signs in its rows too)
export function networkBranches(ed, ids) {
  const graph = ids && graphOf(ed.doc, itemsOf(ed.doc, ed.scene, ids));
  if (!graph) return false;
  const degree = graph.nodes.map(() => 0);
  for (const e of graph.edges) {
    degree[e.from] += 1;
    degree[e.to] += 1;
  }
  return graph.edges.some((e) => e.branch !== undefined) || degree.some((d) => d > 2);
}

// Where a cycle's molecules go round its circle: { angles (radians, y down, of each of `cycle`, which is put in order:
// its arrows' way, the top molecule first), radius, along (i → the edge from the i-th on), way (1: clockwise) }.
// `top`: the molecule at the top (default: the one highest now), `turn`: the circle turned that far (radians, clockwise),
// `radius`: the circle that large if that fits (else as small as fits). Also `least`: the smallest radius that fits.
function cycleAngles(graph, cycle, arrowLength, { clockwise = true, top: given = null, turn = 0, radius: wanted = null } = {}) {
  const { nodes, edges } = graph;
  // the cycle's way: as most of its arrows point, clockwise (or anticlockwise) on the page
  const along = (i) => edges.find((e) => (e.from === cycle[i] && e.to === cycle[(i + 1) % cycle.length]) || (e.to === cycle[i] && e.from === cycle[(i + 1) % cycle.length]));
  const forward = cycle.reduce((sum, _, i) => sum + (along(i).from === cycle[i] ? 1 : -1), 0);
  if (forward < 0) cycle.reverse();
  // starting at the molecule at the top
  const top = given !== null && cycle.includes(given) ? given : cycle.reduce((best, k) => (nodes[k].anchor()[1] < nodes[best].anchor()[1] - 1e-6 ? k : best), cycle[0]);
  while (cycle[0] !== top) cycle.push(cycle.shift());
  const way = clockwise ? 1 : -1; // (y down: an angle growing goes clockwise on the page)
  const arrows = cycle.map((_, i) => arrowLength(along(i)));
  // each molecule's room either side of it along the circle (as it lies there: a wide one at the top takes more),
  // the arrows between: the circle as long as all of it; worked out again with the angles found (twice is enough)
  const even = cycle.map((_, i) => -Math.PI / 2 + turn + (way * 2 * Math.PI * i) / cycle.length);
  // (the room from each molecule to the next round the circle: its own, the arrow's, the next one's, at these angles)
  const stepsAt = (angles) => {
    const rooms = cycle.map((k, i) => roomOnCircle(nodes[k], angles[i], 1)); // (in drawing units: radius 1)
    const after = (i) => (way > 0 ? rooms[i][0] : rooms[i][1]);
    const before = (i) => (way > 0 ? rooms[i][1] : rooms[i][0]);
    return cycle.map((_, i) => after(i) + arrows[i] + before((i + 1) % cycle.length));
  };
  let angles = even;
  let radius = 0;
  for (let pass = 0; pass < 3; pass++) {
    const steps = stepsAt(angles);
    const perimeter = steps.reduce((s, v) => s + v, 0);
    radius = Math.max(perimeter / (2 * Math.PI), 2);
    let run = 0;
    angles = cycle.map((_, i) => {
      const angle = -Math.PI / 2 + turn + way * 2 * Math.PI * (run / perimeter);
      run += steps[i];
      return angle;
    });
  }
  // the molecules evenly round (a cycle of four a square, at 12, 3, 6 and 9 o'clock, as cycles are drawn), the circle as
  // large as its tightest step needs; as tight as above only if that would make it much larger (one molecule far wider
  // than the others: the rest far apart round a large circle)
  const least = radius;
  const tightest = Math.max(...stepsAt(even));
  const evenRadius = Math.max((tightest * cycle.length) / (2 * Math.PI), 2);
  // (a size asked for: evenly round once the circle is large enough for that; till then as tight as above, the room to
  // spare shared out evenly between the steps)
  if (wanted !== null && wanted > least + 1e-9) {
    if (wanted >= evenRadius - 1e-9) return { angles: even, radius: wanted, along, way, least };
    const steps = stepsAt(angles);
    const spare = (2 * Math.PI * wanted - steps.reduce((s, v) => s + v, 0)) / cycle.length;
    let run = 0;
    const spread = cycle.map((_, i) => {
      const angle = -Math.PI / 2 + turn + (way * run) / wanted;
      run += steps[i] + spare;
      return angle;
    });
    return { angles: spread, radius: wanted, along, way, least };
  }
  if (wanted === null && evenRadius <= EVEN_AT_MOST * radius) return { angles: even, radius: evenRadius, along, way, least };
  return { angles, radius, along, way, least };
}

// One cycle round a circle (molecules, its arrows bent along it, shortcuts as lanes inside): { middle, radius }. The
// molecule `top` at the top (default: the one highest now), the circle turned `turn` further (radians, clockwise),
// round `centre` (default: under the top molecule, where that is now); or, `pinOut` (a unit vector), the molecule `top`
// where it is and the circle beyond it that way (a cycle hung on another). `placed`, `middles`: filled in.
function placeCycle(doc, graph, cycle, placed, middles, arrowLength, { clockwise = true, top: given = null, turn: turned = 0, centre: around = null, pinOut = null, radius: wantedRadius = null }) {
  const { nodes, edges } = graph;
  let middle = null;
  let radius = 0;
  // (pinned: its top molecule on the circle on the side away from pinOut)
  const turn = pinOut ? Math.atan2(-pinOut[1], -pinOut[0]) + Math.PI / 2 : turned;
  {
    const found = cycleAngles(graph, cycle, arrowLength, { clockwise, top: given, turn, radius: wantedRadius });
    const { angles, along, way } = found;
    radius = found.radius;
    // (the molecule at the top where it is, the circle under it: arranged again, nothing drifts)
    const top0 = nodes[cycle[0]].anchor();
    middle = pinOut ? [top0[0] + radius * pinOut[0], top0[1] + radius * pinOut[1]] : around ?? [top0[0], top0[1] + radius];
    const on = (angle, r = radius) => [middle[0] + r * Math.cos(angle), middle[1] + r * Math.sin(angle)];
    cycle.forEach((k, i) => {
      placeNode(nodes[k], on(angles[i]));
      placed.add(k);
      middles.set(k, middle);
    });
    // each arrow along the circle from one molecule to the next, bent with it, its side arcs outside
    cycle.forEach((k, i) => {
      const edge = along(i);
      const next = (i + 1) % cycle.length;
      // (from where it clears this molecule to where it clears the next, each as it lies on the circle)
      // (where the circle leaves each one's hull; as its room along the circle if it doesn't)
      const nextAngle = angles[next] + (next === 0 ? way * 2 * Math.PI : 0);
      const a0 = arcExit(nodes[k], middle, radius, angles[i], way) ?? angles[i] + way * roomOnCircle(nodes[k], angles[i], radius)[way > 0 ? 0 : 1];
      const a1 = arcExit(nodes[cycle[next]], middle, radius, nextAngle, -way) ?? nextAngle - way * roomOnCircle(nodes[cycle[next]], angles[next], radius)[way > 0 ? 1 : 0];
      const [p, q, mid] = [on(a0), on(a1), on((a0 + a1) / 2)];
      // (a forked or merging one: its stem along the circle, by the tail and head on it, made its own; its other ends
      // leaving the circle, aimed when their molecules are placed: aimJunction)
      if (isJunction(edge.arrow.object)) {
        edge.done = true;
        if (graph.onCircle.has(edge.arrow.object)) return;
        ownEnds(graph, edge);
        graph.onCircle.set(edge.arrow.object, middle);
      }
      if (edge.from === k) setArrow(edge.arrow, p, q, mid);
      else setArrow(edge.arrow, q, p, mid);
      edge.done = true;
      arcsOutward(doc, edge.arrow, middle);
    });
    // shortcuts: a run of other molecules (or none) from one molecule of the cycle to another, as a lane inside,
    // curved like the part of the cycle it bypasses
    const angleOf = new Map(cycle.map((k, i) => [k, angles[i]]));
    const near = Array.from({ length: nodes.length }, () => []);
    for (const e of edges) {
      near[e.from].push([e.to, e]);
      near[e.to].push([e.from, e]);
    }
    const lanes = [];
    for (const e of edges.filter((x) => !x.done && cycle.includes(x.from) && cycle.includes(x.to))) lanes.push([e.from, e.to]);
    // (runs through molecules not yet placed, each with two neighbours, from the cycle back to it)
    for (const start of cycle) {
      for (const [first] of near[start]) {
        if (placed.has(first) || lanes.some((lane) => lane.includes(first))) continue;
        const run = [start, first];
        let last = first;
        let previous = start;
        while (near[last].length === 2 && !placed.has(last)) {
          const [next] = near[last].map(([k]) => k).filter((k) => k !== previous);
          previous = last;
          last = next;
          run.push(last);
          if (placed.has(last)) break;
        }
        if (cycle.includes(last) && last !== start) lanes.push(run);
      }
    }
    // each lane on a circle of its own inside the ring, by the part of the cycle it bypasses (the steps the cycle runs
    // from where it leaves to where it joins again), curved like it: the shortest nearest the ring, longer ones further
    // in, so that two shortcuts from one molecule don't cross
    const laneWay = (found) => {
      // (read the way its arrows point: from where it leaves the cycle to where it joins it again)
      const first = edges.find((e) => (e.from === found[0] && e.to === found[1]) || (e.to === found[0] && e.from === found[1]));
      return first && first.from === found[1] && first.to === found[0] ? [...found].reverse() : found;
    };
    const infos = lanes.map((found) => {
      const lane = laneWay(found);
      const [a, b] = [lane[0], lane.at(-1)];
      const [ia, ib] = [cycle.indexOf(a), cycle.indexOf(b)];
      const span = angles[ib] - angles[ia] + (ib < ia ? way * 2 * Math.PI : 0);
      // (the molecules of the ring it passes, not those it leaves and joins: how far each reaches in from the ring,
      // its box as it lies there)
      const passed = [];
      for (let i = (ia + 1) % cycle.length; i !== ib; i = (i + 1) % cycle.length) passed.push(i);
      const inward = (i) => {
        const node = nodes[cycle[i]];
        const box = node.box();
        const [ax, ay] = node.anchor();
        const d = [-Math.cos(angles[i]), -Math.sin(angles[i])];
        return Math.max(0, ...[[box.minX, box.minY], [box.maxX, box.minY], [box.minX, box.maxY], [box.maxX, box.maxY]].map(([x, y]) => (x - ax) * d[0] + (y - ay) * d[1]));
      };
      const ring = Math.max(0, ...passed.map(inward));
      const own = Math.max(0, ...lane.slice(1, -1).map((k) => size(nodes[k].box()) / 2));
      return { lane, from: angleOf.get(a), span, ring, own };
    }).sort((p, q) => Math.abs(p.span) - Math.abs(q.span));
    const placedLanes = [];
    for (const { lane, from, span, ring, own } of infos) {
      // (as near the ring as it can be: clear of the molecules of the ring it passes, its own as well; inside a lane
      // laid out before it where the two run alongside each other, by their molecules and a gap)
      // (how deep: a quarter of the straight line between its two ends beyond that line, towards the part it
      // bypasses; a short shortcut so hugs the ring, one bypassing more than half of it cuts through near the middle)
      const half = Math.abs(span) / 2;
      const across = radius * Math.cos(half) + 0.25 * 2 * radius * Math.sin(half);
      let inner = Math.min(across, radius * LANE, radius - ring - own - 2 * GAP);
      const range = (f, s) => [Math.min(f, f + s), Math.max(f, f + s)];
      const [lo, hi] = range(from, span);
      for (const other of placedLanes) {
        const [olo, ohi] = range(other.from, other.span);
        const overlap = [-2, -1, 0, 1, 2].some((k) => Math.min(hi, ohi + 2 * Math.PI * k) - Math.max(lo, olo + 2 * Math.PI * k) > 0.05);
        if (overlap) inner = Math.min(inner, other.inner - other.own - own - 2 * GAP);
      }
      inner = Math.max(-radius * 0.5, inner);
      placedLanes.push({ from, span, inner, own });
      // the lane: one arc of a circle from the molecule where it leaves the ring, through a point inside halfway
      // round (deeper the longer the shortcut), to the one where it joins the ring again; its molecules along that arc,
      // its arrows along it from one to the next (the arrows before and after a molecule of it one circle)
      const steps = lane.length - 1;
      const [A, B] = [nodes[lane[0]].anchor(), nodes[lane.at(-1)].anchor()];
      const apex = on(from + span / 2, inner);
      const circle = circleOf3(A, apex, B);
      const point = (angle) => [circle.c[0] + circle.r * Math.cos(angle), circle.c[1] + circle.r * Math.sin(angle)];
      const angleAt = (p) => Math.atan2(p[1] - circle.c[1], p[0] - circle.c[0]);
      const ahead = (a, b, s) => { let d = s * (b - a); while (d < 0) d += 2 * Math.PI; while (d >= 2 * Math.PI) d -= 2 * Math.PI; return d; };
      const [aA, aM, aB] = [angleAt(A), angleAt(apex), angleAt(B)];
      const dir = ahead(aA, aM, 1) < ahead(aA, aB, 1) ? 1 : -1; // (the way round from A that passes the point inside)
      const sweep = ahead(aA, aB, dir);
      const laneAngle = (j) => aA + (dir * sweep * j) / steps;
      lane.forEach((k, j) => {
        if (j === 0 || j === steps) return;
        placeNode(nodes[k], point(laneAngle(j)));
        placed.add(k);
        middles.set(k, middle);
      });
      // (where the arc leaves a molecule's box, and a gap further: from its angle on, the way given)
      const exit = (k, angle, way) => {
        const hull = nodes[k].hull();
        const outside = (d) => distanceToHull(hull, point(angle + way * d)) >= GAP;
        let [lo, hi] = [0, Math.PI];
        for (let d = 0.01; d < Math.PI; d += 0.01) if (outside(d)) { hi = d; lo = d - 0.01; break; }
        for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (outside(m)) hi = m; else lo = m; }
        return angle + way * hi;
      };
      for (let j = 0; j < steps; j++) {
        const [u, v] = [lane[j], lane[j + 1]];
        const edge = edges.find((e) => !e.done && ((e.from === u && e.to === v) || (e.from === v && e.to === u)));
        if (!edge) continue;
        const [a0, a1] = [exit(u, laneAngle(j), dir), exit(v, laneAngle(j + 1), -dir)];
        const [p, q] = [point(a0), point(a1)];
        const bend = bendThrough(p, q, point((a0 + a1) / 2 + (ahead(a0, a1, dir) > Math.PI ? Math.PI : 0)));
        if (isJunction(edge.arrow.object)) continue; // (aimed with its other ends: aimJunction)
        if (edge.from === u) setArrowBent(edge.arrow, p, q, bend);
        else setArrowBent(edge.arrow, q, p, -bend);
        edge.done = true;
        arcsOutward(doc, edge.arrow, middle);
      }
    }
  }
  return { middle, radius };
}

// What a forked or merging arrow along a circle (graph.onCircle) brings in or takes out of it: its other heads'
// molecules out from where it forks, its other tails' from where they join, not yet placed: Map edge -> { at (that
// point), out (the way out from the circle's middle there), free (the molecule to place) }
function pinsOf(graph, placed) {
  const pins = new Map();
  for (const e of graph.edges) {
    const middle = graph.onCircle?.get(e.arrow.object);
    if (!middle || e.done) continue;
    const g = forkGeometry(e.arrow.object);
    const [at, free] = (e.branch ?? 0) > 0 && placed.has(e.from) ? [g.fork, e.to] : (e.tail ?? 0) > 0 && placed.has(e.to) ? [g.join, e.from] : [null, null];
    if (!at || placed.has(free)) continue;
    const away = [at[0] - middle[0], at[1] - middle[1]];
    const l = Math.hypot(...away) || 1;
    pins.set(e, { at, out: [away[0] / l, away[1] / l], free });
  }
  return pins;
}

// The molecules not yet placed: first put by those they join (outwards from the cycle's middle, or beside them),
// then shaken into place: each arrow a spring as long as it should be, every two molecules pushing apart when too
// near; the placed ones (a cycle) held still. Only moved.
// (`pins`: pinsOf's: those molecules first out from that point, and held that far out from it)
function springs(nodes, edges, placed, middles, arrowLength, others = [], hang = null, rows = null, pins = new Map()) {
  const free = nodes.map((_, k) => !placed.has(k));
  if (!free.some(Boolean)) return;
  const at = nodes.map((node) => node.anchor());
  // (the middle each one goes out from: its circle's, or the one it hangs on goes out from)
  const from = new Map(middles);
  // (the other cycles: each hung whole on the first of its molecules reached, outwards `out`; laid out where it is if
  // none is)
  const pending = new Set(others.keys());
  const hangOn = (k, out, reached) => {
    for (const c of [...pending]) {
      if (!others[c].includes(k)) continue;
      pending.delete(c);
      hang(others[c], k, out);
      for (const m of others[c]) {
        at[m] = nodes[m].anchor();
        if (!reached.has(m)) {
          reached.add(m);
          reached.queue.push(m);
        }
      }
    }
  };
  const sizes = nodes.map((node) => size(node.box()));
  // (how far apart two molecules an arrow joins should stand: their room and the arrow's length; `way` (from the
  // arrow's tail's molecule to its head's, a unit vector) given, their hulls' reach that way, else their sizes)
  const want = (e, way = null) => (way ? nodes[e.from].reach(way) + nodes[e.to].reach([-way[0], -way[1]]) : sizes[e.from] / 2 + sizes[e.to] / 2)
    + arrowLength(e) + 2 * GAP;
  // (a branch off a circle: from its fork outwards, as long as an arrow, several from one fork fanned out)
  const pinWant = (e, pin) => nodes[pin.free].reach([-pin.out[0], -pin.out[1]]) + 0.75 * ARROW + 2 * GAP;
  // first places: breadth first from what is placed, outwards (fanned out when several hang on one)
  if (placed.size) {
    const queue = [...placed];
    const done = new Set(placed);
    done.queue = queue;
    const byPoint = new Map();
    for (const [e, pin] of pins) {
      const key = pin.at.map((v) => v.toFixed(3)).join();
      byPoint.set(key, [...(byPoint.get(key) ?? []), [e, pin]]);
    }
    for (const group of byPoint.values()) {
      group.forEach(([e, pin], i) => {
        if (done.has(pin.free)) return;
        const angle = Math.atan2(pin.out[1], pin.out[0]) + (i - (group.length - 1) / 2) * 0.7;
        const way = [Math.cos(angle), Math.sin(angle)];
        const far = pinWant(e, pin);
        at[pin.free] = [pin.at[0] + far * way[0], pin.at[1] + far * way[1]];
        done.add(pin.free);
        queue.push(pin.free);
        const k = placed.has(e.from) ? e.from : e.to;
        if (from.has(k)) from.set(pin.free, from.get(k));
      });
    }
    while (queue.length) {
      const k = queue.shift();
      const centre = from.get(k);
      const out = centre ? [at[k][0] - centre[0], at[k][1] - centre[1]] : [1, 0];
      const base = Math.atan2(out[1], out[0]);
      // (another cycle hung on here goes beside this one, level, where this molecule is towards a side of it (within
      // 60°): side by side as two cycles are drawn; near its top or bottom, straight out)
      const level = Math.abs(Math.cos(base)) >= 0.5 ? (Math.cos(base) > 0 ? 0 : Math.PI) : base;
      // (a cycle sharing this molecule: round it, outwards)
      hangOn(k, [Math.cos(level), Math.sin(level)], done);
      const hanging = edges.filter((e) => (e.from === k && !done.has(e.to)) || (e.to === k && !done.has(e.from)));
      // (each along one of the four directions, arrows across or up and down, the one nearest where it would fan out
      // to, not one taken by an arrow this molecule has already, nor back into its cycle)
      const AXES = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
      const axisOf = (v) => AXES.reduce((best, a) => (Math.cos(a - Math.atan2(v[1], v[0])) > Math.cos(best - Math.atan2(v[1], v[0])) ? a : best), 0);
      const taken = new Set(edges.filter((e) => (e.from === k && done.has(e.to)) || (e.to === k && done.has(e.from)))
        .map((e) => axisOf([at[e.from === k ? e.to : e.from][0] - at[k][0], at[e.from === k ? e.to : e.from][1] - at[k][1]])));
      hanging.forEach((e, i) => {
        const j = e.from === k ? e.to : e.from;
        if (done.has(j)) return; // (hung on with a cycle meanwhile)
        // (fanned out, but an arrow to another cycle straight out: that one beside this one, level)
        const toCycle = [...pending].some((c) => others[c].includes(j));
        const fanned = base + (i - (hanging.length - 1) / 2) * 0.6;
        const axis = AXES.filter((a) => !taken.has(a) && Math.cos(a - base) > -0.3)
          .reduce((best, a) => (best === null || Math.cos(a - fanned) > Math.cos(best - fanned) ? a : best), null);
        if (!toCycle && axis !== null) taken.add(axis);
        const angle = toCycle ? level : axis ?? fanned;
        const out = [Math.cos(angle), Math.sin(angle)];
        const far = want(e, e.from === k ? out : [-out[0], -out[1]]);
        at[j] = [at[k][0] + far * out[0], at[k][1] + far * out[1]];
        done.add(j);
        queue.push(j);
        if (!from.has(j) && centre) from.set(j, centre);
        // (a cycle coming in here: hung on it, beyond it the way the arrow came)
        if ([...pending].some((c) => others[c].includes(j))) {
          placeNode(nodes[j], at[j]);
          hangOn(j, [Math.cos(angle), Math.sin(angle)], done);
        }
      });
    }
    // (a cycle joined to nothing laid out: where it is)
    for (const c of [...pending]) {
      pending.delete(c);
      hang(others[c], null, null);
      for (const m of others[c]) at[m] = nodes[m].anchor();
    }
  }
  // (none placed, no cycle: a tree, laid out as one, left to right; springs from molecules in a line would only push
  // along it)
  if (!placed.size) {
    const breaks = withStackedReactants(nodes, edges, at, sizes, want, (...args) => (rows ? rowsTree(...args, rows) : null) ?? (tree(...args), null));
    nodes.forEach((node, k) => placeNode(node, at[k]));
    return breaks ?? [];
  }
  const still = nodes.map((_, k) => placed.has(k)); // (the cycles, hung on since too)
  for (let round = 0; round < 300; round++) {
    const force = at.map(() => [0, 0]);
    for (const e of edges) {
      // (one off a circle's fork: its molecule held as far out from the fork as it should be)
      const pin = pins.get(e);
      if (pin) {
        const v = [at[pin.free][0] - pin.at[0], at[pin.free][1] - pin.at[1]];
        const d = Math.hypot(...v) || 1e-6;
        const pull = (d - pinWant(e, pin)) * 0.2;
        force[pin.free][0] -= (v[0] / d) * pull;
        force[pin.free][1] -= (v[1] / d) * pull;
        continue;
      }
      const [p, q] = [at[e.from], at[e.to]];
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6;
      const pull = (d - want(e, [(q[0] - p[0]) / d, (q[1] - p[1]) / d])) * 0.1;
      const f = [((q[0] - p[0]) / d) * pull, ((q[1] - p[1]) / d) * pull];
      force[e.from][0] += f[0];
      force[e.from][1] += f[1];
      force[e.to][0] -= f[0];
      force[e.to][1] -= f[1];
    }
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) {
        const [dx, dy] = [at[j][0] - at[i][0], at[j][1] - at[i][1]];
        const d = Math.hypot(dx, dy) || 1e-6;
        const room = (sizes[i] + sizes[j]) / 2 + 1;
        if (d >= room) continue;
        const push = (room - d) * 0.25;
        force[i][0] -= (dx / d) * push;
        force[i][1] -= (dy / d) * push;
        force[j][0] += (dx / d) * push;
        force[j][1] += (dy / d) * push;
      }
    }
    // (an arrow outside the cycles: drawn towards across or up and down, whichever it is nearer, its ends levelled)
    for (const e of edges) {
      if ((still[e.from] && still[e.to]) || pins.has(e)) continue;
      const [p, q] = [at[e.from], at[e.to]];
      const across = Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1]);
      const off = across ? q[1] - p[1] : q[0] - p[0];
      const k = across ? 1 : 0;
      const share = still[e.from] || still[e.to] ? 0.16 : 0.08;
      if (!still[e.from]) force[e.from][k] += off * share;
      if (!still[e.to]) force[e.to][k] -= off * share;
    }
    for (let k = 0; k < at.length; k++) {
      if (still[k]) continue;
      at[k][0] += force[k][0];
      at[k][1] += force[k][1];
    }
  }
  nodes.forEach((node, k) => {
    if (!still[k] || !placed.size) placeNode(node, at[k]);
  });
}

// A merging arrow's reactants (the molecules its tails come from) under each other in one column, as a fork's products
// are: `layout` (tree, rowsTree: (nodes, edges, at, sizes, want)) given the network with each such column one molecule
// as wide as the widest of it and as high as all of them under each other, they then stacked where it put it, in the
// order they stood top to bottom. Returns what `layout` gives back (Z rows' breaks: edges of the network's own).
const STACK_GAP = 1;
function withStackedReactants(nodes, edges, at, sizes, want, layout) {
  const n = nodes.length;
  const up = [...Array(n).keys()];
  const find = (k) => (up[k] === k ? k : (up[k] = find(up[k])));
  for (const arrow of new Set(edges.map((e) => e.arrow))) {
    if (!arrow.object.tails?.length) continue;
    const froms = [...new Set(edges.filter((e) => e.arrow === arrow).map((e) => e.from))];
    for (const k of froms.slice(1)) up[find(k)] = find(froms[0]);
  }
  const groups = new Map();
  for (let k = 0; k < n; k++) groups.set(find(k), [...(groups.get(find(k)) ?? []), k]);
  if ([...groups.values()].every((g) => g.length === 1)) return layout(nodes, edges, at, sizes, want);
  const list = [...groups.values()].map((g) => g.sort((p, q) => at[p][1] - at[q][1]));
  const index = new Array(n);
  list.forEach((g, i) => g.forEach((k) => { index[k] = i; }));
  const high = (k) => height(nodes[k].box());
  const column = (g) => ({
    box: () => ({ minX: 0, maxX: Math.max(...g.map((k) => width(nodes[k].box()))), minY: 0, maxY: g.reduce((s, k) => s + high(k), 0) + STACK_GAP * (g.length - 1) }),
  });
  const proxies = list.map((g) => (g.length === 1 ? nodes[g[0]] : column(g)));
  const proxyAt = list.map((g) => [g.reduce((s, k) => s + at[k][0], 0) / g.length, g.reduce((s, k) => s + at[k][1], 0) / g.length]);
  const proxySizes = list.map((g) => Math.max(...g.map((k) => sizes[k])));
  const seen = new Set();
  const proxyEdges = [];
  for (const e of edges) {
    const [from, to] = [index[e.from], index[e.to]];
    if (from === to || seen.has(`${from}>${to}`)) continue;
    seen.add(`${from}>${to}`);
    proxyEdges.push({ ...e, from, to, original: e });
  }
  const result = layout(proxies, proxyEdges, proxyAt, proxySizes, (e, way) => want(e.original, way));
  list.forEach((g, i) => {
    const [x, y] = proxyAt[i];
    let top = y - proxies[i].box().maxY / 2;
    for (const k of g) {
      at[k] = g.length === 1 ? [x, y] : [x, top + high(k) / 2];
      top += high(k) + STACK_GAP;
    }
  });
  return result && result.map((e) => e.original);
}

// A network without a cycle (a tree: a fork into products, a chain) left to right: each step a column further than the
// one it comes from (the first: one nothing points to), the branches of each one under each other, it level with
// their middle; the first one where it was. `at`: the middles, filled in.
function tree(nodes, edges, at, sizes, want) {
  const n = nodes.length;
  const near = Array.from({ length: n }, () => []);
  for (const e of edges) {
    near[e.from].push([e.to, e]);
    near[e.to].push([e.from, e]);
  }
  const roots = [];
  const parent = new Array(n).fill(null);
  const seen = new Set();
  // (each part of it from one nothing points to, the leftmost such one first)
  const order = [...Array(n).keys()].sort((p, q) => (edges.some((e) => e.to === p) - edges.some((e) => e.to === q)) || at[p][0] - at[q][0]);
  for (const root of order) {
    if (seen.has(root)) continue;
    roots.push(root);
    seen.add(root);
    const queue = [root];
    while (queue.length) {
      const k = queue.shift();
      for (const [j, e] of near[k]) {
        if (seen.has(j)) continue;
        seen.add(j);
        parent[j] = [k, e];
        queue.push(j);
      }
    }
  }
  const children = Array.from({ length: n }, () => []);
  parent.forEach((p, j) => { if (p) children[p[0]].push(j); });
  for (const list of children) list.sort((p, q) => at[p][1] - at[q][1]); // (as they were, top to bottom)
  const heights = nodes.map((node) => height(node.box()));
  const GAPY = 1;
  // (two under each other with an arrow between them, the isomerase between an aldolase's two products: as far apart
  // as the arrow needs, not one bond length)
  const link = (a, b) => edges.find((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
  const gapBetween = (a, b) => {
    const e = link(a, b);
    return e ? Math.max(GAPY, want(e) - sizes[a] / 2 - sizes[b] / 2) : GAPY;
  };
  const gapsOf = (k) => children[k].slice(1).map((j, i) => gapBetween(children[k][i], j));
  // each subtree's height, then the places: x one arrow on from its parent, y stacked
  const span = (k) => Math.max(heights[k], children[k].reduce((s, j) => s + span(j), 0) + gapsOf(k).reduce((s, g) => s + g, 0));
  const anchor = [...at[roots[0]]];
  const put = (k, x, top) => {
    const total = span(k);
    if (!children[k].length) {
      at[k] = [x, top + total / 2];
      return;
    }
    const gaps = gapsOf(k);
    let y = top + (total - (children[k].reduce((s, j) => s + span(j), 0) + gaps.reduce((s, g) => s + g, 0))) / 2;
    // (the children in one column, as far on as the furthest needs: under each other exactly, an arrow between two
    // of them upright)
    const column = Math.max(...children[k].map((j) => x + want(parent[j][1]) - sizes[k] / 2 - sizes[j] / 2 + width(nodes[k].box()) / 2 + width(nodes[j].box()) / 2));
    children[k].forEach((j, i) => {
      put(j, column, y);
      y += span(j) + (gaps[i] ?? 0);
    });
    at[k] = [x, (at[children[k][0]][1] + at[children[k].at(-1)][1]) / 2];
  };
  let top = 0;
  for (const root of roots) {
    put(root, 0, top);
    top += span(root) + 2 * GAPY;
  }
  const [dx, dy] = [anchor[0] - at[roots[0]][0], anchor[1] - at[roots[0]][1]];
  for (const p of at) {
    p[0] += dx;
    p[1] += dy;
  }
}

// A network without a cycle in rows (a long pathway on a slide: glycolysis): its main line, the longest path from the
// first molecule, broken into rows (`rows` of them; 0: as few as keep each within `maxWidth`) where they come out most
// evenly wide, never between a fork and its products if it can be helped; a snake (the next row back the other way,
// under the end of the one before: the arrow between them upright) or Z (every row left to right, from the same left
// edge: the arrow where a row breaks at its end, pointing on). What branches off the main line stands beside its step:
// a fork's other products in the column of the one the line goes on with, under it (DHAP under G3P, the isomerase
// upright between them), what an arrow of its own leads to under the molecule it comes from, each further step of it
// under that again; above instead where the snake turns, so that its arrow down stays clear. The rows as far apart as
// what hangs from them needs. `at`: the middles, filled in; returns the arrows (edges) where Z rows break, or null
// when it isn't one tree from one start (then laid out as tree() does).
function rowsTree(nodes, edges, at, sizes, want, { rows = 0, z = false, maxWidth = Infinity } = {}) {
  const n = nodes.length;
  const near = Array.from({ length: n }, () => []);
  for (const e of edges) {
    near[e.from].push([e.to, e]);
    near[e.to].push([e.from, e]);
  }
  const order = [...Array(n).keys()].sort((p, q) => (edges.some((e) => e.to === p) - edges.some((e) => e.to === q)) || at[p][0] - at[q][0]);
  const root = order[0];
  const parent = new Array(n).fill(null);
  const seen = new Set([root]);
  const queue = [root];
  while (queue.length) {
    const k = queue.shift();
    for (const [j, e] of near[k]) {
      if (seen.has(j)) continue;
      seen.add(j);
      parent[j] = [k, e];
      queue.push(j);
    }
  }
  if (seen.size < n) return null;
  const children = Array.from({ length: n }, () => []);
  parent.forEach((p, j) => { if (p) children[p[0]].push(j); });
  for (const list of children) list.sort((p, q) => at[p][1] - at[q][1]);
  const depth = (k) => 1 + Math.max(0, ...children[k].map(depth));
  // the main line: from the start on through the child with the longest way on (as they were, top to bottom, if even)
  const main = [root];
  while (children[main.at(-1)].length) {
    const kids = children[main.at(-1)];
    main.push(kids.reduce((best, k) => (depth(k) > depth(best) ? k : best), kids[0]));
  }
  const onMain = new Set(main);
  const W = (k) => width(nodes[k].box());
  const H = (k) => height(nodes[k].box());
  const link = (a, b) => edges.find((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
  // (an arrow's length with its gaps: what want() asks for between the two, less their room)
  const span = (e) => want(e) - sizes[e.from] / 2 - sizes[e.to] / 2;
  // each main step's partners (a fork's other products, in the column of the next step) and hangers (what an arrow of
  // its own leads to, under it)
  const partners = main.map(() => []);
  const hangers = main.map(() => []);
  main.forEach((k, i) => {
    for (const j of children[k]) {
      if (onMain.has(j)) continue;
      const e = parent[j][1];
      const next = main[i + 1];
      const nextEdge = next !== undefined ? parent[next][1] : null;
      if (nextEdge && e.arrow === nextEdge.arrow && e.branch !== undefined) partners[i + 1].push(j);
      else hangers[i].push(j);
    }
  });
  const columnWidth = main.map((k, i) => Math.max(W(k), ...partners[i].map(W)));
  // where each main step stands along the line (its middle), the first at 0
  const along = [0];
  for (let i = 1; i < main.length; i++) along.push(along[i - 1] + columnWidth[i - 1] / 2 + span(parent[main[i]][1]) + columnWidth[i] / 2);
  const rowSpan = (a, b) => along[b] - along[a] + columnWidth[a] / 2 + columnWidth[b] / 2;
  // the breaks: rows of main steps [a, b], as evenly wide as can be (the widest least; a break before a fork's products
  // costs as much as a row twice as wide)
  const m = main.length;
  const forkAfter = (i) => partners[i + 1]?.length > 0;
  const best = (count) => {
    const memo = new Map();
    const go = (a, left) => {
      const key = `${a}|${left}`;
      if (memo.has(key)) return memo.get(key);
      let result;
      if (left === 1) result = { cost: rowSpan(a, m - 1), cuts: [] };
      else {
        result = null;
        for (let b = a; b <= m - left; b++) {
          const rest = go(b + 1, left - 1);
          const cost = Math.max(rowSpan(a, b) * (forkAfter(b) ? 2 : 1), rest.cost);
          if (!result || cost < result.cost - 1e-9) result = { cost, cuts: [b, ...rest.cuts] };
        }
      }
      memo.set(key, result);
      return result;
    };
    return go(0, count);
  };
  let count = Math.max(1, Math.min(m, Math.round(rows) || 0));
  if (!rows) for (count = 1; count < m && best(count).cost > maxWidth; count++);
  const cuts = best(count).cuts; // (the last step of each row but the last)
  const rowOf = main.map((_, i) => cuts.filter((c) => c < i).length);
  const firstOf = (r) => (r === 0 ? 0 : cuts[r - 1] + 1);
  const lastOf = (r) => (r < cuts.length ? cuts[r] : m - 1);
  // where the snake turns down (the last of a row): what hangs there goes above, the arrow down clear (the first of the
  // next row has it coming from above: what hangs there goes below, as anywhere else)
  const turning = new Set(z ? [] : cuts);
  // x of each main step: along its row, from the row's start (snake: every other row back, from under the turn)
  const x = new Array(m).fill(0);
  for (let r = 0; r <= cuts.length; r++) {
    const [a, b] = [firstOf(r), lastOf(r)];
    const back = !z && r % 2 === 1;
    const start = z || r === 0 ? 0 : x[a - 1];
    for (let i = a; i <= b; i++) x[i] = back ? start - (along[i] - along[a]) : start + (along[i] - along[a]);
  }
  // what hangs from a step (its partners and hangers, each with what follows it), as a column of places from the row
  // (dy: from the row's line, signed), each placed under (or above) the one before it
  const placed = new Map(); // node -> [x, dy, its row]
  const below = new Array(cuts.length + 1).fill(0); // how far below its line each row's hangings reach
  const above = new Array(cuts.length + 1).fill(0);
  main.forEach((k, i) => {
    const r = rowOf[i];
    const up = turning.has(i) ? -1 : 1;
    let edge = H(k) / 2; // (how far out from the line the column has reached)
    const stack = (j, from, cx) => {
      const e = link(j, from);
      const gap = e ? span(e) : 1;
      const dy = up * (edge + gap + H(j) / 2);
      placed.set(j, [cx, dy, r]);
      edge += gap + H(j);
      // (what follows it, each under the one before)
      for (const c of children[j]) stack(c, j, cx);
    };
    for (const j of partners[i]) stack(j, partners[i].length && j === partners[i][0] ? k : partners[i][partners[i].indexOf(j) - 1], x[i]);
    for (const j of hangers[i]) stack(j, k, x[i]);
    (up > 0 ? below : above)[r] = Math.max((up > 0 ? below : above)[r], edge);
    (up > 0 ? above : below)[r] = Math.max((up > 0 ? above : below)[r], H(k) / 2);
  });
  // the rows' lines: each far enough under the one before for what hangs between them, and for the arrow down
  const lineY = [0];
  for (let r = 1; r <= cuts.length; r++) {
    const turn = link(main[cuts[r - 1]], main[cuts[r - 1] + 1]);
    lineY.push(lineY[r - 1] + below[r - 1] + Math.max(1.2, z ? 1.2 : span(turn)) + above[r]);
  }
  const anchor = [...at[root]];
  main.forEach((k, i) => { at[k] = [x[i], lineY[rowOf[i]]]; });
  for (const [j, [cx, dy, r]] of placed) at[j] = [cx, lineY[r] + dy];
  const [dx, dy] = [anchor[0] - at[root][0], anchor[1] - at[root][1]];
  for (const p of at) {
    p[0] += dx;
    p[1] += dy;
  }
  return z ? cuts.map((c) => link(main[c], main[c + 1])) : [];
}

// --- the ferris wheel ---

// The cycle the selection is part of (of its network: networkIds), laid out round a circle: { graph (the whole
// network), cycle (node indices), middle, radius }, or null (none, or not round)
export function selectedCycle(ed, ids = networkIds(ed)) {
  if (!ids || ids.size > 4000) return null;
  const graph = graphOf(ed.doc, itemsOf(ed.doc, ed.scene, ids));
  const cycles = graph ? cyclesOf(graph) : [];
  if (!cycles.length) return null;
  // (the one with most of what is selected: a molecule of it whole, an arrow of it; the main one when even)
  const whole = (item) => item.atomIds?.length > 0 && item.atomIds.every((id) => ed.selection.has(id));
  const score = (c) => c.filter((k) => graph.nodes[k].molecules.some(whole)).length
    + graph.edges.filter((e) => c.includes(e.from) && c.includes(e.to) && ed.selection.has(e.arrow.object.id)).length;
  const cycle = cycles.reduce((best, c) => (score(c) > score(best) ? c : best), cycles[0]);
  const points = cycle.map((k) => graph.nodes[k].anchor());
  // (its middle: the circle through the molecules' middles, fitted; their average is no middle when they are spaced by
  // their sizes)
  const middle = circleThrough(points);
  if (!middle) return null;
  const radii = points.map((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1]));
  const radius = radii.reduce((s, r) => s + r, 0) / radii.length;
  if (radius < 1e-6 || Math.max(...radii.map((r) => Math.abs(r - radius))) > 0.15 * radius) return null;
  return { graph, cycle, middle, radius };
}

// The middle of the circle nearest to these points (least squares), or null
function circleThrough(points) {
  const n = points.length;
  const [mx, my] = [points.reduce((s, p) => s + p[0], 0) / n, points.reduce((s, p) => s + p[1], 0) / n];
  let [suu, svv, suv, suuu, svvv, suvv, svuu] = [0, 0, 0, 0, 0, 0, 0];
  for (const [x, y] of points) {
    const [u, v] = [x - mx, y - my];
    suu += u * u; svv += v * v; suv += u * v;
    suuu += u * u * u; svvv += v * v * v; suvv += u * v * v; svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-9) return null;
  const [b1, b2] = [(suuu + suvv) / 2, (svvv + svuu) / 2];
  return [mx + (b1 * svv - b2 * suv) / det, my + (suu * b2 - suv * b1) / det];
}

// What is selected turned round the cycle's middle by `angle` (radians, clockwise on the page), each molecule moved
// round upright (a ferris wheel's cabins), each arrow's ends turned round with them (its bend the same).
export function turnCycle(ed, found, angle) {
  const { graph, middle } = found;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const turn = ([x, y]) => [middle[0] + (x - middle[0]) * c - (y - middle[1]) * s, middle[1] + (x - middle[0]) * s + (y - middle[1]) * c];
  for (const node of graph.nodes) placeNode(node, turn(node.anchor()));
  // (each arrow once: a forked one is an edge for each head; its other heads turned round too)
  for (const arrow of new Set(graph.edges.map((e) => e.arrow))) {
    const a = arrow.object;
    const old = isJunction(a) ? arrowFrame(a).mid : [(a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2];
    if (a.branches) a.branches = a.branches.map(turn);
    if (a.tails) a.tails = a.tails.map(turn);
    if (a.fork) a.fork = turn(a.fork);
    if (a.join) a.join = turn(a.join);
    const [p, q] = [turn([a.x1, a.y1]), turn([a.x2, a.y2])];
    Object.assign(a, { x1: p[0], y1: p[1], x2: q[0], y2: q[1] });
    const now = isJunction(a) ? arrowFrame(a).mid : [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    arrow.riders?.forEach((rider) => rider.move(now[0] - old[0], now[1] - old[1]));
  }
}

// How the cycle found runs now: clockwise on the page in its arrows' order (they are laid out so), and which of its
// molecules is nearest the top (an index into cycle) and how far it is turned from there (radians, clockwise)
function howItLies(found) {
  const { graph, cycle, middle } = found;
  const angle = (k) => { const [x, y] = graph.nodes[k].anchor(); return Math.atan2(y - middle[1], x - middle[0]); };
  const norm = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  // (its order as its arrows point: the way the layout reads it)
  const forward = cycle.reduce((sum, k, i) => {
    const next = cycle[(i + 1) % cycle.length];
    return sum + (graph.edges.some((e) => e.from === k && e.to === next) ? 1 : graph.edges.some((e) => e.from === next && e.to === k) ? -1 : 0);
  }, 0);
  const order = forward < 0 ? [...cycle].reverse() : cycle;
  const clockwise = order.reduce((sum, k, i) => sum + norm(angle(order[(i + 1) % order.length]) - angle(k)), 0) > 0;
  const topAt = order.reduce((best, k, i) => (Math.abs(norm(angle(k) + Math.PI / 2)) < Math.abs(norm(angle(order[best]) + Math.PI / 2)) ? i : best), 0);
  return { order, clockwise, topAt, turn: norm(angle(order[topAt]) + Math.PI / 2) };
}

// One step round (clockwise on the page, or anticlockwise): laid out again with the molecule that way before the top
// one at the top, round the same middle, so that each takes the next one's place as it lies there, and its arrows are
// laid out again for it (turned as they were, a wide molecule moved to where a narrow one was would run into them)
export function stepCycle(ed, clockwise = true, found = selectedCycle(ed)) {
  if (!found) return;
  ed.checkpoint();
  stepLayout(ed.doc, ed.scene, found, clockwise);
  ed.touched();
}
export function stepLayout(doc, scene, found, clockwise = true) {
  const { order, clockwise: runs, topAt } = howItLies(found);
  // (a clockwise step on a cycle running clockwise: the one before the top comes to it)
  const top = order[(topAt + (clockwise === runs ? order.length - 1 : 1)) % order.length];
  return layoutGraph(doc, scene, found.graph, { clockwise: runs, top, centre: found.middle, main: found.cycle, radius: found.radius });
}

// After the cycle was turned by hand (the slider let go): laid out again where it now lies, its arrows clear of the
// molecules as they now stand
export function settleCycle(ed, found = selectedCycle(ed)) {
  if (!found) return;
  const { order, clockwise, topAt, turn } = howItLies(found);
  layoutGraph(ed.doc, ed.scene, found.graph, { clockwise, top: order[topAt], turn, centre: found.middle, main: found.cycle, radius: found.radius });
  ed.touched();
}

// The cycle's circle: { now, least } (drawing units), how large it is and the smallest it can be as it lies (the
// panel's Size)
export function cycleSize(scene, found) {
  const { order, clockwise, topAt, turn } = howItLies(found);
  const { least } = cycleAngles(found.graph, [...order], arrowLengthIn(scene), { clockwise, top: order[topAt], turn });
  return { now: found.radius, least };
}
// The cycle's circle made `radius` large (as small as fits, if less), round its middle, as it lies (Size: one undo step
// as the slider is dragged, ed.checkpoint() first)
export function resizeCycle(ed, found, radius) {
  const { order, clockwise, topAt, turn } = howItLies(found);
  layoutGraph(ed.doc, ed.scene, found.graph, { clockwise, top: order[topAt], turn, centre: found.middle, main: found.cycle, radius });
  ed.touched();
}

// One step round, clockwise on the page (or anticlockwise): the turn that brings the molecule that way before the top
// to the top, whichever way the cycle runs (radians, clockwise positive)
export function stepAngle(found, clockwise = true) {
  const { graph, cycle, middle } = found;
  const tops = cycle.map((k) => {
    const [x, y] = graph.nodes[k].anchor();
    // (how far it must turn clockwise to be at the top, 0 … 2π)
    let d = -Math.PI / 2 - Math.atan2(y - middle[1], x - middle[0]);
    while (d < 0) d += 2 * Math.PI;
    while (d >= 2 * Math.PI) d -= 2 * Math.PI;
    return d;
  });
  const steps = tops.filter((d) => d > 1e-3 && d < 2 * Math.PI - 1e-3);
  if (!steps.length) return 0;
  return clockwise ? Math.min(...steps) : -(2 * Math.PI - Math.max(...steps));
}

// --- arranged by hand: a network's molecules dragged, their arrows following ---

// a molecule of a graph by its first atom (the same however often the graph is made again)
export const nodeKey = (node) => node.molecules[0]?.atomIds?.[0] ?? node.item.object?.id;

// The network of `ids` (networkIds) as a graph, for dragging its molecules: { graph, links, nodeAt(point) (the molecule
// under a point, by its box: an index, or -1), overlay() ({ nodes: [{ at, box }], edges: [[p, q]]: from molecule to
// molecule, a forked arrow's from its tail's to each head's) }. `links`: which arrow joins which molecules, as read
// when arranging began ([{ arrow (id), branch, from, to (nodeKey) }]): kept, so that an arrow moved nearer another
// molecule, or turned, stays where it belongs; none given: read now.
export function handGraph(ed, ids, links = null) {
  const graph = ids?.size ? graphOf(ed.doc, itemsOf(ed.doc, ed.scene, ids), { bare: true }) : null;
  if (!graph) return null;
  const keyed = links ?? graph.edges.map((e) => ({ arrow: e.arrow.object.id, branch: e.branch, tail: e.tail, from: nodeKey(graph.nodes[e.from]), to: nodeKey(graph.nodes[e.to]) }));
  if (links) {
    const index = new Map(graph.nodes.map((node, k) => [nodeKey(node), k]));
    const arrowItems = new Map(graph.arrows.map((item) => [item.object.id, item]));
    graph.edges = links.filter((l) => index.has(l.from) && index.has(l.to) && arrowItems.has(l.arrow))
      .map((l) => ({ arrow: arrowItems.get(l.arrow), from: index.get(l.from), to: index.get(l.to), branch: l.branch, tail: l.tail }));
  }
  const nodeAt = ([x, y]) => graph.nodes.findIndex((node) => {
    const box = node.box();
    return x >= box.minX - 0.2 && x <= box.maxX + 0.2 && y >= box.minY - 0.2 && y <= box.maxY + 0.2;
  });
  const overlay = () => ({
    nodes: graph.nodes.map((node) => ({ at: node.anchor(), box: node.box() })),
    edges: graph.edges.map((e) => [graph.nodes[e.from].anchor(), graph.nodes[e.to].anchor()]),
  });
  return { graph, links: keyed, nodeAt, overlay };
}

const SNAP_PX = 9; // how near (on the screen) a molecule's middle comes to another's level or upright line to snap there

// Where a drag of molecules `ks` starts from: every molecule's middle, and how each arrow they touch was drawn (with
// where its edge left each of its molecules' boxes then: ends, [tail's, head's])
export function handStart(graph, ks) {
  const moving = new Set(ks);
  const arrows = new Map();
  const anchors = graph.nodes.map((node) => node.anchor());
  for (const e of graph.edges) {
    if (!moving.has(e.from) && !moving.has(e.to)) continue;
    const a = e.arrow.object;
    if (arrows.has(a)) continue;
    // (a forked or merging one by its own tail and head, the path a bent one runs along)
    const path = isJunction(a) ? graph.edges.find((x) => x.arrow === e.arrow && (x.tail ?? 0) === 0 && (x.branch ?? 0) === 0) ?? e : e;
    const ends = [edgeOf(graph.nodes[path.from], anchors[path.to]), edgeOf(graph.nodes[path.to], anchors[path.from])];
    arrows.set(a, { x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, bend: a.bend, branches: a.branches?.map((p) => [...p]), fork: a.fork && [...a.fork],
      tails: a.tails?.map((p) => [...p]), join: a.join && [...a.join], ends });
  }
  return { anchors, arrows };
}

export const moveHandNode = (graph, k, to, scale) => moveHandNodes(graph, [k], k, to, scale);
// Molecules `ks` of a hand graph moved together as `k` (one of them, the one taken) goes to `to`, from where the drag
// began (`start`, handStart; none: from where they are), snapped level with another molecule of it, or under one, when
// it comes within SNAP_PX (`scale` px per unit). Their arrows follow their edges (the line from molecule to molecule):
// each as far along it as it was drawn and, the only arrow between its two molecules, on it (several between the same
// two: each as far beside it as it was), turned and stretched with it (a bent one as bent, its
// side arcs and what is on it with it); one whose two molecules now stand level, or one under the other, straight
// between them, for as long as they do. One not drawn along its edge (a Z row's break, pointing on at its row's end)
// moves with the molecule at its tail; a forked one's tail and heads each with theirs. Returns the guides snapped to
// (lines [x1, y1, x2, y2], drawing units).
// (`free`: no snapping, no guides: Shift held)
export function moveHandNodes(graph, ks, k, to, scale, start = handStart(graph, ks), { free = false } = {}) {
  const { nodes, edges } = graph;
  const moving = new Set(ks);
  const others = start.anchors.filter((_, j) => !moving.has(j));
  let [x, y] = to;
  const guides = [];
  const near = (v, w) => !free && Math.abs(v - w) * scale < SNAP_PX;
  const sameX = others.filter((p) => near(p[0], x)).sort((p, q) => Math.abs(p[0] - x) - Math.abs(q[0] - x))[0];
  const sameY = others.filter((p) => near(p[1], y)).sort((p, q) => Math.abs(p[1] - y) - Math.abs(q[1] - y))[0];
  if (sameX) x = sameX[0];
  if (sameY) y = sameY[1];
  // (each guide through every molecule on that line already, not only the one snapped to)
  const on = (k, v) => [...others.filter((p) => Math.abs(p[k] - v) * scale < 1.5), [x, y]];
  if (sameX) {
    const column = on(0, x).map((p) => p[1]);
    guides.push([x, Math.min(...column) - 1, x, Math.max(...column) + 1]);
  }
  if (sameY) {
    const row = on(1, y).map((p) => p[0]);
    guides.push([Math.min(...row) - 1, y, Math.max(...row) + 1, y]);
  }
  const [dx, dy] = [x - start.anchors[k][0], y - start.anchors[k][1]];
  for (const j of moving) {
    const [ax, ay] = nodes[j].anchor();
    nodes[j].move(start.anchors[j][0] + dx - ax, start.anchors[j][1] + dy - ay);
  }
  const now = nodes.map((node) => node.anchor());
  const delta = (j) => [now[j][0] - start.anchors[j][0], now[j][1] - start.anchors[j][1]];
  const shift = (p, [ex, ey]) => [p[0] + ex, p[1] + ey];
  for (const [a, drawn] of start.arrows) {
    // (from as it was drawn, each time: snapped and pulled away again, as drawn again)
    Object.assign(a, { x1: drawn.x1, y1: drawn.y1, x2: drawn.x2, y2: drawn.y2 });
    if (drawn.bend === undefined) delete a.bend;
    else a.bend = drawn.bend;
    if (drawn.branches) a.branches = drawn.branches.map((p) => [...p]);
    if (drawn.tails) a.tails = drawn.tails.map((p) => [...p]);
    for (const key of ['fork', 'join']) {
      if (drawn[key]) a[key] = [...drawn[key]];
      else delete a[key];
    }
    const own = edges.filter((e) => e.arrow.object === a);
    if (!own.length) continue;
    // (a bent forked or merging one, in a cycle: its own tail and head as a bent arrow's, below, its other ends aimed off
    // its arc after)
    const path = isJunction(a) && a.bend ? own.find((e) => (e.tail ?? 0) === 0 && (e.branch ?? 0) === 0) : null;
    if (isJunction(a)) {
      // (forked or merging: all its molecules moved together, it with them as it is; else aimed afresh from its
      // molecules' middles, straight (aimJunction); where it forks or joins, set by hand, turned and stretched as the
      // line from its reactants' middle to its products' is)
      const ends = new Set(own.flatMap((e) => [e.from, e.to]));
      if ([...ends].every((j) => moving.has(j))) {
        const move = (p) => shift(p, [dx, dy]);
        [[a.x1, a.y1], [a.x2, a.y2]] = [move([a.x1, a.y1]), move([a.x2, a.y2])];
        for (const key of ['branches', 'tails']) if (a[key]) a[key] = a[key].map(move);
        for (const key of ['fork', 'join']) if (a[key]) a[key] = move(a[key]);
        continue;
      }
      const middleAt = (list, which) => {
        const ks = [...new Set(own.map((e) => e[which]))];
        return [ks.reduce((s, j) => s + list[j][0], 0) / ks.length, ks.reduce((s, j) => s + list[j][1], 0) / ks.length];
      };
      const [T0, H0, T1, H1] = [middleAt(start.anchors, 'from'), middleAt(start.anchors, 'to'), middleAt(now, 'from'), middleAt(now, 'to')];
      const [v0, v1] = [[H0[0] - T0[0], H0[1] - T0[1]], [H1[0] - T1[0], H1[1] - T1[1]]];
      const l0 = Math.hypot(...v0);
      const similar = (p) => {
        if (l0 < 1e-6) return shift(p, [T1[0] - T0[0], T1[1] - T0[1]]);
        // (as a complex number: (p - T0) · v1 / v0, from T1)
        const r = [p[0] - T0[0], p[1] - T0[1]];
        const q = [(v1[0] * v0[0] + v1[1] * v0[1]) / (l0 * l0), (v1[1] * v0[0] - v1[0] * v0[1]) / (l0 * l0)];
        return [T1[0] + r[0] * q[0] - r[1] * q[1], T1[1] + r[0] * q[1] + r[1] * q[0]];
      };
      // (only what it brings in or takes out moved: its path as it was, those ends aimed again off it)
      if (path && !moving.has(path.from) && !moving.has(path.to)) {
        aimJunction(graph, path.arrow, { onCircle: true, keepHand: true });
        continue;
      }
      if (!path) {
        for (const key of ['fork', 'join']) if (a[key]) a[key] = similar(a[key]);
        aimJunction(graph, own[0].arrow, { keepHand: true });
        continue;
      }
    }
    const e = path ?? own[0];
    const [A, B, A2, B2] = [start.anchors[e.from], start.anchors[e.to], now[e.from], now[e.to]];
    const length = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const length2 = Math.hypot(B2[0] - A2[0], B2[1] - A2[1]);
    const chord = [drawn.x2 - drawn.x1, drawn.y2 - drawn.y1];
    const along = length > 1e-6 && Math.hypot(...chord) > 1e-6
      ? ((B[0] - A[0]) * chord[0] + (B[1] - A[1]) * chord[1]) / (length * Math.hypot(...chord)) : 0;
    if (along < Math.cos(Math.PI / 4) || length2 < 1e-6) {
      // (not drawn along its edge: with the molecule at its tail)
      [a.x1, a.y1] = shift([a.x1, a.y1], delta(e.from));
      [a.x2, a.y2] = shift([a.x2, a.y2], delta(e.from));
    } else {
      // (each end as far from where its edge leaves its molecule's box, along the edge and beside it, as it was:
      // the gaps to the molecules kept, the arrow longer or shorter between them, turned with the edge)
      const u = [(B[0] - A[0]) / length, (B[1] - A[1]) / length];
      const u2 = [(B2[0] - A2[0]) / length2, (B2[1] - A2[1]) / length2];
      const [leave, reach] = [edgeOf(nodes[e.from], B2), edgeOf(nodes[e.to], A2)];
      // (the only arrow between its two molecules: on the line between their middles, whatever moved them off it
      // before, a side lined up by its plus, a molecule moved with the select tool; several between the same two,
      // A → B and B → A drawn apart, each as far beside it as it was)
      const alone = edges.filter((x) => (x.from === e.from && x.to === e.to) || (x.from === e.to && x.to === e.from)).length === 1;
      const keep = (point, from, to) => {
        const [rx, ry] = [point[0] - from[0], point[1] - from[1]];
        const [t, s] = [rx * u[0] + ry * u[1], alone ? 0 : rx * -u[1] + ry * u[0]];
        return [to[0] + u2[0] * t - u2[1] * s, to[1] + u2[1] * t + u2[0] * s];
      };
      let [p, q] = [keep([a.x1, a.y1], drawn.ends[0], leave), keep([a.x2, a.y2], drawn.ends[1], reach)];
      // (the molecules so near that nothing is left of it: a short one between them)
      if ((q[0] - p[0]) * u2[0] + (q[1] - p[1]) * u2[1] < 0.6) {
        const mid = [(leave[0] + reach[0]) / 2, (leave[1] + reach[1]) / 2];
        [p, q] = [[mid[0] - u2[0] * 0.3, mid[1] - u2[1] * 0.3], [mid[0] + u2[0] * 0.3, mid[1] + u2[1] * 0.3]];
      }
      // (each end out of its molecule's box, back along the edge; a bent one bent so that its arc keeps out of every
      // molecule's box: as drawn if it does, else flatter, straight, or the other way round)
      const boxes = nodes.map((node) => node.box());
      const inside = ([px, py], b, pad = 0) => px > b.minX - pad && px < b.maxX + pad && py > b.minY - pad && py < b.maxY + pad;
      const clear = (point, j, way) => {
        let at = point;
        for (let i = 0; i < 80 && inside(at, boxes[j], 0.15); i++) at = [at[0] + way[0] * 0.1, at[1] + way[1] * 0.1];
        return at;
      };
      p = clear(p, e.from, u2);
      q = clear(q, e.to, [-u2[0], -u2[1]]);
      [a.x1, a.y1] = p;
      [a.x2, a.y2] = q;
      if (a.bend) {
        const hits = (bend) => {
          const arc = arrowBend({ x1: p[0], y1: p[1], x2: q[0], y2: q[1], bend });
          if (!arc) return 0;
          let n = 0;
          for (let i = 1; i < 10; i++) {
            const at = arc.map((arc.length * i) / 10, 0);
            if (boxes.some((b) => inside(at, b))) n += 1;
          }
          return n;
        };
        const tries = [a.bend, a.bend * 0.5, 0, -a.bend * 0.5, -a.bend];
        const best = tries.find((b) => hits(b) === 0) ?? tries.reduce((x, b) => (hits(b) < hits(x) ? b : x), tries[0]);
        if (Math.abs(best) < 1e-3) delete a.bend;
        else a.bend = best;
      }
    }
    // (its two molecules level, or one under the other, not both moved: straight between them while they are)
    const whole = moving.has(e.from) && moving.has(e.to);
    if (!whole && (Math.abs(A2[1] - B2[1]) < 1e-6 || Math.abs(A2[0] - B2[0]) < 1e-6)) {
      const [p, q] = [edgeOf(nodes[e.from], B2), edgeOf(nodes[e.to], A2)];
      Object.assign(a, { x1: p[0], y1: p[1], x2: q[0], y2: q[1] });
      delete a.bend;
    }
    if (path) aimJunction(graph, path.arrow, { onCircle: true, keepHand: true });
  }
  return guides;
}
