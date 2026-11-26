// A curved-arrow step as one string (src/embed/canonical.js): the same for the same answer whichever equivalent
// atoms it uses, in whatever order its arrows were drawn, by whatever ids; another for another answer.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { addAtom, addBond, addOrbital, emptyDoc } from '../src/model/doc.js';
import { atomClasses, canonicalForms, canonicalSmilesOf, moleculeFacts } from '../src/embed/canonical.js';
import { readMolfile } from '../src/io/molfile.js';

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();

// 3,3-dimethylbutan-2-yl cation: C1–C2(+)–C3(–C4)(–C5)(–C6); `order`: the ids given in another order
function cation(order = [1, 2, 3, 4, 5, 6]) {
  const doc = emptyDoc();
  const ids = {};
  for (const k of order) ids[k] = addAtom(doc, k, 0, 'C', k === 2 ? { charge: 1 } : {}).id;
  for (const [a, b] of [[1, 2], [2, 3], [3, 4], [3, 5], [3, 6]]) addBond(doc, ids[a], ids[b], 1);
  return { doc, ids };
}
const bondOf = (doc, a, b) => [...doc.bonds.values()].find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a)).id;
function arrow(doc, from, to, electrons = 2) {
  const id = doc.nextId++;
  doc.curves.set(id, { id, electrons, from, to, color: null });
}
const shift = (methyl, order) => {
  const { doc, ids } = cation(order);
  arrow(doc, { bond: bondOf(doc, ids[3], ids[methyl]) }, { atom: ids[2] });
  return canonicalForms(doc, RDKit).step;
};

test('a methyl shift: any of the three methyls, any ids, the same', () => {
  const forms = [shift(4), shift(5), shift(6), shift(5, [6, 5, 4, 3, 2, 1])];
  assert.ok(forms[0] && forms.every((form) => form === forms[0]), forms.join('\n'));
});

test('another answer, another string: the arrow to another atom, a fishhook, the other bond', () => {
  const right = shift(4);
  const { doc, ids } = cation();
  arrow(doc, { bond: bondOf(doc, ids[3], ids[4]) }, { atom: ids[1] });
  assert.notEqual(canonicalForms(doc, RDKit).step, right);
  const fish = cation();
  arrow(fish.doc, { bond: bondOf(fish.doc, fish.ids[3], fish.ids[4]) }, { atom: fish.ids[2] }, 1);
  assert.notEqual(canonicalForms(fish.doc, RDKit).step, right);
  const other = cation();
  arrow(other.doc, { bond: bondOf(other.doc, other.ids[2], other.ids[3]) }, { atom: other.ids[2] });
  assert.notEqual(canonicalForms(other.doc, RDKit).step, right);
});

// H3O+ (O with three H drawn) and acetone's O: O lone pair to an H, that H's bond to its O
function protonation(h, swap = false) {
  const doc = emptyDoc();
  const c = addAtom(doc, 0, 0, 'C');
  const o = addAtom(doc, 1, 0, 'O');
  addBond(doc, c.id, o.id, 2);
  for (const x of [-1, 0]) addBond(doc, c.id, addAtom(doc, x, 1, 'C').id, 1);
  const w = addAtom(doc, 3, 0, 'O', { charge: 1 });
  const hs = [0, 1, 2].map((k) => addAtom(doc, 3 + k, 1, 'H'));
  for (const x of hs) addBond(doc, w.id, x.id, 1);
  const first = () => arrow(doc, { atom: o.id, pair: 0 }, { atom: hs[h].id });
  const second = () => arrow(doc, { bond: bondOf(doc, w.id, hs[h].id) }, { atom: w.id });
  if (swap) { second(); first(); } else { first(); second(); }
  return canonicalForms(doc, RDKit);
}

test('a proton taken from H3O+: whichever H, arrows in either order; each arrow on its own too', () => {
  const forms = [protonation(0), protonation(1), protonation(2, true)];
  assert.ok(forms.every((f) => f.step === forms[0].step));
  assert.deepEqual(new Set(forms[2].curvedArrows), new Set(forms[0].curvedArrows), 'each arrow alone: the same pair of strings');
  assert.notEqual(forms[0].curvedArrows[0], forms[0].curvedArrows[1]);
});

test('products: their canonical SMILES after the reaction arrow; none without one', () => {
  const { doc } = cation();
  assert.equal(canonicalForms(doc, RDKit).products, null);
  const after = addAtom(doc, 9, 0, 'C', { charge: 1 });
  for (const x of [0, 1, 2]) addBond(doc, after.id, addAtom(doc, 9 + x, 1, 'C').id, 1);
  const products = canonicalForms(doc, RDKit, { step: [...doc.atoms.keys()].slice(0, 6), products: [...doc.atoms.keys()].slice(6) }).products;
  assert.equal(products, 'C[C+](C)C');
});

// E2 on a bromocyclohexane chair, Br axial on C1, every H drawn: HO⁻ takes an H of C2 or C6, that C–H bond becomes
// the C=C, the C–Br bond goes to Br. `ring`: C1…C6 in the order the chair is drawn; `flip`: the other chair
const { chairDoc } = await import('../src/chem/chair.js');
function e2(corner, place, { flip = false, bare = false } = {}) {
  const doc = chairDoc({ axial: ['Br', 'H', 'H', 'H', 'H', 'H'], equatorial: ['H', 'H', 'H', 'H', 'H', 'H'], flip });
  const ring = [...doc.atoms.keys()].slice(0, 6);
  const neighbours = (id) => [...doc.bonds.values()].filter((b) => b.a === id || b.b === id).map((b) => (b.a === id ? b.b : b.a));
  // (each ring atom's groups, axial first, as chairDoc adds them)
  const groups = (id) => neighbours(id).filter((x) => !ring.includes(x)).sort((p, q) => p - q);
  const [br] = groups(ring[0]);
  const h = groups(ring[corner])[place === 'axial' ? 0 : 1];
  const o = addAtom(doc, -4, 0, 'O', { charge: -1 });
  arrow(doc, { atom: o.id, pair: 0 }, { atom: h });
  arrow(doc, { bond: bondOf(doc, ring[corner], h) }, { bond: bondOf(doc, ring[corner], ring[0]) });
  arrow(doc, { bond: bondOf(doc, ring[0], br) }, { atom: br });
  // (bare: every H but the one taken left implicit)
  if (bare) {
    for (const [id, atom] of doc.atoms) {
      if (atom.el !== 'H' || id === h) continue;
      doc.atoms.delete(id);
      for (const [bid, bond] of doc.bonds) if (bond.a === id || bond.b === id) doc.bonds.delete(bid);
    }
  }
  return canonicalForms(doc, RDKit).step;
}

test('stereo drawn counts: anti-periplanar H (axial, C2 or C6, its mirror image) alike, the equatorial H not', () => {
  const anti = e2(1, 'axial');
  assert.ok(anti);
  assert.equal(e2(5, 'axial'), anti, "C6's axial H: C2's mirror image in an achiral molecule");
  assert.notEqual(e2(1, 'equatorial'), anti, "C2's equatorial H: cis to Br, not anti");
  assert.equal(e2(1, 'equatorial'), e2(5, 'equatorial'));
});

test('stereo not drawn does not count: the H of a flat bromocyclohexane are alike', () => {
  const doc = emptyDoc();
  const ring = [0, 1, 2, 3, 4, 5].map((k) => addAtom(doc, Math.cos(k * Math.PI / 3), Math.sin(k * Math.PI / 3), 'C').id);
  ring.forEach((id, k) => addBond(doc, id, ring[(k + 1) % 6], 1));
  const br = addAtom(doc, 2, 0, 'Br');
  addBond(doc, ring[0], br.id, 1);
  const hs = [0, 1].map((k) => addAtom(doc, 0.5 + k, 2, 'H').id);
  for (const id of hs) addBond(doc, ring[1], id, 1);
  const forms = hs.map((h) => {
    const copy = structuredClone(doc);
    arrow(copy, { bond: bondOf(copy, ring[1], h) }, { bond: bondOf(copy, ring[1], ring[0]) });
    return canonicalForms(copy, RDKit).step;
  });
  assert.equal(forms[0], forms[1]);
});

// SN2, HO⁻ + CH3Br: the O's lone pair to C, the C–Br bond to Br; `drawn`: how many of the carbon's H are drawn
function sn2(drawn) {
  const doc = emptyDoc();
  const o = addAtom(doc, -2, 0, 'O', { charge: -1 });
  const c = addAtom(doc, 0, 0, 'C');
  const br = addAtom(doc, 1, 0, 'Br');
  addBond(doc, c.id, br.id, 1);
  for (let k = 0; k < drawn; k++) addBond(doc, c.id, addAtom(doc, 0, k + 1, 'H').id, 1);
  arrow(doc, { atom: o.id, pair: 0 }, { atom: c.id });
  arrow(doc, { bond: bondOf(doc, c.id, br.id) }, { atom: br.id });
  return canonicalForms(doc, RDKit);
}

test('hydrogens no arrow uses: drawn out or not, the same string (the step and each arrow alone)', () => {
  const forms = [0, 1, 3].map(sn2);
  assert.ok(forms.every((f) => f.step === forms[0].step), forms.map((f) => f.step).join('\n'));
  assert.ok(forms.every((f) => f.curvedArrows.join() === forms[0].curvedArrows.join()));
  // (propene and HBr: one H of the CH2 drawn, which RDKit would read as the double bond's stereo)
  const addition = (drawn) => {
    const doc = emptyDoc();
    const [c1, c2, c3] = [0, 1, 2].map((k) => addAtom(doc, k * 1.3, k % 2 ? 0.75 : 0, 'C'));
    addBond(doc, c1.id, c2.id, 2);
    addBond(doc, c2.id, c3.id, 1);
    if (drawn) addBond(doc, c1.id, addAtom(doc, -0.65, -0.75, 'H').id, 1);
    const h = addAtom(doc, 0, 2, 'H');
    const br = addAtom(doc, 1.3, 2, 'Br');
    addBond(doc, h.id, br.id, 1);
    arrow(doc, { bond: bondOf(doc, c1.id, c2.id) }, { atom: h.id });
    arrow(doc, { bond: bondOf(doc, h.id, br.id) }, { atom: br.id });
    return canonicalForms(doc, RDKit).step;
  };
  assert.equal(addition(true), addition(false));
  // (on a chair: every H drawn, or only the one taken; its axial or equatorial place still told)
  assert.equal(e2(1, 'axial', { bare: true }), e2(1, 'axial'));
  assert.equal(e2(1, 'equatorial', { bare: true }), e2(1, 'equatorial'));
  assert.notEqual(e2(1, 'axial', { bare: true }), e2(1, 'equatorial', { bare: true }));
});

test('atom classes: alike atoms one class (a t-butyl\'s methyls; C2\'s and C6\'s axial H), others not', () => {
  const { doc, ids } = cation();
  const classes = atomClasses(doc, RDKit);
  assert.equal(classes.get(ids[4]), classes.get(ids[5]));
  assert.equal(classes.get(ids[4]), classes.get(ids[6]));
  assert.notEqual(classes.get(ids[1]), classes.get(ids[4]), 'C1 is no methyl of the t-butyl');
  const chair = chairDoc({ axial: ['Br', 'H', 'H', 'H', 'H', 'H'], equatorial: ['H', 'H', 'H', 'H', 'H', 'H'] });
  const ring = [...chair.atoms.keys()].slice(0, 6);
  const groups = (id) => [...chair.bonds.values()].filter((b) => b.a === id || b.b === id).map((b) => (b.a === id ? b.b : b.a)).filter((x) => !ring.includes(x)).sort((p, q) => p - q);
  const c = atomClasses(chair, RDKit);
  const [ax2, eq2] = groups(ring[1]);
  const [ax6] = groups(ring[5]);
  assert.equal(c.get(ax2), c.get(ax6), 'C2\'s and C6\'s axial H: mirror images, alike');
  assert.notEqual(c.get(ax2), c.get(eq2), 'C2\'s axial and equatorial H: not');
});

test('canonical SMILES per molecule: resonance forms told apart (InChI isn\'t), hydrogens drawn or not alike', () => {
  // the enolate as O⁻ (C=C–O⁻) and as C⁻ (⁻C–C=O)
  const form = (onOxygen) => {
    const doc = emptyDoc();
    const [c1, c2, o] = [addAtom(doc, 0, 0, 'C', onOxygen ? {} : { charge: -1 }), addAtom(doc, 1, 0, 'C'), addAtom(doc, 2, 0, 'O', onOxygen ? { charge: -1 } : {})];
    addBond(doc, c1.id, c2.id, onOxygen ? 2 : 1);
    addBond(doc, c2.id, o.id, onOxygen ? 1 : 2);
    return canonicalSmilesOf(doc, RDKit)[0];
  };
  assert.notEqual(form(true), form(false));
  const doc = emptyDoc();
  const o = addAtom(doc, 0, 0, 'O');
  for (const x of [1, -1]) addBond(doc, o.id, addAtom(doc, x, 1, 'H').id, 1);
  addAtom(doc, 5, 0, 'O');
  assert.deepEqual(canonicalSmilesOf(doc, RDKit), ['O', 'O'], 'water with its H drawn and without');
});

// a molecule from SMILES, as olomol reads a molfile (its wedges from RDKit's 2D drawing)
const fromSmiles = (smiles) => {
  const mol = RDKit.get_mol(smiles);
  try {
    return readMolfile(mol.get_molblock(JSON.stringify({ kekulize: true }))).doc;
  } finally {
    mol.delete();
  }
};

test('a molecule\'s facts for exercises: formula, chiral (a meso diol as drawn not; drawn flat, it could be), the group', async () => {
  const whole = (smiles) => { const doc = fromSmiles(smiles); return { doc, ids: [...doc.atoms.keys()] }; };
  const facts = async (smiles, group) => (await moleculeFacts(fromSmiles(smiles), RDKit, group && (group.doc ? group : whole(group))))[0];
  assert.equal((await facts('CCCCO')).formula, 'C4H10O');
  assert.equal((await facts('[O-][N+](=O)[O-]')).formula, 'NO3-');
  assert.equal((await facts('C[C@@H](O)CC')).chiral, true);
  assert.equal((await facts('CCCCO')).chiral, false);
  assert.equal((await facts('C[C@@H](O)[C@H](C)O')).chiral, false, 'meso-2,3-butanediol: its own mirror image');
  assert.equal((await facts('C[C@@H](O)[C@@H](C)O')).chiral, true, '(R,R)-2,3-butanediol');
  assert.equal((await facts('CC(O)C(C)O')).chiral, true, 'drawn flat: one of its stereoisomers chiral');
  assert.equal((await facts('CCOC(C)=O', 'COC=O')).contains, true);
  assert.equal((await facts('CCC(=O)O', 'COC=O')).contains, false, 'an acid has no ester group');
  // (the group as picked in an example: an ester's C(=O)O only, its O's hydrogens as in the ester: none)
  const ester = fromSmiles('CCOC(C)=O');
  const picked = [...ester.atoms.values()].filter((a) => a.el === 'O' || [...ester.bonds.values()].some((b) => b.order === 2 && (b.a === a.id || b.b === a.id))).map((a) => a.id);
  assert.equal((await facts('CC(=O)OC', { doc: ester, ids: picked })).contains, true);
  assert.equal((await facts('CC(=O)O', { doc: ester, ids: picked })).contains, false, 'C(=O)O picked in an ester: an acid not');
  // (an alcohol's C–O: an ether's isn't)
  const ethanol = fromSmiles('CCO');
  const co = [...ethanol.atoms.values()].filter((a) => a.el === 'O' || [...ethanol.bonds.values()].some((b) => ethanol.atoms.get(b.a).el === 'O' ? b.b === a.id : ethanol.atoms.get(b.b).el === 'O' && b.a === a.id)).map((a) => a.id);
  assert.equal((await facts('CC(O)CC', { doc: ethanol, ids: co })).contains, true);
  assert.equal((await facts('CCOCC', { doc: ethanol, ids: co })).contains, false, 'an ether has no O–H');
  assert.equal((await facts('Oc1ccccc1', { doc: fromSmiles('Oc1ccccc1'), ids: [...fromSmiles('Oc1ccccc1').atoms.keys()] })).contains, true, 'a phenyl matches itself, aromatic');
});

test('a Lewis structure: the lone pairs shown count, alike atoms alike (any O of nitrate the one drawn)', async () => {
  const nitrate = (pairs) => {
    const doc = fromSmiles('[O-][N+](=O)[O-]');
    for (const a of doc.atoms.values()) a.lonePairs = pairs(a);
    return doc;
  };
  const [all, oxygens, none, two] = await Promise.all([() => 'auto', (a) => (a.el === 'O' ? 'auto' : null), () => null, (a) => (a.el === 'O' ? 2 : null)]
    .map(async (pairs) => (await moleculeFacts(nitrate(pairs), RDKit))[0]));
  assert.equal(all.smiles, none.smiles, 'the same molecule');
  assert.equal(all.lewis, oxygens.lewis, 'N has no lone pair: "show all" there shows none');
  assert.notEqual(all.lewis, none.lewis);
  assert.notEqual(all.lewis, two.lewis, 'two on the O⁻ that have three');
});

// CH3–Br breaking: the C–Br bond's electrons to Br, or into an orbital drawn on Br
test('an arrow into an orbital is another answer than one to its atom', () => {
  const step = (into) => {
    const doc = emptyDoc();
    const c = addAtom(doc, 0, 0, 'C');
    const br = addAtom(doc, 1.5, 0, 'Br');
    addBond(doc, c.id, br.id, 1);
    const p = addOrbital(doc, br.id);
    arrow(doc, { bond: bondOf(doc, c.id, br.id) }, into === 'orbital' ? { orbital: p.id } : { atom: br.id });
    return canonicalForms(doc, RDKit);
  };
  const [orbital, atom] = [step('orbital'), step('atom')];
  assert.ok(orbital.step && atom.step);
  assert.notEqual(orbital.step, atom.step);
  assert.notEqual(orbital.curvedArrows[0], atom.curvedArrows[0]);
});

// --- the rules of 0.6.x: wedges that tell nothing apart, mirror images, Kekulé structures, labels, bond kinds, H counts

// a drawing from SMILES (RDKit's layout and wedges), its molecules side by side (fromSmiles: one molecule)
function drawingOf(smiles) {
  const doc = emptyDoc();
  smiles.split('.').forEach((part, k) => {
    const mol = RDKit.get_mol(part);
    mol.set_new_coords();
    const { atomIds } = readMolfile(mol.get_molblock(), doc);
    mol.delete();
    for (const id of atomIds) doc.atoms.get(id).x += k * 10;
  });
  return doc;
}
const ofEl = (doc, el, charged = null) => [...doc.atoms.values()].filter((a) => a.el === el && (charged === null || Boolean(a.charge) === charged)).map((a) => a.id);
const near = (doc, id) => [...doc.bonds.values()].filter((b) => b.a === id || b.b === id).map((b) => (b.a === id ? b.b : b.a));
const step = (doc) => canonicalForms(doc, RDKit).step;
const wedged = (doc, a, b, stereo = 'wedge') => {
  const copy = structuredClone(doc);
  const bond = copy.bonds.get(bondOf(copy, a, b));
  Object.assign(bond, { a, b, stereo });
  return copy;
};

test('a wedge that tells nothing apart changes nothing (t-BuBr, 2-bromopropane\'s Br); one that does, does', () => {
  // E1 on t-BuBr: the C–Br bond to Br; a wedge to its Br, or to a methyl
  const tbu = drawingOf('CC(C)(C)Br');
  const [c1, c2] = ofEl(tbu, 'C');
  const [br] = ofEl(tbu, 'Br');
  arrow(tbu, { bond: bondOf(tbu, c2, br) }, { atom: br });
  assert.equal(step(wedged(tbu, c2, br)), step(tbu));
  assert.equal(step(wedged(tbu, c1, c2, 'hash')), step(tbu));
  // E2 on 2-bromopropane, its C1's H drawn: the Br wedged (a prochiral centre) or flat
  const ipr = drawingOf('CC(C)Br.[OH-]');
  const [m1, m2] = ofEl(ipr, 'C');
  const [brr] = ofEl(ipr, 'Br');
  const h = addAtom(ipr, ipr.atoms.get(m1).x - 0.5, ipr.atoms.get(m1).y - 0.8, 'H');
  addBond(ipr, m1, h.id, 1);
  arrow(ipr, { atom: ofEl(ipr, 'O')[0] }, { atom: h.id });
  arrow(ipr, { bond: bondOf(ipr, m1, h.id) }, { bond: bondOf(ipr, m1, m2) });
  arrow(ipr, { bond: bondOf(ipr, m2, brr) }, { atom: brr });
  assert.equal(step(wedged(ipr, m2, brr)), step(ipr));
  // (2-butanol's C3: its two H, drawn with a wedge and a hashed wedge, are not alike; drawn flat, they are)
  const butanol = drawingOf('C[C@H](O)CC.[NH2-]');
  const c3 = ofEl(butanol, 'C').find((id) => near(butanol, id).filter((x) => butanol.atoms.get(x).el === 'C').length === 2 && !near(butanol, id).some((x) => butanol.atoms.get(x).el === 'O'));
  const at = butanol.atoms.get(c3);
  const away = Math.atan2(-near(butanol, c3).reduce((s, x) => s + butanol.atoms.get(x).y - at.y, 0), -near(butanol, c3).reduce((s, x) => s + butanol.atoms.get(x).x - at.x, 0));
  const hs = [-0.6, 0.6].map((d, k) => {
    const hydrogen = addAtom(butanol, at.x + Math.cos(away + d), at.y + Math.sin(away + d), 'H');
    addBond(butanol, c3, hydrogen.id, 1, { stereo: k ? 'hash' : 'wedge' });
    return hydrogen.id;
  });
  const take = (doc, hydrogen) => {
    const copy = structuredClone(doc);
    arrow(copy, { atom: ofEl(copy, 'N')[0] }, { atom: hydrogen });
    arrow(copy, { bond: bondOf(copy, c3, hydrogen) }, { atom: c3 });
    return step(copy);
  };
  assert.notEqual(take(butanol, hs[0]), take(butanol, hs[1]), 'diastereotopic H drawn with wedges');
  const flat = structuredClone(butanol);
  for (const b of flat.bonds.values()) if (hs.includes(b.b)) b.stereo = '';
  assert.equal(take(flat, hs[0]), take(flat, hs[1]), 'drawn flat: alike');
});

test('a bare chair is a ring like any other until an arrow uses one of its H', () => {
  const chair = chairDoc({ axial: ['Br', null, null, null, null, null], equatorial: [null, null, null, null, null, null] });
  const [br] = ofEl(chair, 'Br');
  arrow(chair, { bond: bondOf(chair, near(chair, br)[0], br) }, { atom: br });
  const ring = drawingOf('BrC1CCCCC1');
  const [rbr] = ofEl(ring, 'Br');
  arrow(ring, { bond: bondOf(ring, near(ring, rbr)[0], rbr) }, { atom: rbr });
  assert.equal(step(chair), step(ring));
});

test('mirror images: the step drawn on an enantiomer the same; (R) with (R) not (R) with (S)', () => {
  const amide = (amine, acid) => {
    const doc = drawingOf(`${amine}.${acid}`);
    const carbonyl = ofEl(doc, 'C').find((id) => near(doc, id).some((x) => doc.atoms.get(x).el === 'O'));
    const o = ofEl(doc, 'O')[0];
    arrow(doc, { atom: ofEl(doc, 'N')[0] }, { atom: carbonyl });
    arrow(doc, { bond: bondOf(doc, carbonyl, o) }, { atom: o });
    return step(doc);
  };
  const rr = amide('C[C@@H](N)c1ccccc1', 'C[C@@H](Cl)C(=O)Cl');
  assert.notEqual(rr, amide('C[C@H](N)c1ccccc1', 'C[C@@H](Cl)C(=O)Cl'));
  assert.equal(rr, amide('C[C@H](N)c1ccccc1', 'C[C@H](Cl)C(=O)Cl'));
});

test('an aromatic ring no arrow starts or ends on a bond of: either Kekulé structure; one an arrow uses: as drawn', () => {
  const swapped = (doc) => {
    const copy = structuredClone(doc);
    for (const b of copy.bonds.values()) if (b.order === 2 && copy.atoms.get(b.a).el === 'C' && copy.atoms.get(b.b).el === 'C') b.flip = true;
    // (the ring's six bonds: single ones double, double ones single)
    const ring = new Set([...copy.bonds.values()].filter((b) => b.flip).flatMap((b) => [b.a, b.b]));
    for (const b of copy.bonds.values()) if (ring.has(b.a) && ring.has(b.b)) b.order = b.flip ? 1 : 2;
    for (const b of copy.bonds.values()) delete b.flip;
    return copy;
  };
  // SN2 on 2-methylbenzyl bromide (a ring with no mirror symmetry through it)
  const benzyl = drawingOf('Cc1ccccc1CBr.[OH-]');
  const [brb] = ofEl(benzyl, 'Br');
  const ch2 = near(benzyl, brb)[0];
  arrow(benzyl, { atom: ofEl(benzyl, 'O')[0] }, { atom: ch2 });
  arrow(benzyl, { bond: bondOf(benzyl, ch2, brb) }, { atom: brb });
  assert.equal(step(swapped(benzyl)), step(benzyl));
  // an arrow from a ring's C=C: on the other Kekulé structure that bond is single, another step
  const xylene = drawingOf('Cc1ccccc1C.[Br+]');
  const double = [...xylene.bonds.values()].find((b) => b.order === 2);
  arrow(xylene, { bond: double.id }, { atom: ofEl(xylene, 'Br')[0] });
  assert.notEqual(step(swapped(xylene)), step(xylene));
});

test('labels: an abbreviation the same as its group drawn out (an arrow on it too); other labels told apart', () => {
  const drawn = drawingOf('COC(C)(C)C');
  const o = ofEl(drawn, 'O')[0];
  const tert = near(drawn, o).find((x) => near(drawn, x).length === 4);
  arrow(drawn, { bond: bondOf(drawn, o, tert) }, { atom: o });
  const label = drawingOf('*C(C)(C)C');
  const star = ofEl(label, '*')[0];
  label.atoms.get(star).alias = 'OMe';
  arrow(label, { bond: bondOf(label, star, near(label, star)[0]) }, { atom: star });
  assert.equal(step(label), step(drawn));
  const named = (alias) => {
    const doc = drawingOf('*CBr');
    doc.atoms.get(ofEl(doc, '*')[0]).alias = alias;
    return canonicalForms(doc, RDKit, { step: [...doc.atoms.keys()], products: [...doc.atoms.keys()] });
  };
  assert.notEqual(named('R').step, named('Ar').step);
  assert.notEqual(named('R').products, named('Ar').products);
  assert.equal(named('R').step, named('R').step);
});

test('a hydrogen, partial or dative bond is no plain bond; an H count set by hand counts', () => {
  const kinds = ['', 'hbond', 'partial', 'dative'].map((kind) => {
    const doc = emptyDoc();
    const o = addAtom(doc, 0, 0, 'O');
    const h = addAtom(doc, 1, 0, 'H');
    const n = addAtom(doc, 2, 0, 'N');
    addBond(doc, o.id, h.id, 1);
    addBond(doc, h.id, n.id, 1, kind ? { kind } : {});
    arrow(doc, { atom: n.id }, { atom: h.id });
    return step(doc);
  });
  assert.equal(new Set(kinds).size, 4, kinds.join('\n'));
  const carbene = (props) => {
    const doc = emptyDoc();
    const c = addAtom(doc, 0, 0, 'C', props);
    const [a, b] = [addAtom(doc, 2, 0, 'C'), addAtom(doc, 3, 0, 'C')];
    addBond(doc, a.id, b.id, 2);
    arrow(doc, { atom: c.id }, { bond: bondOf(doc, a.id, b.id) });
    return step(doc);
  };
  assert.notEqual(carbene({ hCount: 2 }), carbene({}), ':CH2 is no CH4');
  assert.equal(carbene({ hCount: 4 }), carbene({}), 'CH4 with its count written');
});

// ethanol's CH2 drawn with a wedged and a hashed H (or flat), a base (SMILES) taking one of them; `extra`: another
// molecule in the step no arrow uses; `baseStereo`: the base's stereo bonds redrawn ('hash' ↔ 'wedge', 'wavy')
function deprotonation({ base, take, flat = false, extra = null, baseStereo = null }) {
  const doc = drawingOf(`CCO.${base}${extra ? `.${extra}` : ''}`);
  const c = ofEl(doc, 'C')[1];
  const at = doc.atoms.get(c);
  const away = Math.atan2(-near(doc, c).reduce((s, x) => s + doc.atoms.get(x).y - at.y, 0), -near(doc, c).reduce((s, x) => s + doc.atoms.get(x).x - at.x, 0));
  const hs = [-0.6, 0.6].map((d, k) => {
    const h = addAtom(doc, at.x + Math.cos(away + d), at.y + Math.sin(away + d), 'H');
    addBond(doc, c, h.id, 1, { stereo: flat ? '' : k ? 'hash' : 'wedge' });
    return h.id;
  });
  const n = ofEl(doc, 'N')[0];
  if (baseStereo) {
    const mine = new Set(near(doc, near(doc, n)[0]).concat(near(doc, n)));
    for (const b of doc.bonds.values()) if (b.stereo && mine.has(b.a)) b.stereo = baseStereo === 'flip' ? (b.stereo === 'wedge' ? 'hash' : 'wedge') : baseStereo;
  }
  arrow(doc, { atom: n }, { atom: hs[take] });
  arrow(doc, { bond: bondOf(doc, c, hs[take]) }, { atom: c });
  return doc;
}

test('mirror-image H are two answers only next to a molecule chiral as drawn that an arrow uses', () => {
  const chiral = 'C[C@H](N)c1ccccc1';
  const two = (options) => [0, 1].map((take) => step(deprotonation({ ...options, take })));
  const [a, b] = two({ base: chiral });
  assert.notEqual(a, b, 'a chiral base: the pro-R and the pro-S H two answers');
  assert.equal(...two({ base: '[NH2-]' }), 'an achiral base: either H');
  assert.equal(...two({ base: chiral, baseStereo: 'wavy' }), 'a racemic base drawn with a wiggly bond: either H');
  assert.equal(...two({ base: 'CC(N)c1ccccc1' }), 'a base drawn flat: either H');
  assert.equal(...two({ base: chiral, flat: true }), "ethanol's H drawn flat: either H");
  assert.equal(...two({ base: '[NH2-]', extra: 'C[C@H](O)CC' }), 'a chiral bystander no arrow uses: either H');
  // (the step mirrored, its base's wedges flipped and the other H taken: the same answer)
  assert.equal(step(deprotonation({ base: chiral, take: 1, baseStereo: 'flip' })), a);
  // (each arrow alone: the one from the base tells the H apart; the C–H bond's alone, the base untouched, doesn't)
  const [fa, fb] = [0, 1].map((take) => canonicalForms(deprotonation({ base: chiral, take }), RDKit).curvedArrows);
  assert.notEqual(fa[0], fb[0]);
  assert.equal(fa[1], fb[1]);
});

test('a Newman projection: a methyl\'s H anti to the leaving group is another than a gauche one, however the drawing is turned', async () => {
  const { newmanDoc } = await import('../src/chem/newman.js');
  const angleOf = (doc, c, g) => Math.atan2(doc.atoms.get(g).y - doc.atoms.get(c).y, doc.atoms.get(g).x - doc.atoms.get(c).x);
  // t-BuBr seen along C(H3)–C(Br): an E2 taking the back H at `pick` degrees from the Br (180: anti), or an E1
  const tbu = (dihedral, pick, e2 = true) => {
    const doc = newmanDoc(['Br', 'CH3', 'CH3'], ['H', 'H', 'H'], dihedral);
    const [front, back] = [...doc.atoms.keys()];
    const br = near(doc, front).find((id) => doc.atoms.get(id).el === 'Br');
    const hs = near(doc, back).filter((id) => doc.atoms.get(id).el === 'H');
    const off = (h) => { const d = Math.abs(angleOf(doc, back, h) - angleOf(doc, front, br)) * 180 / Math.PI % 360; return d > 180 ? 360 - d : d; };
    const h = hs.reduce((best, x) => (Math.abs(off(x) - pick) < Math.abs(off(best) - pick) ? x : best));
    const o = addAtom(doc, 4, 0, 'O', { charge: -1 });
    if (e2) {
      arrow(doc, { atom: o.id }, { atom: h });
      arrow(doc, { bond: bondOf(doc, back, h) }, { bond: bondOf(doc, front, back) });
    }
    arrow(doc, { bond: bondOf(doc, front, br) }, { atom: br });
    return { doc, h };
  };
  const anti = step(tbu(180, 180).doc);
  assert.notEqual(step(tbu(180, 60).doc), anti, 'a gauche H: another step');
  assert.equal(step(tbu(60, 180).doc), anti, 'the drawing turned, the H anti to Br taken: the same');
  // (the two gauche H: mirror images, alike; atomClasses tells the anti H apart)
  const g = tbu(180, 60, false).doc;
  const classes = atomClasses(g, RDKit);
  const back = [...g.atoms.keys()][1];
  const hClasses = near(g, back).filter((id) => g.atoms.get(id).el === 'H').map((id) => classes.get(id));
  assert.equal(new Set(hClasses).size, 2);
  // (no H used: the Newman projection is t-BuBr as any other drawing of it)
  const flat = drawingOf('CC(C)(C)Br.[OH-]');
  const [fbr] = ofEl(flat, 'Br');
  arrow(flat, { bond: bondOf(flat, near(flat, fbr)[0], fbr) }, { atom: fbr });
  assert.equal(step(tbu(180, 180, false).doc), step(flat));
});
