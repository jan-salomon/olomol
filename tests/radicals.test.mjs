// Unpaired electrons as the electron count gives them (chem/valence.js): an odd electron left by a hand-set H
// count, a lone atom with H 0 as its Lewis symbol; set by hand, they win; the radical tool's on and off; what a
// molfile says of them, written and read; RDKit's count where they should agree.
// Run: npm test
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { electronsOf, radicalAsAuto, radicalCodeOf, settleRadical, toggleRadical } from '../src/chem/valence.js';
import { readMolfile, writeMolfile } from '../src/io/molfile.js';
import { addAtom, addBond, bondsByAtom, emptyDoc } from '../src/model/doc.js';

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();

// one atom on its own: [hydrogens, lone pairs, unpaired]
function lone(el, extra = {}) {
  const doc = emptyDoc();
  const atom = addAtom(doc, 0, 0, el, extra);
  const e = electronsOf(atom, []);
  return [e.hydrogens, e.lonePairs, e.unpaired, e.error];
}

test('a lone atom with H 0 is its Lewis symbol: singly on four sides before paired', () => {
  assert.deepEqual(lone('H', { hCount: 0 }).slice(0, 3), [0, 0, 1]);
  assert.deepEqual(lone('Na', { hCount: 0 }).slice(0, 3), [0, 0, 1]);
  assert.deepEqual(lone('Mg', { hCount: 0 }).slice(0, 3), [0, 0, 2]);
  assert.deepEqual(lone('B', { hCount: 0 }).slice(0, 3), [0, 0, 3]);
  assert.deepEqual(lone('C', { hCount: 0 }).slice(0, 3), [0, 0, 4]);
  assert.deepEqual(lone('N', { hCount: 0 }).slice(0, 3), [0, 1, 3]);
  assert.deepEqual(lone('O', { hCount: 0 }).slice(0, 3), [0, 2, 2]);
  assert.deepEqual(lone('Cl', { hCount: 0 }).slice(0, 3), [0, 3, 1]);
  assert.deepEqual(lone('Ne', { hCount: 0 }).slice(0, 3), [0, 4, 0]);
  // ions: O⁻ one unpaired, Cl⁻ and Na⁺ none
  assert.deepEqual(lone('O', { hCount: 0, charge: -1 }).slice(0, 3), [0, 3, 1]);
  assert.deepEqual(lone('Cl', { hCount: 0, charge: -1 }).slice(0, 3), [0, 4, 0]);
  assert.deepEqual(lone('Na', { hCount: 0, charge: 1 }).slice(0, 3), [0, 0, 0]);
});

test('an odd electron left by a hand-set H count is unpaired; an even number more, a carbene\'s pair, together', () => {
  assert.deepEqual(lone('N', { hCount: 2 }).slice(0, 3), [2, 1, 1]); // ·NH₂
  assert.deepEqual(lone('C', { hCount: 3 }).slice(0, 3), [3, 0, 1]); // ·CH₃
  assert.deepEqual(lone('O', { hCount: 1 }).slice(0, 3), [1, 2, 1]); // ·OH
  // (CH₂, NH: the pair the missing H leave drawn together, ••, as a singlet carbene's; counted as two electrons)
  const carbene = emptyDoc();
  const ch2 = addAtom(carbene, 0, 0, 'C', { hCount: 2 });
  assert.deepEqual([electronsOf(ch2, []).radicalCode, electronsOf(ch2, []).lonePairs], [1, 0]);
  const nh = addAtom(carbene, 2, 0, 'N', { hCount: 1 });
  assert.deepEqual([electronsOf(nh, []).radicalCode, electronsOf(nh, []).lonePairs], [1, 1]);
  // CCl₂: a C with two bonds and H 0
  const [c, x, y] = [addAtom(carbene, 0, 2, 'C', { hCount: 0 }), addAtom(carbene, 1, 2, 'Cl'), addAtom(carbene, -1, 2, 'Cl')];
  addBond(carbene, c.id, x.id);
  addBond(carbene, c.id, y.id);
  assert.equal(electronsOf(c, bondsByAtom(carbene).get(c.id)).radicalCode, 1);
  // an even number the valence leaves anyway: none (S with two bonds and H 0)
  const s = emptyDoc();
  const [sulfur, m1, m2] = [addAtom(s, 0, 0, 'S', { hCount: 0 }), addAtom(s, 1, 0, 'C'), addAtom(s, -1, 0, 'C')];
  addBond(s, sulfur.id, m1.id);
  addBond(s, sulfur.id, m2.id);
  assert.equal(electronsOf(sulfur, bondsByAtom(s).get(sulfur.id)).radicalCode, undefined);
});

test('automatic hydrogens leave no electron unpaired; nor does an atom with no valence of its own (2 Na + Cl₂)', () => {
  for (const el of ['C', 'N', 'O', 'Cl', 'S', 'P', 'B']) assert.equal(lone(el)[2], 0, el);
  for (const el of ['Na', 'K', 'Al', 'Mg', 'Sb', 'Bi', 'Xe']) assert.equal(lone(el)[2], 0, el);
  assert.equal(lone('C', { charge: 1 })[2], 0);
  assert.equal(lone('N', { charge: -1 })[2], 0);
});

test('a radical set by hand wins; one that leaves an odd electron is an error', () => {
  assert.deepEqual(lone('O', { hCount: 0, radical: 1 }).slice(0, 3), [0, 2, 2]); // singlet: •• and two pairs
  assert.deepEqual(lone('C', { hCount: 2, radical: 3 }).slice(0, 3), [2, 0, 2]); // triplet CH₂
  assert.deepEqual(lone('C', { radical: 2 }).slice(0, 3), [3, 0, 1]); // auto H with a radical set: ·CH₃, as before
  assert.match(lone('C', { hCount: 2, radical: 2 })[3], /odd electron/);
});

test('in a molecule: the bond drawn to a radical uses its electron (·CH₃ + bond → CH₃–)', () => {
  const doc = emptyDoc();
  const c = addAtom(doc, 0, 0, 'C', { hCount: 3 });
  const o = addAtom(doc, 1, 0, 'O', { hCount: 0 });
  assert.equal(electronsOf(c, []).unpaired, 1);
  addBond(doc, c.id, o.id);
  const byAtom = bondsByAtom(doc);
  assert.equal(electronsOf(c, byAtom.get(c.id)).unpaired, 0);
  assert.equal(electronsOf(o, byAtom.get(o.id)).unpaired, 1); // methoxyl CH₃O·
  assert.equal(radicalCodeOf(o, byAtom.get(o.id)), 2);
  // a transition state's partial bond: nothing implied
  const ts = emptyDoc();
  const a = addAtom(ts, 0, 0, 'C', { hCount: 3 });
  const b = addAtom(ts, 1, 0, 'O', { hCount: 1, charge: -1 });
  addBond(ts, a.id, b.id, 1, { kind: 'partial' });
  assert.equal(electronsOf(a, bondsByAtom(ts).get(a.id)).implied, undefined);
});

test('the radical tool: one H fewer, then back; without an H, a lone pair split; nothing to do said', () => {
  const doc = emptyDoc();
  const c = addAtom(doc, 0, 0, 'C');
  assert.ok(toggleRadical(doc, c.id, []));
  assert.equal(c.hCount, 3);
  assert.equal(electronsOf(c, []).unpaired, 1);
  assert.ok(toggleRadical(doc, c.id, []));
  assert.equal(c.hCount, null);
  assert.equal(electronsOf(c, []).unpaired, 0);
  // the O of a C=O: no H, a lone pair as two unpaired electrons, then back
  const d = emptyDoc();
  const k = addAtom(d, 0, 0, 'C');
  const o = addAtom(d, 1, 0, 'O');
  addBond(d, k.id, o.id, 2);
  const bonds = bondsByAtom(d).get(o.id);
  assert.ok(toggleRadical(d, o.id, bonds));
  assert.deepEqual([o.radical, electronsOf(o, bonds).unpaired, electronsOf(o, bonds).lonePairs], [3, 2, 1]);
  assert.ok(toggleRadical(d, o.id, bonds));
  assert.deepEqual([o.radical, o.hCount, electronsOf(o, bonds).unpaired], [0, null, 0]);
  // a lone Cl with H 0 (·Cl): back to HCl; Ne with H 0: a pair split; a C of CO₂: nothing
  const cl = emptyDoc();
  const x = addAtom(cl, 0, 0, 'Cl', { hCount: 0 });
  assert.ok(toggleRadical(cl, x.id, []));
  assert.equal(x.hCount, null);
  const co2 = emptyDoc();
  const [o1, c2, o2] = [addAtom(co2, 0, 0, 'O'), addAtom(co2, 1, 0, 'C'), addAtom(co2, 2, 0, 'O')];
  addBond(co2, o1.id, c2.id, 2);
  addBond(co2, c2.id, o2.id, 2);
  assert.equal(toggleRadical(co2, c2.id, bondsByAtom(co2).get(c2.id)), false);
});

test('a radical set by hand that is what the count gives counts as auto; one that isn\'t, not', () => {
  assert.ok(radicalAsAuto({ el: 'C', charge: 0, hCount: 3, radical: 2 }, []));
  assert.ok(radicalAsAuto({ el: 'O', charge: 0, hCount: 0, radical: 3 }, []));
  assert.ok(!radicalAsAuto({ el: 'C', charge: 0, hCount: null, radical: 2 }, [])); // auto would be CH₄
  assert.ok(!radicalAsAuto({ el: 'C', charge: 0, hCount: 2, radical: 3 }, [])); // triplet CH₂: auto is singlet
  assert.ok(radicalAsAuto({ el: 'C', charge: 0, hCount: 2, radical: 1 }, [])); // •• on CH₂: what the count gives
  assert.ok(!radicalAsAuto({ el: 'O', charge: 0, hCount: 0, radical: 1 }, [])); // a singlet O atom: kept
});

test('molfiles: an implied radical written as M  RAD; RDKit reads what is drawn; [CH3] read back as auto', () => {
  const doc = emptyDoc();
  addAtom(doc, 0, 0, 'C', { hCount: 3 });
  addAtom(doc, 2, 0, 'Cl', { hCount: 0 });
  addAtom(doc, 4, 0, 'O', { hCount: 0 });
  addAtom(doc, 6, 0, 'N', { hCount: 2 });
  const molfile = writeMolfile(doc).molfile;
  assert.match(molfile, /M {2}RAD {2}4 {3}1 {3}2 {3}2 {3}2 {3}3 {3}3 {3}4 {3}2/);
  const mol = RDKit.get_mol(molfile, JSON.stringify({ removeHs: false }));
  const { molecules: [m] } = JSON.parse(mol.get_json());
  mol.delete();
  assert.deepEqual(m.atoms.map((a) => a.nRad ?? 0), [1, 1, 2, 1]);
  const back = readMolfile(molfile).doc;
  for (const atom of back.atoms.values()) assert.equal(atom.radical, 0, atom.el);
  assert.deepEqual([...back.atoms.values()].map((a) => electronsOf(a, []).unpaired), [1, 1, 2, 1]);
});

// (not on every count: a C with one bond and no H, drawn one unpaired and a pair, RDKit reads with three unpaired,
// its valence field outweighing M  RAD; no molfile says the first)
test('RDKit agrees on the radicals of these SMILES, odd counts and lone atoms', () => {
  // ([CH2]: olomol pairs a hand-set CH₂'s electrons, RDKit's file says triplet: read with its radical set, kept)
  for (const smiles of ['[CH3]', '[NH2]', '[OH]', '[Cl]', '[Br]', '[O]', '[N]', '[C]', '[Na]', '[H]', '[CH2]C', 'C[O]', '[O-]', 'C[N]C', '[CH2]']) {
    const mol = RDKit.get_mol(smiles);
    const molfile = mol.get_molblock();
    const { molecules: [m] } = JSON.parse(mol.get_json());
    mol.delete();
    const { doc, atomIds } = readMolfile(molfile);
    const byAtom = bondsByAtom(doc);
    const ours = atomIds.map((id) => electronsOf(doc.atoms.get(id), byAtom.get(id)).unpaired);
    assert.deepEqual(ours, m.atoms.map((a) => a.nRad ?? 0), smiles);
  }
});

test('one way to keep a radical: set by hand on automatic hydrogens, kept as the H count (a bond then uses it)', () => {
  const doc = emptyDoc();
  const c = addAtom(doc, 0, 0, 'C', { radical: 2 });
  settleRadical(c, []);
  assert.deepEqual([c.hCount, c.radical, electronsOf(c, []).unpaired], [3, 0, 1]);
  const o = addAtom(doc, 1, 0, 'O');
  addBond(doc, c.id, o.id);
  assert.equal(electronsOf(c, bondsByAtom(doc).get(c.id)).unpaired, 0);
  // a triplet CH₂ stays as set; so does a singlet O atom
  const t = { el: 'C', charge: 0, hCount: null, radical: 3 };
  settleRadical(t, []);
  assert.deepEqual([t.hCount, t.radical], [null, 3]);
});

test('the radical tool on a selection: all on, or all off; a lone atom made a Lewis symbol shows its lone pairs', () => {
  const doc = emptyDoc();
  const [a, b] = [addAtom(doc, 0, 0, 'C'), addAtom(doc, 2, 0, 'C', { hCount: 3 })];
  assert.equal(toggleRadical(doc, b.id, [], 'on'), false); // already one: left
  assert.ok(toggleRadical(doc, a.id, [], 'on'));
  assert.deepEqual([a.hCount, b.hCount], [3, 3]);
  assert.ok(toggleRadical(doc, a.id, [], 'off'));
  assert.equal(toggleRadical(doc, a.id, [], 'off'), false);
  // HCl, its Cl alone: ·Cl with its three pairs; a nitrene's NH (••) off: NH₃
  const cl = addAtom(doc, 4, 0, 'Cl');
  assert.ok(toggleRadical(doc, cl.id, []));
  assert.deepEqual([cl.hCount, cl.lonePairs], [0, 'auto']);
  const n = addAtom(doc, 6, 0, 'N', { hCount: 1 });
  assert.ok(toggleRadical(doc, n.id, []));
  assert.equal(n.hCount, null);
});

// --- found in review ---

test('the radical tool on a selection: an atom that can\'t have one (a quaternary C) counts neither way', async () => {
  const { radicalOnOff } = await import('../src/editor/tools/electrons.js');
  const doc = emptyDoc();
  const centre = addAtom(doc, 0, 0, 'C');
  const methyls = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => addAtom(doc, x, y, 'C'));
  for (const m of methyls) addBond(doc, centre.id, m.id);
  const said = [];
  const ed = { doc, say: (text) => said.push(text), change(fn) { return fn(this.doc); } };
  const ids = [centre.id, ...methyls.map((m) => m.id)];
  const dots = () => methyls.map((m) => electronsOf(m, bondsByAtom(doc).get(m.id)).unpaired).join('');
  radicalOnOff(ed, ids);
  assert.equal(dots(), '1111');
  radicalOnOff(ed, ids);
  assert.deepEqual([dots(), said.length], ['0000', 0]);
});

test('a lone N or C with H 0 (its Lewis symbol): canonical forms, KET and a pasted [N] keep it', async () => {
  const { canonicalForms } = await import('../src/embed/canonical.js');
  const { toKet, readKet } = await import('../src/io/ket.js');
  await import('../scripts/node/setup.mjs');
  const { smilesToMolfile } = await import('../src/io/rdkit.js');
  for (const el of ['N', 'C']) {
    const doc = emptyDoc();
    addAtom(doc, 0, 0, el, { hCount: 0 });
    addAtom(doc, 3, 0, 'C');
    assert.notEqual(canonicalForms(doc, RDKit).step, null, `${el}: an exercise's form`);
    const back = readKet(JSON.stringify(toKet(doc))).doc;
    const atom = [...back.atoms.values()].find((a) => a.el === el && a.hCount === 0);
    assert.deepEqual([atom.radical, electronsOf(atom, []).unpaired, electronsOf(atom, []).error], [0, el === 'N' ? 3 : 4, null], `${el}: KET and back`);
  }
  for (const [smiles, unpaired] of [['[N]', 3], ['[C]', 4], ['[P]', 3], ['[O]', 2]]) {
    const { doc } = readMolfile(await smilesToMolfile(smiles));
    const [atom] = doc.atoms.values();
    assert.deepEqual([electronsOf(atom, []).unpaired, electronsOf(atom, []).error], [unpaired, null], smiles);
  }
});

test('the radical tool where the count gives no dot (a partial bond), off in one press, not on an atom in error', () => {
  // a transition state's C: the dot set by hand, its H kept
  const ts = emptyDoc();
  const c = addAtom(ts, 0, 0, 'C', { hCount: 3 });
  const o = addAtom(ts, 1, 0, 'O');
  addBond(ts, c.id, o.id, 1, { kind: 'partial' });
  assert.ok(toggleRadical(ts, c.id, bondsByAtom(ts).get(c.id)));
  assert.deepEqual([c.hCount, c.radical], [3, 2]);
  // a radical set with an H count set that gives the dot anyway: off in one press
  const doc = emptyDoc();
  const m = addAtom(doc, 0, 0, 'C', { hCount: 3, radical: 2 });
  assert.ok(toggleRadical(doc, m.id, []));
  assert.deepEqual([m.hCount, m.radical, electronsOf(m, []).unpaired], [null, 0, 0]);
  // O with three bonds (a valence error): left alone
  const bad = emptyDoc();
  const x = addAtom(bad, 0, 0, 'O');
  for (const [k, order] of [[1, 2], [2, 1]]) addBond(bad, x.id, addAtom(bad, k, 0, 'C').id, order);
  assert.equal(toggleRadical(bad, x.id, bondsByAtom(bad).get(x.id)), false);
});

test('a projection tool\'s example only where the drawing leaves room (not inside a ring)', async () => {
  const { placeExample } = await import('../src/editor/tools/stamps.js');
  const doc = emptyDoc();
  for (let k = 0; k < 6; k++) addAtom(doc, Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3), 'C');
  const ed = { doc, lastRefused: false, say() {}, change(fn) { return fn(this.doc); } };
  const make = () => { const d = emptyDoc(); addAtom(d, 0, 0, 'C'); return d; };
  assert.equal(placeExample(ed, { make }, [0, 0]), null);
  assert.equal(placeExample(ed, { make }, [6, 0]).length, 1);
});
