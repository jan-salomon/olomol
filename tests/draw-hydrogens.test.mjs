// Draw the H keeps every stereocentre (editor/hydrogens.js drawHydrogensIn): an H that would turn one round, put
// inside its ring, was put there before (0.6.0: β-D-glucose's C3, menthol's C–OH carbon inverted); now it goes outside
// the ring, and each atom's R/S is checked.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { drawHydrogensIn } from '../src/editor/hydrogens.js';
import { readMolfile, writeMolfile } from '../src/io/molfile.js';

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
const canonical = (smiles) => { const mol = RDKit.get_mol(smiles); try { return mol.get_smiles(); } finally { mol.delete(); } };
const smilesOf = (doc) => {
  const mol = RDKit.get_mol(writeMolfile(doc).molfile, JSON.stringify({ removeHs: false }));
  try { return canonical(mol.get_smiles()); } finally { mol.delete(); }
};

test('Draw the H keeps every stereocentre, rings included', () => {
  for (const smiles of [
    'OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O', // β-D-glucose
    'OC[C@H]1O[C@H](O)[C@H](O)[C@@H](O)[C@@H]1O', // α-D-glucose
    'CC(C)[C@@H]1CC[C@@H](C)C[C@H]1O', // menthol
    'C[C@@H](O)[C@H](N)C(=O)O', // threonine
    'C[C@H]1CCCC[C@@H]1C', 'O[C@@H]1CCCC[C@H]1O', 'C[C@@H]1CC[C@H](O)C1',
    'CC1(C)[C@@H]2CC[C@@]1(C)C(=O)C2', // camphor
  ]) {
    const mol = RDKit.get_mol(smiles);
    mol.set_new_coords();
    const doc = readMolfile(mol.get_molblock()).doc;
    mol.delete();
    const skipped = drawHydrogensIn(doc, [...doc.atoms.keys()], RDKit);
    assert.equal(smilesOf(doc), canonical(smiles), `${smiles}: the same stereoisomer with its H drawn`);
    assert.equal(skipped.length, 0, `${smiles}: every H drawn`);
  }
});

test("Draw the H leaves a double bond's open side open (a guanidine's =NH: its H wavy)", () => {
  for (const smiles of ['N=C(N)NCCC[C@H](N)C(=O)O', 'CC(=N)N', 'N=C(N)NCCC[C@@H](C(N)=O)n1cnc2ccccc21']) {
    const mol = RDKit.get_mol(smiles);
    mol.set_new_coords();
    const doc = readMolfile(mol.get_molblock()).doc;
    mol.delete();
    drawHydrogensIn(doc, [...doc.atoms.keys()], RDKit);
    assert.equal(smilesOf(doc), canonical(smiles), `${smiles}: no E/Z said that the drawing didn't`);
  }
});

test('Draw the H on an atom whose H count is set by hand: a carbene, a methyl radical (0.8.0: kept back, "would have turned a stereocentre round")', async () => {
  const { addAtom, emptyDoc } = await import('../src/model/doc.js');
  const { electronsByAtom } = await import('../src/chem/valence.js');
  for (const [hCount, radicalCode] of [[2, 1], [3, 2]]) {
    const doc = emptyDoc();
    const c = addAtom(doc, 0, 0, 'C', { hCount });
    const skipped = drawHydrogensIn(doc, [c.id], RDKit);
    assert.equal(skipped.length, 0, `CH${hCount}: its H drawn`);
    assert.equal(doc.atoms.size, 1 + hCount, `CH${hCount}: ${hCount} H atoms`);
    const electrons = electronsByAtom(doc).get(c.id);
    assert.equal(electrons.hydrogens, 0, `CH${hCount}: no H left implicit`);
    assert.equal(electrons.radicalCode, radicalCode, `CH${hCount}: its electrons as they were`);
  }
});
