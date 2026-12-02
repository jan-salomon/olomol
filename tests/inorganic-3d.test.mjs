// Inorganic molecules RDKit refuses or misreads, in 3D: a halogen with more than one bond (ClF3, BrF5, IF7, ClO2)
// read as written where RDKit refuses it (readMolOrAsWritten), so that Turn in 3D, 3D models and Redraw reach the
// VSEPR builder; the p block's metals shaped by their lone pair (SnCl2 bent, SbCl3 a pyramid); Ge, Sn, Pb with two
// bonds pasted as SMILES without RDKit's two unpaired electrons; the XYZ export's VSEPR molecules by UFF.
// Run: npm test
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { readMol, readMolOrAsWritten } from '../src/io/readMol.js';
import { readMolfile, writeMolfile } from '../src/io/molfile.js';
import { buildComplex, hasMainGroupCentre } from '../src/layout/threeD.js';
import { electronsByAtom } from '../src/chem/valence.js';

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();

// a molecule as the 3D engine gets it (describeMolecule's fields), from a SMILES read without RDKit's checks
function molecule(smiles) {
  const mol = RDKit.get_mol(smiles, JSON.stringify({ sanitize: false }));
  mol.set_new_coords();
  const { doc } = readMolfile(mol.get_molblock());
  mol.delete();
  for (const atom of doc.atoms.values()) atom.radical = 0; // (as drawn: no radical set)
  const { molfile, atomIds } = writeMolfile(doc);
  const electrons = electronsByAtom(doc);
  return {
    elements: atomIds.map((id) => doc.atoms.get(id).el), lonePairs: atomIds.map((id) => electrons.get(id).lonePairs), molfile,
    unpaired: atomIds.map((id) => (electrons.get(id).radicalCode === 1 ? 0 : electrons.get(id).unpaired ?? 0)),
    points: atomIds.map((id) => [doc.atoms.get(id).x, doc.atoms.get(id).y]),
    links: [...doc.bonds.values()].map((b) => ({ a: atomIds.indexOf(b.a), b: atomIds.indexOf(b.b), order: b.order })),
  };
}
const angleAt = (points, c, i, j) => {
  const [u, v] = [i, j].map((k) => points[k].map((x, n) => x - points[c][n]));
  return Math.round((Math.acos(u.reduce((s, x, n) => s + x * v[n], 0) / Math.hypot(...u) / Math.hypot(...v)) * 180) / Math.PI);
};

test('a halogen with more than one bond: read as written where RDKit refuses it; anything else as before', () => {
  for (const smiles of ['FCl(F)F', 'FBr(F)(F)(F)F', 'FI(F)(F)(F)(F)(F)F', 'O=[Cl]=O']) {
    const { molfile } = writeMolfile(readMolfile(RDKit.get_mol(smiles, JSON.stringify({ sanitize: false })).get_molblock()).doc);
    assert.throws(() => readMol(RDKit, molfile), /RDKit cannot read/, `${smiles}: RDKit refuses it`);
    const mol = readMolOrAsWritten(RDKit, molfile);
    assert.ok(mol, smiles);
    mol.delete();
  }
  // a molecule RDKit reads: read by it, checked (its aromaticity found)
  const benzene = readMolOrAsWritten(RDKit, 'C1=CC=CC=C1');
  assert.equal(benzene.get_smiles(), 'c1ccccc1');
  benzene.delete();
  // any other error: thrown as before (a carbon with five bonds)
  assert.throws(() => readMolOrAsWritten(RDKit, 'CC(C)(C)(C)C'), /RDKit cannot read/);
});

test('the halogen fluorides by VSEPR: ClF5 and BrF5 square pyramids, IF7 a pentagonal bipyramid', () => {
  const shapes = {
    'FCl(F)(F)(F)F': [90, 90, 90, 90, 90, 90, 90, 90, 180, 180],
    'FBr(F)F': [90, 90, 180],
    'FI(F)(F)(F)(F)(F)F': [72, 72, 72, 72, 72, ...Array(10).fill(90), 144, 144, 144, 144, 144, 180],
  };
  for (const [smiles, expected] of Object.entries(shapes)) {
    const m = molecule(smiles);
    assert.ok(hasMainGroupCentre(m), `${smiles}: built round its centre`);
    const { points, metal: c } = buildComplex(m);
    const around = m.links.map((l) => (l.a === c ? l.b : l.a));
    const angles = around.flatMap((i, k) => around.slice(k + 1).map((j) => angleAt(points, c, i, j))).sort((p, q) => p - q);
    assert.deepEqual(angles, expected, smiles);
  }
  assert.ok(!hasMainGroupCentre(molecule('CCO')), 'ethanol: a conformer');
});

test('the p block\'s metals with a lone pair shaped by it: SnCl2 bent, SbCl3 and BiCl3 pyramids; SnCl4, AlCl3 as before', () => {
  const bent = molecule('Cl[Sn]Cl');
  assert.equal(bent.lonePairs[bent.elements.indexOf('Sn')], 1);
  const sn = buildComplex(bent);
  const [a, b] = bent.links.map((l) => (l.a === sn.metal ? l.b : l.a));
  assert.ok(angleAt(sn.points, sn.metal, a, b) < 150, `SnCl2 bent (${angleAt(sn.points, sn.metal, a, b)}°)`);
  for (const smiles of ['Cl[Sb](Cl)Cl', 'Cl[Bi](Cl)Cl']) {
    const m = molecule(smiles);
    const { points, metal: c } = buildComplex(m);
    const around = m.links.map((l) => (l.a === c ? l.b : l.a));
    const angles = around.flatMap((i, k) => around.slice(k + 1).map((j) => angleAt(points, c, i, j)));
    assert.ok(angles.every((x) => x < 115), `${smiles}: a pyramid (${angles})`);
  }
  const planar = molecule('Cl[Al](Cl)Cl');
  const al = buildComplex(planar);
  const around = planar.links.map((l) => (l.a === al.metal ? l.b : l.a));
  assert.deepEqual(around.flatMap((i, k) => around.slice(k + 1).map((j) => angleAt(al.points, al.metal, i, j))), [120, 120, 120]);
});

test('pasted SMILES: Ge, Sn, Pb with two bonds without RDKit\'s two unpaired electrons; other radicals kept', async () => {
  await import('../scripts/node/setup.mjs');
  const { smilesToMolfile } = await import('../src/io/rdkit.js');
  for (const smiles of ['Cl[Sn]Cl', 'Cl[Pb]Cl', 'Cl[Ge]Cl']) assert.doesNotMatch(await smilesToMolfile(smiles), /M {2}RAD/, smiles);
  for (const [smiles, rad] of [['[CH2]', /M {2}RAD {2}1 {3}1 {3}3/], ['[Cl]', /M {2}RAD {2}1 {3}1 {3}2/], ['[CH3]', /M {2}RAD {2}1 {3}1 {3}2/]]) {
    assert.match(await smilesToMolfile(smiles), rad, smiles);
  }
  // tin(IV): four bonds, nothing to drop
  assert.doesNotMatch(await smilesToMolfile('Cl[Sn](Cl)(Cl)Cl'), /M {2}RAD/);
});

// the angles at the centre between atoms of these elements: 'O-F' -> sorted angles
function anglesAt(m, built, centreEl) {
  const c = m.elements.indexOf(centreEl);
  const around = m.links.filter((l) => l.a === c || l.b === c).map((l) => (l.a === c ? l.b : l.a));
  const out = {};
  around.forEach((i, k) => around.slice(k + 1).forEach((j) => {
    const key = [m.elements[i], m.elements[j]].sort().join('-');
    (out[key] ??= []).push(angleAt(built.points, c, i, j));
  }));
  for (const key of Object.keys(out)) out[key].sort((p, q) => p - q);
  return out;
}

test('Gillespie: the larger domains take the places with fewer neighbours at 90°, whatever the drawing', () => {
  // XeOF4: the O apical, opposite the lone pair: O–Xe–F all 90°, F–Xe–F 90° and 180°
  const xeof4 = molecule('O=[Xe](F)(F)(F)F');
  assert.deepEqual(anglesAt(xeof4, buildComplex(xeof4), 'Xe')['F-O'], [90, 90, 90, 90]);
  // SOF4: the O equatorial (a trigonal bipyramid): O–S–F 90, 90, 120, 120
  const sof4 = molecule('O=S(F)(F)(F)F');
  assert.deepEqual(anglesAt(sof4, buildComplex(sof4), 'S')['F-O'], [90, 90, 120, 120]);
  // XeO2F2 (a seesaw): the F axial, F–Xe–F 180°
  const xeo2f2 = molecule('O=[Xe](=O)(F)F');
  assert.deepEqual(anglesAt(xeo2f2, buildComplex(xeo2f2), 'Xe')['F-F'], [180]);
  // PhICl2 (T-shaped): the phenyl on the stem, Cl–I–Cl 180°
  const phicl2 = molecule('ClI(Cl)c1ccccc1');
  assert.deepEqual(anglesAt(phicl2, buildComplex(phicl2, { anyLigands: true }), 'I')['Cl-Cl'], [180]);
  // PCl2F3 (a trigonal bipyramid): two F axial, F–P–F 180° once
  const pcl2f3 = molecule('FP(F)(F)(Cl)Cl');
  assert.ok(anglesAt(pcl2f3, buildComplex(pcl2f3), 'P')['F-F'].includes(180));
});

test('VSEPR: an unpaired electron a domain (ClO2 bent, built round its Cl); XeF6 a distorted octahedron, not a pentagonal pyramid', () => {
  const clo2 = molecule('O=[Cl]=O');
  assert.ok(hasMainGroupCentre(clo2), 'ClO2: built round its Cl');
  assert.deepEqual(anglesAt(clo2, buildComplex(clo2), 'Cl')['O-O'], [109]);
  const xef6 = molecule('F[Xe](F)(F)(F)(F)F');
  const angles = anglesAt(xef6, buildComplex(xef6), 'Xe')['F-F'];
  // (a pentagonal pyramid: five 72°, five 144°; the distorted octahedron: three F roughly trans, the face the pair
  // caps opened beyond 90°, the opposite one closed below it)
  assert.ok(!angles.includes(72) && angles.filter((a) => a > 150).length === 3, `three F roughly trans, no pentagon (${angles})`);
  assert.ok(angles.filter((a) => a > 100 && a < 120).length === 3, `the face the pair caps opened (${angles})`);
});

test('nickel: square only as nickel(II) with carbon donors ([Ni(CN)4]2-); Ni(CO)4, nickel(0), d10, a tetrahedron', () => {
  // (`arrows`: its bonds to the metal coordination arrows, as pasted with -> they are; RDKit's molblock writes them plain)
  const shape = (smiles, arrows = false) => {
    const m = molecule(smiles);
    if (arrows) {
      const ni = m.elements.indexOf('Ni');
      m.links = m.links.map((l) => (l.a === ni || l.b === ni ? { ...l, kind: 'dative' } : l));
    }
    const { points, metal: c } = buildComplex(m);
    const around = m.links.filter((l) => l.a === c || l.b === c).map((l) => (l.a === c ? l.b : l.a));
    return around.flatMap((i, k) => around.slice(k + 1).map((j) => angleAt(points, c, i, j))).sort((p, q) => p - q);
  };
  assert.deepEqual(shape('N#C[Ni-2](C#N)(C#N)C#N'), [90, 90, 90, 90, 180, 180]);
  assert.ok(shape('[O+]#[C-]->[Ni](<-[C-]#[O+])(<-[C-]#[O+])<-[C-]#[O+]', true).every((a) => a > 100 && a < 120), 'Ni(CO)4 a tetrahedron');
  // a phenyl on an ordinary bond, phosphines too: nickel(II), square (trans-NiCl(Ph)(PMe3)2)
  assert.deepEqual(shape('Cl[Ni](c1ccccc1)(P(C)(C)C)P(C)(C)C').filter((a) => a > 150).length, 2);
});
