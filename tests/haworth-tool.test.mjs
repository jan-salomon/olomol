// A ring drawn as its Haworth projection (chem/toHaworth.js, the Haworth projection tool): sugars drawn flat with
// wedges, or as chairs, come out as the textbook templates draw them (projections.js: which group up, which down on
// each carbon, the ring O at the back right, C1 on the right), the same stereoisomer; clicked again, a flat ring with
// wedges, the same stereoisomer again; and what is refused.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { toHaworth } from '../src/chem/toHaworth.js';
import { RINGS } from '../src/chem/projections.js';
import { ringToChair } from '../src/chem/toChair.js';
import { readMolfile, writeMolfile } from '../src/io/molfile.js';
import { smallestRings } from '../src/model/graph.js';

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
const canonical = (smiles) => {
  const mol = RDKit.get_mol(smiles);
  try { return mol.get_smiles(); } finally { mol.delete(); }
};
const smilesOf = (doc) => {
  const mol = RDKit.get_mol(writeMolfile(doc).molfile, JSON.stringify({ removeHs: false }));
  try { return canonical(mol.get_smiles()); } finally { mol.delete(); }
};
const fromSmiles = (smiles, chair = false) => {
  const mol = RDKit.get_mol(smiles);
  mol.set_new_coords();
  let doc = readMolfile(mol.get_molblock()).doc;
  mol.delete();
  if (chair) {
    const ring = [...smallestRings(doc).values()].find((r) => r.length === 6);
    const made = ringToChair(RDKit, doc, ring);
    assert.ok(!made.error, `${smiles}: a chair (${made.error})`);
    doc = made.doc;
  }
  return doc;
};
const ringOf = (doc) => [...smallestRings(doc).values()].find((r) => r.length === 5 || r.length === 6);
const groupsOf = (doc, id, ring) => [...doc.bonds.values()].filter((b) => (b.a === id || b.b === id)).map((b) => (b.a === id ? b.b : b.a)).filter((x) => !ring.includes(x)).map((x) => doc.atoms.get(x));

// each carbon C1… (in the result's ring order, after the O): its group's element up and down ('' for none or H)
const upDown = (made) => made.ring.slice(1).map((id) => {
  const c = made.doc.atoms.get(id);
  const gs = groupsOf(made.doc, id, made.ring).filter((g) => g.el !== 'H');
  const name = (g) => (g ? (g.el === 'O' ? 'OH' : g.el === 'C' ? 'CH2OH' : g.el) : '');
  return [name(gs.find((g) => g.y < c.y)), name(gs.find((g) => g.y > c.y))];
});
// the templates' up and down, by carbon
const templateOf = (up, down, n) => Array.from({ length: n }, (_, k) => [up[k] ?? '', down[k] ?? '']);

const sugars = [
  ['OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O', 'β-D-glucopyranose', ['OH', null, 'OH', null, 'CH2OH'], [null, 'OH', null, 'OH']],
  ['OC[C@H]1O[C@H](O)[C@H](O)[C@@H](O)[C@@H]1O', 'α-D-glucopyranose', [null, null, 'OH', null, 'CH2OH'], ['OH', 'OH', null, 'OH']],
  ['OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@H]1O', 'β-D-galactopyranose', ['OH', null, 'OH', 'OH', 'CH2OH'], [null, 'OH']],
  ['OC[C@H]1O[C@@H](O)[C@H](O)[C@@H]1O', 'β-D-ribofuranose', ['OH', null, null, 'CH2OH'], [null, 'OH', 'OH']],
];

test('Sugars drawn flat with wedges, or as chairs, come out as the textbook Haworth projections', async () => {
  for (const [smiles, name, up, down] of sugars) {
    for (const chair of [false, true]) {
      if (chair && name.includes('furanose')) continue;
      const doc = fromSmiles(smiles, chair);
      const made = await toHaworth(RDKit, doc, ringOf(doc)[0]);
      const how = `${name}${chair ? ', from its chair' : ''}`;
      assert.ok(!made.error, `${how}: ${made.error}`);
      assert.equal(smilesOf(made.doc), canonical(smiles), `${how}: the same stereoisomer`);
      // the ring O first, at the back right; the two sides tapered
      assert.equal(made.doc.atoms.get(made.ring[0]).el, 'O', `${how}: the ring O at the back right`);
      const tapered = [...made.doc.bonds.values()].filter((b) => b.stereo === 'perspective');
      assert.equal(tapered.length, 2, `${how}: two tapered sides`);
      // every group straight up or down
      for (const id of made.ring) {
        const c = made.doc.atoms.get(id);
        for (const g of groupsOf(made.doc, id, made.ring)) assert.ok(Math.abs(g.x - c.x) < 1e-6, `${how}: ${g.el} on ${id} upright`);
      }
      // as the template draws it
      assert.deepEqual(upDown(made), templateOf(up, down, made.ring.length - 1), `${how}: up and down as the template`);
      // clicked again: flat with wedges, the same stereoisomer
      const flat = await toHaworth(RDKit, made.doc, made.ring[0]);
      assert.ok(!flat.error && flat.flat, `${how}, flat again: ${flat.error}`);
      assert.equal(smilesOf(flat.doc), canonical(smiles), `${how}, flat again: the same stereoisomer`);
      assert.equal([...flat.doc.bonds.values()].filter((b) => b.stereo === 'perspective').length, 0, `${how}, flat again: no tapered sides`);
    }
  }
});

test('Rings without a heteroatom, and the refusals', async () => {
  for (const smiles of ['C[C@H]1CCCC[C@@H]1C', 'O[C@@H]1CCCC[C@H]1O', 'CC(C)[C@@H]1CC[C@@H](C)C[C@H]1O', 'C[C@@H]1CC[C@H](O)C1']) {
    const doc = fromSmiles(smiles);
    const made = await toHaworth(RDKit, doc, ringOf(doc)[0]);
    assert.ok(!made.error, `${smiles}: ${made.error}`);
    assert.equal(smilesOf(made.doc), canonical(smiles), `${smiles}: the same stereoisomer`);
    const back = await toHaworth(RDKit, made.doc, made.ring[0]);
    assert.equal(smilesOf(back.doc), canonical(smiles), `${smiles}: flat again, the same stereoisomer`);
  }
  const errorOf = async (smiles) => {
    const doc = fromSmiles(smiles);
    return (await toHaworth(RDKit, doc, [...doc.atoms.keys()][0])).error;
  };
  assert.equal(await errorOf('CCCC'), 'noRing');
  assert.equal(await errorOf('C1=CCCCC1'), 'double');
  assert.equal(await errorOf('C1CCC2CCCCC2C1'), 'fused');
  assert.equal(await errorOf('CC1CCC(C)C(O)C1O'), 'open');
  assert.ok(RINGS.pyranose && RINGS.furanose);
});

test('A sugar with its ring H drawn comes out as the template (the H implicit); a Haworth projection turned and turned over stays the same molecule', async () => {
  const [smiles, , up, down] = sugars[0];
  const mol = RDKit.get_mol(smiles);
  const withH = RDKit.get_mol(mol.add_hs());
  mol.delete();
  withH.set_new_coords();
  const doc = readMolfile(withH.get_molblock()).doc;
  withH.delete();
  // (the OH's H off: the ring's H drawn, as by hand)
  for (const b of [...doc.bonds.values()]) {
    const [p, q] = [doc.atoms.get(b.a), doc.atoms.get(b.b)];
    const h = p.el === 'H' ? p : q.el === 'H' ? q : null;
    if (h && (h === p ? q : p).el === 'O') { doc.atoms.delete(h.id); doc.bonds.delete(b.id); }
  }
  const made = await toHaworth(RDKit, doc, ringOf(doc)[0]);
  assert.ok(!made.error, made.error);
  assert.equal(smilesOf(made.doc), canonical(smiles));
  assert.ok(made.removed.length === 5 && made.removed.every((id) => doc.atoms.get(id).el === 'H'), 'the five ring H implicit');
  for (const id of made.removed) made.doc.atoms.delete(id); // (as the tool takes them)
  assert.deepEqual(upDown(made), templateOf(up, down, 5), 'as the template');
  // turned one place, six times round: back where it was; each turn the same molecule
  let now = made;
  const startOrder = made.ring.join();
  for (let k = 0; k < 6; k++) {
    now = await toHaworth(RDKit, now.doc, now.ring[0], { turn: 'left' });
    assert.ok(!now.error, `turn ${k + 1}: ${now.error}`);
    assert.equal(smilesOf(now.doc), canonical(smiles), `turn ${k + 1}: the same molecule`);
  }
  assert.equal(now.ring.join(), startOrder, 'six turns: round to the start');
  const right = await toHaworth(RDKit, made.doc, made.ring[0], { turn: 'right' });
  assert.equal(smilesOf(right.doc), canonical(smiles), 'turned the other way: the same molecule');
  const over = await toHaworth(RDKit, made.doc, made.ring[0], { turn: 'over' });
  assert.ok(!over.error && smilesOf(over.doc) === canonical(smiles), 'turned over: the same molecule');
  assert.notDeepEqual(upDown(over), upDown(made), 'turned over: drawn otherwise');
  // (a mirror about the upright middle: each atom's x the other side of the ring's middle, the same height; up for down)
  const midX = (d, ring) => ring.reduce((s, id) => s + d.atoms.get(id).x / ring.length, 0);
  for (const id of made.ring) {
    const [p, q] = [made.doc.atoms.get(id), over.doc.atoms.get(id)];
    assert.ok(Math.abs((q.x - midX(over.doc, over.ring)) + (p.x - midX(made.doc, made.ring))) < 0.1 && Math.abs(q.y - p.y) < 0.1, `turned over: ${id} mirrored about the middle (the template's corners, near enough)`);
  }
  const back = await toHaworth(RDKit, over.doc, over.ring[0], { turn: 'over' });
  assert.deepEqual(upDown(back), upDown(made), 'turned over twice: as it was');
  const flat = fromSmiles(smiles);
  assert.equal((await toHaworth(RDKit, flat, ringOf(flat)[0], { turn: 'left' })).error, 'notHaworth');
});
