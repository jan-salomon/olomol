// A molecule drawn as its Newman projection along a bond (chem/toNewman.js, the Newman projection tool): the same
// molecule (SMILES with its stereo), staggered with the largest groups anti, the front's up and the back's down, the
// end chosen in front, every atom kept with its id; and what is refused.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { toNewman } from '../src/chem/toNewman.js';
import { isEndOn } from '../src/chem/newman.js';
import { readMolfile, writeMolfile } from '../src/io/molfile.js';

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();

const fromSmiles = (smiles) => {
  const mol = RDKit.get_mol(smiles);
  mol.set_new_coords();
  const doc = readMolfile(mol.get_molblock()).doc;
  mol.delete();
  return doc;
};
const canonical = (smiles) => {
  const mol = RDKit.get_mol(smiles);
  try { return mol.get_smiles(); } finally { mol.delete(); }
};
// the drawing's SMILES as RDKit reads it (the Newman projection read as the molecule it shows)
const smilesOf = (doc) => {
  const mol = RDKit.get_mol(writeMolfile(doc).molfile, JSON.stringify({ removeHs: false }));
  try { return canonical(mol.get_smiles()); } finally { mol.delete(); }
};
// atom ids in SMILES order (readMolfile keeps the molfile's order)
const idsOf = (doc) => [...doc.atoms.keys()];
const bondBetween = (doc, a, b) => [...doc.bonds.values()].find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
const groupsOf = (doc, end, other) => [...doc.bonds.values()].filter((b) => (b.a === end || b.b === end) && b.a !== other && b.b !== other)
  .map((b) => doc.atoms.get(b.a === end ? b.b : b.a));

// the SMILES, and the two ends' atom indices (0-based, in SMILES order): front first
const cases = [
  ['CCCC', 1, 2, 'butane'],
  ['C[C@@H](Br)[C@@H](Br)C', 1, 3, '(2R,3R)-2,3-dibromobutane'],
  ['C[C@@H](Br)[C@H](Br)C', 1, 3, 'meso-2,3-dibromobutane'],
  ['C[C@@H](O)[C@H](N)C(=O)O', 1, 3, 'L-threonine, C3 in front'],
  ['C[C@@H](O)[C@H](N)C(=O)O', 3, 1, 'L-threonine, C2 in front'],
  ['CN[C@@H](C)[C@H](O)c1ccccc1', 2, 4, '(−)-ephedrine along C1–C2'],
  ['CC[C@H](C)CC1CCCCC1', 2, 4, 'a cyclohexylmethyl group, kept as drawn'],
  ['ClCCCl', 1, 2, '1,2-dichloroethane'],
];

test('Newman projections from molecules: the same stereoisomer, staggered, the largest groups anti, every atom kept', async () => {
  for (const [smiles, i, j, name] of cases) {
    const doc = fromSmiles(smiles);
    const ids = idsOf(doc);
    const [front, back] = [ids[i], ids[j]];
    const bond = bondBetween(doc, front, back);
    const made = await toNewman(RDKit, doc, bond.id, front);
    assert.ok(!made.error, `${name}: ${made.error}`);
    // the same molecule, stereo included
    assert.equal(smilesOf(made.doc), canonical(smiles), `${name}: the same stereoisomer`);
    // the bond seen end on, the front one first
    const axle = made.doc.bonds.get(bond.id);
    assert.ok(isEndOn(made.doc, axle), `${name}: seen end on`);
    assert.equal(axle.a, front, `${name}: the chosen end in front`);
    // three groups on each, the hydrogens drawn
    const centre = made.doc.atoms.get(front);
    const f = groupsOf(made.doc, front, back);
    const b = groupsOf(made.doc, back, front);
    assert.equal(f.length, 3, `${name}: three groups in front`);
    assert.equal(b.length, 3, `${name}: three groups at the back`);
    // the largest group (a non-H; the heaviest first atom among equals) straight up in front, straight down at the back
    const up = f.reduce((p, q) => (q.y < p.y ? q : p));
    const down = b.reduce((p, q) => (q.y > p.y ? q : p));
    assert.ok(Math.abs(up.x - centre.x) < 1e-6 && up.y < centre.y, `${name}: a front group straight up`);
    assert.ok(Math.abs(down.x - centre.x) < 1e-6 && down.y > centre.y, `${name}: a back group straight down`);
    assert.notEqual(up.el, 'H', `${name}: not an H up in front`);
    assert.notEqual(down.el, 'H', `${name}: not an H down at the back`);
    // every atom of the drawing kept, with its id; only hydrogens added
    for (const id of ids) assert.ok(made.doc.atoms.has(id), `${name}: atom ${id} kept`);
    assert.ok(made.added.every((id) => made.doc.atoms.get(id).el === 'H'), `${name}: only H added`);
  }
});

test('Newman projections: the end clicked is the one in front, either way round', async () => {
  const smiles = 'C[C@@H](Br)[C@@H](Cl)C';
  const doc = fromSmiles(smiles);
  const ids = idsOf(doc);
  const bond = bondBetween(doc, ids[1], ids[3]);
  for (const front of [ids[1], ids[3]]) {
    const made = await toNewman(RDKit, doc, bond.id, front);
    assert.ok(!made.error, made.error);
    assert.equal(made.doc.bonds.get(bond.id).a, front);
    assert.equal(smilesOf(made.doc), canonical(smiles));
  }
});

test('Newman projections refused: a double bond, next to one, in a ring, to a ring atom, a stereocentre without its side, seen end on already', async () => {
  const errorOf = async (smiles, i, j) => {
    const doc = fromSmiles(smiles);
    const ids = idsOf(doc);
    return (await toNewman(RDKit, doc, bondBetween(doc, ids[i], ids[j]).id, ids[i])).error;
  };
  assert.equal(await errorOf('CC=CC', 1, 2), 'bond'); // the double bond itself
  assert.equal(await errorOf('CC(=O)C', 0, 1), 'bond'); // a carbonyl carbon: three groups, one on a double bond
  assert.equal(await errorOf('C1CCCCC1', 0, 1), 'ring'); // (drawn flat: not a chair)
  assert.equal(await errorOf('CC(Br)C(Br)C', 1, 3), 'open');
  assert.equal(await errorOf('CC[C@H](C)C1CCCCC1', 2, 4), 'ringEnd'); // a bond to a ring carbon
  // the result, clicked again
  const doc = fromSmiles('CCCC');
  const ids = idsOf(doc);
  const bond = bondBetween(doc, ids[1], ids[2]);
  const made = await toNewman(RDKit, doc, bond.id, ids[1]);
  assert.equal((await toNewman(RDKit, made.doc, bond.id, ids[1])).error, 'already');
});

test('Newman projections seen from the other side and turned by any angle: the same stereoisomer, the labels apart', async () => {
  const { otherSide, setBackAngle, dihedralDrawn, groupsAround, labelHalf } = await import('../src/chem/newman.js');
  const { bondsByAtom } = await import('../src/model/doc.js');
  const { turnHalf } = await import('../src/arrange/align.js');
  for (const [smiles, i, j, name] of cases) {
    const doc = fromSmiles(smiles);
    const ids = idsOf(doc);
    const bond = bondBetween(doc, ids[i], ids[j]);
    const made = (await toNewman(RDKit, doc, bond.id, ids[i])).doc;
    // from the other side: the back carbon in front, the same molecule
    const turn = otherSide(made, made.bonds.get(bond.id));
    const seen = structuredClone(made);
    turnHalf(seen, turn.atoms, true, turn.centre);
    // (where the turn ends: where the change put them)
    for (const [id, [x, y]] of turn.at(1)) assert.ok(Math.abs(seen.atoms.get(id).x - x) < 1e-9 && Math.abs(seen.atoms.get(id).y - y) < 1e-9, `${name}: the turn ends where the change is`);
    assert.equal(seen.bonds.get(bond.id).a, ids[j], `${name}: the other carbon in front`);
    assert.equal(smilesOf(seen), canonical(smiles), `${name}: the same stereoisomer from the other side`);
    // and back again: as it was
    const again = otherSide(seen, seen.bonds.get(bond.id));
    turnHalf(seen, again.atoms, true, again.centre);
    for (const [id, atom] of made.atoms) assert.ok(Math.abs(seen.atoms.get(id).x - atom.x) < 1e-9 && Math.abs(seen.atoms.get(id).y - atom.y) < 1e-9, `${name}: twice round, as it was`);
    // turned by any angle: the dihedral as set, the same molecule, no back label on a front label
    for (const degrees of [0, 15, 45, 100, 120, 200, 240, 333]) {
      const turned = structuredClone(made);
      const axle = turned.bonds.get(bond.id);
      assert.ok(setBackAngle(turned, axle, degrees), `${name}: turns`);
      const raw = dihedralDrawn(turned, axle).raw;
      assert.ok(Math.abs(((raw - degrees + 540) % 360) - 180) < 1e-6, `${name}: ${degrees}° as set (${raw})`);
      assert.equal(smilesOf(turned), canonical(smiles), `${name}: the same stereoisomer at ${degrees}°`);
      const byAtom = bondsByAtom(turned);
      const box = (id) => {
        const a = turned.atoms.get(id);
        const [w, h] = labelHalf(turned, id, byAtom);
        return { x: a.x, y: a.y, w, h };
      };
      const labelled = (id) => { const a = turned.atoms.get(id); return a.el !== 'C' || [...turned.bonds.values()].filter((b) => b.a === id || b.b === id).length === 1; };
      for (const f of groupsAround(turned, axle, 'front').filter((g) => labelled(g.atom))) {
        for (const k of groupsAround(turned, axle, 'back').filter((g) => labelled(g.atom))) {
          const [p, q] = [box(f.atom), box(k.atom)];
          assert.ok(Math.abs(p.x - q.x) >= p.w + q.w - 1e-9 || Math.abs(p.y - q.y) >= p.h + q.h - 1e-9, `${name}: at ${degrees}° the labels of ${f.atom} and ${k.atom} apart`);
        }
      }
    }
  }
});

test('A chair seen along a ring bond: cyclohexane along C1–C2 and C5–C4, the same stereoisomer, each group axial or equatorial as in the chair', async () => {
  const { ringToChair } = await import('../src/chem/toChair.js');
  const { readChair } = await import('../src/chem/ringFlip.js');
  const { smallestRings } = await import('../src/model/graph.js');
  const chairOf = (smiles) => {
    const mol = RDKit.get_mol(smiles);
    const doc = readMolfile(mol.get_molblock()).doc;
    mol.delete();
    const ring = [...smallestRings(doc).values()].find((r) => r.length === 6);
    const made = ringToChair(RDKit, doc, ring);
    assert.ok(!made.error, `${smiles}: a chair (${made.error})`);
    return { doc: made.doc, ring };
  };
  const chairs = [
    ['CC1CCCCC1', 'methylcyclohexane'],
    ['C[C@H]1CCCC[C@@H]1C', 'cis-1,2-dimethylcyclohexane'],
    ['C[C@H]1CCCC[C@H]1C', 'trans-1,2-dimethylcyclohexane'],
    ['C[C@H]1CC[C@H](C)CC1', 'trans-1,4-dimethylcyclohexane'],
    ['CC(C)[C@@H]1CC[C@@H](C)C[C@H]1O', '(−)-menthol'],
    ['OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O', 'β-D-glucopyranose'],
  ];
  const done = new Set();
  for (const [smiles, name] of chairs) {
    const { doc, ring } = chairOf(smiles);
    const read = readChair(doc, ring);
    const slotOf = new Map(read.groups.map((g) => [g.first, g.slot]));
    // every ring bond between two carbons, from either end
    for (let k = 0; k < 6; k++) {
      const [p, q] = [ring[k], ring[(k + 1) % 6]];
      if (doc.atoms.get(p).el !== 'C' || doc.atoms.get(q).el !== 'C') continue;
      const bond = bondBetween(doc, p, q);
      const made = await toNewman(RDKit, doc, bond.id, p);
      done.add(name);
      const order = Array.from({ length: 6 }, (_, n) => ring[(k + n) % 6]);
      const betweenOf = (g) => g.ring === order[2] || g.ring === order[5];
      assert.ok(!made.error, `${name}, along ${p}–${q}: ${made.error}`);
      assert.equal(smilesOf(made.doc), canonical(smiles), `${name}, along ${p}–${q}: the same stereoisomer`);
      const endOn = [...made.doc.bonds.values()].filter((b) => isEndOn(made.doc, b));
      assert.equal(endOn.length, 2, `${name}, along ${p}–${q}: two bonds seen end on`);
      assert.ok(endOn.some((b) => b.a === p && b.b === q), `${name}, along ${p}–${q}: the clicked end in front`);
      for (const id of doc.atoms.keys()) assert.ok(made.doc.atoms.has(id), `${name}: atom ${id} kept`);
      // axial: straight up or down on the page; equatorial: not
      for (const g of read.groups) {
        const [r, f] = [made.doc.atoms.get(g.ring), made.doc.atoms.get(g.first)];
        // (C3, C6: an axial group straight out, an equatorial one tilted as a wedge or hashed wedge)
        if (betweenOf(g)) {
          const bond = bondBetween(made.doc, g.ring, g.first);
          assert.ok(slotOf.get(g.first) === 'axial' ? Math.abs(f.x - r.x) < 1e-6 : ['wedge', 'hash'].includes(bond.stereo) && bond.a === g.ring, `${name}, along ${p}–${q}: ${g.first} between, ${slotOf.get(g.first)}`);
          continue;
        }
        const upright = Math.abs(f.x - r.x) < 0.05 * Math.hypot(f.x - r.x, f.y - r.y);
        assert.equal(upright, slotOf.get(g.first) === 'axial', `${name}, along ${p}–${q}: ${g.first} ${slotOf.get(g.first)}`);
      }
    }
  }
  assert.deepEqual([...done].sort(), chairs.map(([, n]) => n).sort());
  // a flat ring isn't a chair: refused (make it a chair first)
  const flat = fromSmiles('C[C@H]1CCCC[C@@H]1C');
  const ring = [...smallestRings(flat).values()].find((r) => r.length === 6);
  assert.equal((await toNewman(RDKit, flat, bondBetween(flat, ring[0], ring[1]).id, ring[0])).error, 'ring');
});
