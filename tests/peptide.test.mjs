// Peptides typed by their sequence (chem/peptide.js): three-letter and one-letter codes, what is not a sequence,
// each residue the same molecule as its amino acid template (L, stereo included), whole peptides as RDKit and
// CIP read them.
// Run: npm test
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
await import('../scripts/node/setup.mjs'); // (RDKit's WebAssembly for the layout, as Vite gives it)
const { MOST_RESIDUES, peptideMolfile, peptideOf } = await import('../src/chem/peptide.js');
const { readMolfile } = await import('../src/io/molfile.js');
const { drawingProblems } = await import('../src/chem/clean.js');
import { AMINO_ACID_CODES } from '../src/chem/searchParts.js';
import { TEMPLATES } from '../src/chem/templates.js';

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
const canonical = (smiles) => {
  const mol = RDKit.get_mol(smiles);
  assert.ok(mol, `RDKit reads ${smiles}`);
  try {
    return mol.get_smiles();
  } finally {
    mol.delete();
  }
};
// the CIP labels of a molecule's stereocentres, in atom order (N → C here)
const cip = (smiles) => {
  const mol = RDKit.get_mol(smiles);
  try {
    return JSON.parse(mol.get_stereo_tags()).CIP_atoms.map(([, label]) => label.replace(/[()]/g, ''));
  } finally {
    mol.delete();
  }
};

test('sequences: three-letter in any case with H- and -OH, one-letter in capitals; what is not one', () => {
  assert.deepEqual(peptideOf('Ala-Gly-Ser').codes, ['Ala', 'Gly', 'Ser']);
  assert.deepEqual(peptideOf('H-Ala-Gly-Ser-OH').codes, ['Ala', 'Gly', 'Ser']);
  assert.deepEqual(peptideOf('ala-GLY-sEr').codes, ['Ala', 'Gly', 'Ser']);
  assert.equal(peptideOf('Ala-Gly').one, false);
  assert.deepEqual(peptideOf('AGS'), { ...peptideOf('Ala-Gly-Ser'), one: true });
  assert.deepEqual(peptideOf('CCC').codes, ['Cys', 'Cys', 'Cys']); // (also propane: the search bar offers both)
  for (const text of ['Ala', 'Ala-', 'Ala-Xyz', 'Ala--Gly', 'ala gly', 'AG', 'ags', 'ABC', 'Ala-Gly-OMe', 'H-Ala', 'Ala->Gly', '']) {
    assert.equal(peptideOf(text), null, text);
  }
});

test('each residue is its amino acid template: the same molecule, L', () => {
  const templates = new Map(TEMPLATES.find(([group]) => group === 'Amino acids')[1].map(([name, smiles]) => [name, smiles]));
  for (const [name, [three]] of Object.entries(AMINO_ACID_CODES)) {
    // the residue alone, as H-Xxx-OH: Xxx-Gly with the glycine's NCC(=O) taken off (a sequence has two residues at least)
    const alone = peptideOf(`${three}-Gly`).smiles.replace(/NCC\(=O\)O$/, 'O');
    assert.equal(canonical(alone), canonical(templates.get(name)), name);
  }
});

test('whole peptides: glycylalanine as OPSIN reads it, every Cα S but cysteine R, a long one refused', () => {
  assert.equal(canonical(peptideOf('Gly-Ala').smiles), canonical('NCC(=O)N[C@@H](C)C(=O)O'));
  // aspartame without its methyl ester: L-Asp-L-Phe
  assert.equal(canonical(peptideOf('Asp-Phe').smiles), canonical('N[C@@H](CC(=O)O)C(=O)N[C@@H](Cc1ccccc1)C(=O)O'));
  // proline in the middle and at the ends: its ring on its own N, the peptide bond to it
  assert.equal(canonical(peptideOf('PGP').smiles), canonical('O=C([C@@H]1CCCN1)NCC(=O)N1CCC[C@H]1C(=O)O'));
  assert.deepEqual(cip(peptideOf('Ala-Cys-Ser').smiles), ['S', 'R', 'S']);
  // threonine and isoleucine: two stereocentres each, (2S,3R) and (2S,3S)
  assert.deepEqual(cip(peptideOf('Thr-Ile').smiles), ['S', 'R', 'S', 'S']);
  const all = Object.values(AMINO_ACID_CODES).map(([three]) => three).join('-');
  assert.equal(peptideOf(all).codes.length, 20);
  assert.ok(peptideOf(all).smiles && !peptideOf(all).tooLong);
  const long = peptideOf(`${all}-Gly`);
  assert.equal(long.codes.length, MOST_RESIDUES + 1);
  assert.equal(long.tooLong, true);
  assert.equal(long.smiles, null);
});

test('laid out as textbooks draw it: a clean straight zigzag, H2N on the left, the acid on the right', async () => {
  for (const sequence of ['Gly-Ala', 'Ala-Gly-Ser', 'Tyr-Gly-Gly-Phe-Met', 'Asn-Gln-Lys-Trp', 'Pro-Gly-Ala', 'ACDEFGHIK']) {
    const { doc, atomIds } = readMolfile(await peptideMolfile(peptideOf(sequence)));
    assert.deepEqual(drawingProblems(doc, atomIds), { crossings: 0, overlaps: 0 }, sequence);
    // the ends: the N-terminal N (the SMILES's first atom) left of the acid's OH (its last), the backbone running
    // left to right, its length along x
    const atoms = atomIds.map((id) => doc.atoms.get(id));
    // (in bond lengths: the N–Cα bond's, as olomol scales the molfile)
    const bond = Math.hypot(atoms[1].x - atoms[0].x, atoms[1].y - atoms[0].y);
    const span = peptideOf(sequence).codes.length * 3 * Math.cos(Math.PI / 6);
    assert.ok(Math.abs((atoms.at(-1).x - atoms[0].x) / bond - span) < 1e-2, `${sequence}: N on the left, the OH on the right, the zigzag straight`);
  }
});

test('an inner proline bends the chain, clean', async () => {
  for (const sequence of ['Gly-Pro-Phe-Lys', 'Ala-Pro-Gly-Pro', 'Arg-Pro-Pro-Gly-Phe-Ser-Pro-Phe-Arg', 'Gly-Ala-Ser-Thr-Ile']) {
    const molfile = await peptideMolfile(peptideOf(sequence));
    const { doc, atomIds } = readMolfile(molfile);
    assert.deepEqual(drawingProblems(doc, atomIds), { crossings: 0, overlaps: 0 }, sequence);
    // still the peptide, stereo included
    assert.equal(canonical(molfile), canonical(peptideOf(sequence).smiles), `${sequence}: the same peptide`);
  }
});

test('at pH 7: NH3+ and COO− at the ends, Lys and Arg protonated, Asp and Glu not, His neutral; still L; laid out clean', async () => {
  assert.equal(canonical(peptideOf('Ala-Gly-Ser').ph7), canonical('[NH3+][C@@H](C)C(=O)NCC(=O)N[C@@H](CO)C(=O)[O-]'));
  // a proline first: its ring N an ammonium, two H
  assert.equal(canonical(peptideOf('Pro-Gly').ph7), canonical('[NH2+]1CCC[C@H]1C(=O)NCC(=O)[O-]'));
  // each charged side chain, and the charge of the whole: Lys +1, Arg +1, Asp −1, Glu −1, the ends +1 −1, His 0
  const charges = (smiles) => {
    const mol = RDKit.get_mol(smiles);
    try {
      return JSON.parse(mol.get_json()).molecules[0].atoms.map((atom) => atom.chg ?? 0).filter(Boolean);
    } finally {
      mol.delete();
    }
  };
  const all = charges(peptideOf('Lys-Arg-Asp-Glu-His-Cys-Tyr').ph7);
  assert.equal(all.filter((c) => c > 0).length, 3, 'NH3+, Lys, Arg');
  assert.equal(all.filter((c) => c < 0).length, 3, 'Asp, Glu, COO−');
  assert.equal(all.reduce((sum, c) => sum + c, 0), 0);
  // the stereo as in the neutral form
  assert.deepEqual(cip(peptideOf('Ala-Cys-Ser').ph7), ['S', 'R', 'S']);
  // laid out like the neutral form: the backbone template matches the charged ends too
  for (const sequence of ['Ala-Gly-Ser', 'Lys-Asp-Arg-Glu', 'Arg-Pro-Pro-Gly-Phe-Ser-Pro-Phe-Arg']) {
    const molfile = await peptideMolfile(peptideOf(sequence), { ph7: true });
    const { doc, atomIds } = readMolfile(molfile);
    assert.deepEqual(drawingProblems(doc, atomIds), { crossings: 0, overlaps: 0 }, sequence);
    assert.equal(canonical(molfile), canonical(peptideOf(sequence).ph7), `${sequence}: the same peptide at pH 7`);
  }
});
