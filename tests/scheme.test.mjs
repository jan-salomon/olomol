// A reaction scheme as a directed graph (arrange/scheme.js, embed/scheme.js): which places are alike, each arrow's
// label (an equilibrium's way in and out, the reagents on it), one string for the whole scheme; and a reaction's
// sides read from it (arrange/scheme.js reactionSides: a forked arrow's every head, A + B both reactants)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { addArrow, addAtom, addBond, addPlus, addText, emptyDoc } from '../src/model/doc.js';
import { schemeOf } from '../src/embed/scheme.js';
import { reactionSides } from '../src/arrange/scheme.js';

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();

// a small molecule at x, y: C–X, X an element (each its own SMILES); its atom ids
function molecule(doc, x, y, el = 'O') {
  const atoms = [addAtom(doc, x, y), addAtom(doc, x + 1.3, y + 0.75, el)];
  addBond(doc, atoms[0].id, atoms[1].id, 1);
  return atoms.map((a) => a.id);
}
const classOf = (scheme, atoms) => scheme.nodes.find((n) => n.atoms.includes(atoms[0])).class;

// glycolysis's aldolase step as in the textbook: F (top) forks to two products (below, left and right), an
// equilibrium (triose isomerase) between them; `more`: GAP goes on, one way, to another molecule below it
function aldolase({ more = false } = {}) {
  const doc = emptyDoc();
  const f = molecule(doc, 0, 0, 'P');
  const gap = molecule(doc, -0.5, 8, 'O');
  const dhap = molecule(doc, 8, 8, 'S');
  const fork = addArrow(doc, 0.6, 2, 0.6, 6.5);
  fork.branches = [[7.5, 7.5]];
  const eq = addArrow(doc, 2.5, 8.4, 7, 8.4, 'equilibrium');
  addText(doc, 4.7, 9.5, 'triosephosphate isomerase', { arrow: eq.id, slot: 'below' });
  let bpg = null;
  if (more) {
    bpg = molecule(doc, -0.5, 15, 'N');
    addArrow(doc, 0.2, 10, 0.2, 14);
  }
  return { doc, f, gap, dhap, bpg };
}

test('the aldolase\'s two products are alike while only an equilibrium joins them, not once one goes on (blanks: them)', () => {
  const plain = aldolase();
  const s1 = schemeOf(plain.doc, RDKit, { blanks: [...plain.gap, ...plain.dhap] });
  assert.equal(s1.nodes.length, 3);
  assert.equal(classOf(s1, plain.gap), classOf(s1, plain.dhap), 'either product at either head');
  assert.notEqual(classOf(s1, plain.f), classOf(s1, plain.gap));
  const longer = aldolase({ more: true });
  const s2 = schemeOf(longer.doc, RDKit, { blanks: [...longer.gap, ...longer.dhap] });
  assert.notEqual(classOf(s2, longer.gap), classOf(s2, longer.dhap), 'GAP\'s place goes on to 1,3-BPG: no longer alike');
  // (an equilibrium is two edges, one each way; the fork two, one to each head)
  assert.equal(s1.edges.filter((e) => e.kind === 'equilibrium').length, 2);
  assert.equal(s1.edges.filter((e) => e.kind === 'reaction').length, 2);
});

test('an equilibrium with something leaving one way is not the same both ways; one with only a name on it is', () => {
  const make = (leaving) => {
    const doc = emptyDoc();
    const top = molecule(doc, 0, 0, 'P');
    const bottom = molecule(doc, 0, 8, 'S');
    const eq = addArrow(doc, 0.6, 2, 0.6, 6.5, 'equilibrium');
    if (leaving) {
      const pph3 = molecule(doc, 2, 4, 'Cl');
      for (const id of pph3) Object.assign(doc.atoms.get(id), { arrow: eq.id, arrowSlot: 'below-out' });
    }
    return { scheme: schemeOf(doc, RDKit, { blanks: [...top, ...bottom] }), top, bottom };
  };
  const out = make(true);
  assert.notEqual(classOf(out.scheme, out.top), classOf(out.scheme, out.bottom));
  const forward = out.scheme.edges.find((e) => !e.back);
  const back = out.scheme.edges.find((e) => e.back);
  assert.deepEqual([forward.out.length, forward.in.length, back.out.length, back.in.length], [1, 0, 0, 1], 'leaving one way, coming in the other');
  const plain = make(false);
  assert.equal(classOf(plain.scheme, plain.top), classOf(plain.scheme, plain.bottom));
});

test('two arrows from ethanal with different reagents make different places; with the same, alike', () => {
  const make = (a, b) => {
    const doc = emptyDoc();
    molecule(doc, 0, 0, 'O');
    const p = molecule(doc, 8, -4, 'S');
    const q = molecule(doc, 8, 4, 'Cl');
    const one = addArrow(doc, 3, 0, 7.5, -3.5);
    const two = addArrow(doc, 3, 1, 7.5, 4.2);
    addText(doc, 5, -2.5, a, { arrow: one.id, slot: 'above' });
    addText(doc, 5, 3.5, b, { arrow: two.id, slot: 'above' });
    const scheme = schemeOf(doc, RDKit, { blanks: [...p, ...q] });
    return classOf(scheme, p) === classOf(scheme, q);
  };
  assert.equal(make('MeMgBr', 'NaBH4'), false);
  assert.equal(make('NaBH₄', 'NaBH4'), true, 'the same reagent written with a subscript or without');
});

test('one string for the whole scheme: the same moved about or with its arrows drawn in another order', () => {
  const draw = (dx, order) => {
    const doc = emptyDoc();
    const ms = [[0, 'O'], [6, 'S'], [12, 'Cl']].map(([x, el]) => molecule(doc, x + dx, 0, el));
    const arrows = [[3, 5.5], [9, 11.5]];
    for (const k of order) addArrow(doc, arrows[k][0] + dx, 0.4, arrows[k][1] + dx, 0.4);
    return { scheme: schemeOf(doc, RDKit), ms };
  };
  const a = draw(0, [0, 1]).scheme.canonical;
  assert.ok(a);
  assert.equal(draw(5, [1, 0]).scheme.canonical, a);
  // (the other way round, C → B → A: another scheme)
  const doc = emptyDoc();
  [[0, 'Cl'], [6, 'S'], [12, 'O']].forEach(([x, el]) => molecule(doc, x, 0, el));
  addArrow(doc, 3, 0.4, 5.5, 0.4);
  addArrow(doc, 9, 0.4, 11.5, 0.4);
  assert.notEqual(schemeOf(doc, RDKit).canonical, a);
});

test('a reaction\'s sides from the graph: a forked arrow\'s every head its products, A + B both reactants, retro turned round', () => {
  const doc = emptyDoc();
  const a = molecule(doc, 0, 0, 'O');
  addPlus(doc, 3.6, 0.4);
  const b = molecule(doc, 4.5, 0, 'S');
  const arrow = addArrow(doc, 7.5, 0.4, 10.5, 0.4);
  arrow.branches = [[9.5, -3.5]]; // (a second head going up, short of the first along the arrow)
  const p1 = molecule(doc, 11.5, 0, 'Cl');
  const p2 = molecule(doc, 9, -5.5, 'N');
  const sides = reactionSides(doc, null);
  const has = (list, ids) => ids.every((id) => list.includes(id));
  assert.ok(has(sides.reactants, [...a, ...b]), 'A + B');
  assert.ok(has(sides.products, [...p1, ...p2]), 'both heads');
  arrow.kind = 'retro';
  const retro = reactionSides(doc, null);
  assert.ok(has(retro.products, [...a, ...b]) && has(retro.reactants, [...p1, ...p2]));
});

test('no free molecule (nothing drawn, text → arrow → text, a reagent alone on an arrow): an empty scheme, no error', () => {
  assert.deepEqual(schemeOf(emptyDoc(), RDKit), { nodes: [], edges: [], canonical: '' });
  const named = emptyDoc();
  addText(named, 0, 0, 'glucose');
  addArrow(named, 2, 0, 5, 0);
  addText(named, 6, 0, 'fructose');
  assert.deepEqual(schemeOf(named, RDKit).nodes.map((n) => n.names), [['glucose'], ['fructose']]);
  const onArrow = emptyDoc();
  const arrow = addArrow(onArrow, 0, 0, 4, 0);
  for (const id of molecule(onArrow, 2, 1)) onArrow.atoms.get(id).arrow = arrow.id;
  assert.deepEqual(schemeOf(onArrow, RDKit).nodes, []);
});
