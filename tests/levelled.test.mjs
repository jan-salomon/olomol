// The long axis of an engine's drawing laid horizontal by a turn only (layout/geometry.js longAxisTurn): RDKit's
// normalize_depiction(1), which did this before, stretched and sheared the drawing (pentane's bonds 1.61 and 1.41).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { longAxisTurn, turnedPoints } from '../src/layout/geometry.js';

const lengths = (points) => points.slice(1).map((p, k) => Math.hypot(p[0] - points[k][0], p[1] - points[k][1]));

test('a zigzag drawn at a slant is laid horizontal, its bonds as long as before', () => {
  // pentane as a zigzag, bonds 1.5 at ±30°, then turned 37°
  const flat = [0, 1, 2, 3, 4].map((k) => [k * 1.5 * Math.cos(Math.PI / 6), k % 2 ? 0.75 : 0]);
  const slanted = turnedPoints(flat, 37);
  const levelled = turnedPoints(slanted, longAxisTurn(slanted));
  const ys = levelled.map(([, y]) => y);
  const xs = levelled.map(([x]) => x);
  assert.ok(Math.max(...ys) - Math.min(...ys) < 0.8, 'about as high as the zigzag');
  assert.ok(Math.max(...xs) - Math.min(...xs) > 5, 'as wide as it is long');
  for (const d of lengths(levelled)) assert.ok(Math.abs(d - 1.5) < 1e-9, `bond ${d}`);
});

test('a drawing with no long axis (a hexagon) keeps the way it came', () => {
  const ring = [0, 1, 2, 3, 4, 5].map((k) => [1.5 * Math.cos((k * Math.PI) / 3 + 0.2), 1.5 * Math.sin((k * Math.PI) / 3 + 0.2)]);
  assert.equal(longAxisTurn(ring), 0);
  assert.equal(longAxisTurn([[0, 0], [1, 1]]), 0);
});

// A halogen with more than one bond (PIDA, an aryl ClF2) laid out as written (rdkit.js laidOutSmiles): levelled and
// then on the 30° grid again, as every other drawing from a SMILES (the long-axis turn took the bonds off it)
test('a hypervalent halogen from a SMILES: its bonds on the 30° grid', async () => {
  await import('../scripts/node/setup.mjs');
  const { smilesToMolfile } = await import('../src/io/rdkit.js');
  const { readMolfile } = await import('../src/io/molfile.js');
  for (const smiles of ['CC(=O)OI(OC(C)=O)c1ccccc1', 'FCl(F)c1ccc(CCC)cc1']) {
    const { doc } = readMolfile(await smilesToMolfile(smiles));
    const off = [...doc.bonds.values()].map((b) => {
      const [p, q] = [doc.atoms.get(b.a), doc.atoms.get(b.b)];
      const angle = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
      return Math.abs(angle - 30 * Math.round(angle / 30));
    });
    // (most on it: a ring's or an iodane's odd bond may be a little off)
    assert.ok(off.filter((d) => d < 1).length >= 0.8 * off.length, `${smiles}: off the grid by ${off.map((d) => d.toFixed(1))}`);
  }
});
