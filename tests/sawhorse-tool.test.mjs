// A molecule drawn as its sawhorse projection along a bond (chem/toSawhorse.js): the same stereoisomer, read from its
// wedges as any drawing; the end clicked in front, lower left, the other upper right; the largest groups anti, front
// down and back up; every atom kept; each atom with its depth; and what is refused.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { toSawhorse } from '../src/chem/toSawhorse.js';
import { readMolfile, writeMolfile } from '../src/io/molfile.js';

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
const fromSmiles = (smiles) => {
  const mol = RDKit.get_mol(smiles);
  mol.set_new_coords();
  const doc = readMolfile(mol.get_molblock()).doc;
  mol.delete();
  return doc;
};
const canonical = (smiles) => { const mol = RDKit.get_mol(smiles); try { return mol.get_smiles(); } finally { mol.delete(); } };
const smilesOf = (doc) => {
  const mol = RDKit.get_mol(writeMolfile(doc).molfile, JSON.stringify({ removeHs: false }));
  try { return canonical(mol.get_smiles()); } finally { mol.delete(); }
};
const bondBetween = (doc, a, b) => [...doc.bonds.values()].find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
const groupsOf = (doc, end, other) => [...doc.bonds.values()].filter((b) => (b.a === end || b.b === end) && b.a !== other && b.b !== other).map((b) => doc.atoms.get(b.a === end ? b.b : b.a));

const cases = [
  ['CCCC', 1, 2, 'butane'],
  ['C[C@@H](Br)[C@@H](Br)C', 1, 3, '(2R,3R)-2,3-dibromobutane'],
  ['C[C@@H](Br)[C@H](Br)C', 1, 3, 'meso-2,3-dibromobutane'],
  ['C[C@@H](O)[C@H](N)C(=O)O', 1, 3, 'L-threonine'],
  ['C[C@@H](O)[C@H](N)C(=O)O', 3, 1, 'L-threonine, the other end in front'],
  ['CN[C@@H](C)[C@H](O)c1ccccc1', 2, 4, '(−)-ephedrine'],
  ['CC[C@H](C)CC1CCCCC1', 2, 4, 'a cyclohexylmethyl group'],
];

test('Sawhorse projections: the same stereoisomer, the clicked end in front lower left, the largest groups anti, depth kept', async () => {
  for (const [smiles, i, j, name] of cases) {
    const doc = fromSmiles(smiles);
    const ids = [...doc.atoms.keys()];
    const [front, back] = [ids[i], ids[j]];
    const made = await toSawhorse(RDKit, doc, bondBetween(doc, front, back).id, front);
    assert.ok(!made.error, `${name}: ${made.error}`);
    assert.equal(smilesOf(made.doc), canonical(smiles), `${name}: the same stereoisomer`);
    const [f, b] = [made.doc.atoms.get(front), made.doc.atoms.get(back)];
    assert.ok(f.x < b.x && f.y > b.y, `${name}: front lower left, back upper right`);
    assert.ok(f.z > b.z, `${name}: the front carbon nearer`);
    // the largest groups anti: the front's lowest group heavy, the back's highest heavy
    const down = groupsOf(made.doc, front, back).reduce((p, q) => (q.y > p.y ? q : p));
    const up = groupsOf(made.doc, back, front).reduce((p, q) => (q.y < p.y ? q : p));
    assert.notEqual(down.el, 'H', `${name}: a heavy group down in front`);
    assert.notEqual(up.el, 'H', `${name}: a heavy group up at the back`);
    for (const id of ids) assert.ok(made.doc.atoms.has(id), `${name}: atom ${id} kept`);
    assert.equal(groupsOf(made.doc, front, back).length, 3);
    assert.equal(groupsOf(made.doc, back, front).length, 3);
  }
  const errorOf = async (smiles, i, j) => {
    const doc = fromSmiles(smiles);
    const ids = [...doc.atoms.keys()];
    return (await toSawhorse(RDKit, doc, bondBetween(doc, ids[i], ids[j]).id, ids[i])).error;
  };
  assert.equal(await errorOf('CC=CC', 1, 2), 'bond');
  assert.equal(await errorOf('C1CCCCC1', 0, 1), 'ring');
  assert.equal(await errorOf('CC(Br)C(Br)C', 1, 3), 'open');
});
