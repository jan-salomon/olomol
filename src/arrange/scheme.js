// A reaction scheme as a directed graph, for what it means rather than how it lies: the molecules (or a side, A + B;
// or a name written for a molecule) are the nodes, each reaction arrow an edge from the node at its tail to the one at
// each of its heads, read as Align → Reaction network reads them (cycle.js graphOf: a bent arrow along its arc, a
// forked one to every head, a row's last arrow on to the next row). Each edge has what is on its arrow:
//   kind:   'reaction' (forward; and retro, ⇒, turned round: the precursors point to the target), 'multistep',
//           'equilibrium', 'resonance', 'same' (=), 'failed' (crossed: doesn't go);
//   agents: molecules on the arrow (over or under it: reagents, a catalyst), as lists of atom ids;
//   in:     what comes in on a side arc's way in (NADH, H₂O in) or is written with a plus (+ H₂O);
//   out:    what leaves on a side arc's way out (NAD⁺) or is written with a minus (− H₂O);
//   texts:  text on it (conditions, an enzyme's name), by id, and texts coming in or going out as above;
//   lean:   an equilibrium's lean ('forward', 'back': the way it lies), none.
// An equilibrium, a resonance arrow and = are two edges, one each way; the one against the drawn arrow (`back`) has
// its in and out swapped and its lean turned, so an equilibrium with PPh3 leaving one way is not the same both ways,
// one with only an enzyme's name on it is. `ends`: each arrow's own tail and heads, as drawn (Map arrow id -> { tail,
// heads: node indices }); a retro arrow's tail is its target.
import { buildScene } from '../render/scene.js';
import { itemsOf } from './items.js';
import { graphOf } from './cycle.js';
import { fragments } from '../model/graph.js';
import { REACTION_ARROWS } from '../io/lost.js';

const REVERSIBLE = { equilibrium: 'equilibrium', resonance: 'resonance', same: 'same' };
const ONE_WAY = { forward: 'reaction', retro: 'reaction', multistep: 'multistep', failed: 'failed' };

// What rides on an arrow item (attachRiders: molecules and texts on it), sorted into agents, in and out
function ridersOf(doc, arrowItem) {
  const agents = [];
  const into = [];
  const out = [];
  const texts = [];
  const textsIn = [];
  const textsOut = [];
  for (const rider of arrowItem.riders ?? []) {
    const object = rider.kind === 'text' ? rider.object : doc.atoms.get(rider.atomIds[0]);
    const slot = (rider.kind === 'text' ? object.slot : object.arrowSlot) ?? 'above';
    const way = /-out$/.test(slot) || object.arrowSign === '−' ? 'out' : /-in$/.test(slot) || object.arrowSign === '+' ? 'in' : 'on';
    if (rider.kind === 'text') (way === 'out' ? textsOut : way === 'in' ? textsIn : texts).push(object.id);
    else if (rider.kind === 'molecule') (way === 'out' ? out : way === 'in' ? into : agents).push(rider.atomIds);
  }
  return { agents, in: into, out, texts, textsIn, textsOut };
}

// The scheme of the drawing (or of its objects `ids`): { nodes: [{ atoms, texts, molecules: [atom id lists] }],
// edges: [{ arrow, kind, drawn (the arrow's own kind), from, to, branch, back, agents, in, out, texts, textsIn,
// textsOut, lean }], ends }; no reaction arrow joining two nodes: no edges
export function schemeGraph(doc, { ids = null, scene = buildScene(doc) } = {}) {
  const all = ids ? new Set(ids) : new Set([...doc.atoms.keys(), ...doc.bonds.keys(), ...doc.arrows.keys(), ...doc.pluses.keys(), ...doc.texts.keys()]);
  const items = itemsOf(doc, scene, all);
  const graph = graphOf(doc, items);
  if (!graph) return { nodes: [], edges: [], ends: new Map() };
  const nodes = graph.nodes.map((node) => ({
    atoms: node.molecules.flatMap((m) => m.atomIds ?? []),
    texts: node.molecules.filter((m) => m.kind === 'text').map((m) => m.object.id),
    molecules: node.molecules.filter((m) => m.atomIds?.length).map((m) => m.atomIds),
  }));
  const edges = [];
  const ends = new Map();
  for (const e of graph.edges) {
    const arrow = e.arrow.object;
    const drawn = arrow.kind ?? 'forward';
    if (!ends.has(arrow.id)) ends.set(arrow.id, { tail: e.from, heads: [] });
    ends.get(arrow.id).heads.push(e.to);
    const on = ridersOf(doc, e.arrow);
    const base = { arrow: arrow.id, drawn, branch: e.branch ?? 0 };
    if (REVERSIBLE[drawn]) {
      const lean = arrow.lean ?? null;
      edges.push({ ...base, kind: REVERSIBLE[drawn], from: e.from, to: e.to, back: false, ...on, lean });
      edges.push({ ...base, kind: REVERSIBLE[drawn], from: e.to, to: e.from, back: true, ...on, in: on.out, out: on.in, textsIn: on.textsOut, textsOut: on.textsIn, lean: lean === 'forward' ? 'back' : lean === 'back' ? 'forward' : null });
    } else {
      // (a retro arrow, target ⇒ precursors: turned round, the precursors pointing to their target)
      const [from, to] = drawn === 'retro' ? [e.to, e.from] : [e.from, e.to];
      edges.push({ ...base, kind: ONE_WAY[drawn] ?? drawn, from, to, back: false, ...on, lean: null });
    }
  }
  return { nodes, edges, ends };
}

// The molecules of the one reaction among these objects (oneReaction), by side: { reactants, agents, products },
// each a list of atom ids (a molecule as drawn, a complex with its dative bonds whole). Those on the arrow are its
// agents; the rest by the scheme's graph (schemeGraph): the node at the arrow's tail its reactants (A + B, a
// side, both), the nodes at its heads its products (a forked arrow's every head); a molecule neither is at, before or
// after the arrow along it. A retrosynthesis, target ⇒ precursors, the other way round.
export function reactionSides(doc, ids) {
  const kept = (id) => !ids || ids.includes(id);
  const arrow = [...doc.arrows.values()].find((a) => kept(a.id) && REACTION_ARROWS.includes(a.kind));
  const length = Math.hypot(arrow.x2 - arrow.x1, arrow.y2 - arrow.y1) || 1;
  const [ux, uy] = [(arrow.x2 - arrow.x1) / length, (arrow.y2 - arrow.y1) / length];
  const retro = arrow.kind === 'retro';
  // (where its ends are, by the graph; unread, none: by where the molecules stand)
  let tail = new Set();
  let heads = new Set();
  try {
    const scheme = schemeGraph(doc, { ids });
    const ends = scheme.ends.get(arrow.id);
    if (ends) {
      tail = new Set(scheme.nodes[ends.tail].atoms);
      heads = new Set(ends.heads.flatMap((k) => scheme.nodes[k].atoms));
    }
  } catch {
    // (as drawn, by where they stand)
  }
  const sides = { reactants: [], agents: [], products: [] };
  for (const members of fragments(doc)) {
    const atoms = members.filter(kept).map((id) => doc.atoms.get(id));
    if (!atoms.length) continue;
    let where;
    if (atoms.some((a) => a.arrow === arrow.id)) where = 'agents';
    else if (atoms.some((a) => tail.has(a.id))) where = retro ? 'products' : 'reactants';
    else if (atoms.some((a) => heads.has(a.id))) where = retro ? 'reactants' : 'products';
    else {
      const [cx, cy] = ['x', 'y'].map((key) => (Math.min(...atoms.map((a) => a[key])) + Math.max(...atoms.map((a) => a[key]))) / 2);
      const along = (cx - arrow.x1) * ux + (cy - arrow.y1) * uy;
      where = along >= 0 && along <= length ? 'agents' : (along < 0) !== retro ? 'reactants' : 'products';
    }
    sides[where].push(...atoms.map((a) => a.id));
  }
  return sides;
}
