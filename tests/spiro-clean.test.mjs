// Spiro rings on chairs and Haworth projections (chem/groupPlacing.js), and clean or refuse (chem/clean.js): the chair
// and Haworth tools draw a molecule only if it keeps its stereo and gains no crossing bonds or atoms on each other.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { ringToChair } from '../src/chem/toChair.js';
import { toHaworth } from '../src/chem/toHaworth.js';
import { toNewman } from '../src/chem/toNewman.js';
import { readChair, ringFlip } from '../src/chem/ringFlip.js';
import { addsProblems } from '../src/chem/clean.js';
import { readMolfile, writeMolfile } from '../src/io/molfile.js';
import { smallestRings } from '../src/model/graph.js';

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
const canonical = (smiles) => {
  const mol = RDKit.get_mol(smiles);
  try { return mol.get_smiles(); } finally { mol.delete(); }
};
const smilesOf = (doc) => {
  const mol = RDKit.get_mol(writeMolfile(doc).molfile, JSON.stringify({ removeHs: true }));
  try { return canonical(mol.get_smiles()); } finally { mol.delete(); }
};
const fromSmiles = (smiles) => {
  const mol = RDKit.get_mol(smiles);
  mol.set_new_coords();
  const doc = readMolfile(mol.get_molblock()).doc;
  mol.delete();
  return doc;
};
// the six-membered ring of single bonds with a spiro atom on it
const spiroSix = (doc) => {
  const rings = [...smallestRings(doc).values()];
  return rings.find((r) => r.length === 6 && rings.some((q) => q !== r && q.filter((id) => r.includes(id)).length === 1));
};
const moved = (doc, at) => {
  const out = structuredClone(doc);
  for (const [id, [x, y]] of at(1)) Object.assign(out.atoms.get(id), { x, y });
  return out;
};

// a cyclohexane with a 1,2,4-trioxolane on it as a spiro ring, cis/trans across the ring (ChEMBL592013), and a
// 1,3-dioxolane on a 4-tert-butylcyclohexane
const SPIRO = ['O=C(NC[C@H]1CC[C@]2(CC1)OO[C@]1(O2)C2CC3CC(C2)CC1C3)c1c[nH]cn1', 'CC(C)(C)C1CCC2(CC1)OCCO2'];

test('a spiro ring on a chair: its two bonds axial and equatorial, the same molecule; read, and flipped', () => {
  for (const smiles of SPIRO) {
    const doc = fromSmiles(smiles);
    const ring = spiroSix(doc);
    const made = ringToChair(RDKit, doc, ring);
    assert.ok(!made.error, `${smiles}: ${made.error}`);
    assert.equal(smilesOf(made.doc), canonical(smiles), `${smiles}: the same molecule`);
    assert.ok(!addsProblems(doc, made.doc, [...made.doc.atoms.keys()]), `${smiles}: clean`);
    const read = readChair(made.doc, ring);
    assert.ok(!read.error, `${smiles}: read as a chair (${read.error})`);
    const spiro = read.groups.filter((g) => g.spiro);
    assert.equal(spiro.length, 2, `${smiles}: the spiro atom's two bonds read as two groups`);
    assert.deepEqual(spiro.map((g) => g.slot).sort(), ['axial', 'equatorial'], `${smiles}: one axial, one equatorial`);
    const flip = ringFlip(made.doc, ring);
    assert.ok(!flip.error, `${smiles}: flips (${flip.error})`);
    assert.equal(smilesOf(moved(made.doc, flip.at)), canonical(smiles), `${smiles}: flipped, the same molecule`);
  }
});

test('a spiro ring on a Haworth projection: beside the ring, the same molecule, clean; flat again', async () => {
  for (const smiles of SPIRO) {
    const doc = fromSmiles(smiles);
    const ring = spiroSix(doc);
    const made = await toHaworth(RDKit, doc, ring[0]);
    if (made.error) {
      assert.equal(made.error, 'unclear', `${smiles}: refused only as unclear (${made.error})`);
      continue;
    }
    assert.equal(smilesOf(made.doc), canonical(smiles), `${smiles}: the same molecule`);
    assert.ok(!addsProblems(doc, made.doc, made.atoms), `${smiles}: clean`);
    const flat = await toHaworth(RDKit, made.doc, ring[0]);
    assert.ok(!flat.error || flat.error === 'unclear', `${smiles}: flat again (${flat.error})`);
    if (!flat.error) assert.equal(smilesOf(flat.doc), canonical(smiles), `${smiles}: flat, the same molecule`);
  }
});

test('a Newman projection along a ring bond of a chair with a spiro ring: refused, with its own reason', async () => {
  const smiles = SPIRO[1];
  const doc = fromSmiles(smiles);
  const ring = spiroSix(doc);
  const chair = ringToChair(RDKit, doc, ring);
  assert.ok(!chair.error, chair.error);
  const bond = [...chair.doc.bonds.values()].find((b) => ring.includes(b.a) && ring.includes(b.b));
  const made = await toNewman(RDKit, chair.doc, bond.id, bond.a);
  assert.equal(made.error, 'spiro');
});

test('clean or refuse: what the chair and Haworth tools draw has no more crossings or overlaps than they were given', async () => {
  // drug-like molecules with a six-membered ring and large groups on it (from B7's ChEMBL sample)
  for (const smiles of [
    'C=C1CC[C@H](CC[C@@H]2CC[C@]3(OC2)O[C@@]2(O)CC[C@]3(C)OC2(C)C)C(C)(C)[C@H]1C/C=C1/C(=O)OC[C@H]1O',
    'Nc1ncc(-c2ccc(C(=O)N[C@@H](CO)c3cccc(Cl)c3)cc2F)nc1[C@H]1CC[C@H](NC(=O)OC)CC1',
    ...SPIRO,
  ]) {
    const doc = fromSmiles(smiles);
    const rings = [...smallestRings(doc).values()].filter((r) => r.length === 6);
    for (const ring of rings) {
      const chair = ringToChair(RDKit, doc, ring);
      if (!chair.error) assert.ok(!addsProblems(doc, chair.doc, [...chair.doc.atoms.keys()]), `${smiles}: a chair drawn is clean`);
      const haworth = await toHaworth(RDKit, doc, ring[0]);
      if (!haworth.error) assert.ok(!addsProblems(doc, haworth.doc, haworth.atoms), `${smiles}: a Haworth projection drawn is clean`);
    }
  }
});
