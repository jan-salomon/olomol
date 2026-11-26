// PDB files (pdb.js): small structures read as 3D molfiles, bonds and their orders worked out
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isPdb, pdbMolfile, parsePdb } from '../src/io/pdb.js';


const fixture = (name) => readFileSync(new URL(`./fixtures/pdb/${name}`, import.meta.url), 'utf8');
const read = (molfile) => {
  const lines = molfile.split('\n');
  const [na, nb] = [+lines[3].slice(0, 3), +lines[3].slice(3, 6)];
  const atoms = lines.slice(4, 4 + na).map((l) => l.slice(31, 34).trim());
  const bonds = lines.slice(4 + na, 4 + na + nb).map((l) => [+l.slice(0, 3) - 1, +l.slice(3, 6) - 1, +l.slice(6, 9)]);
  const charges = new Map();
  for (const l of lines.filter((l) => l.startsWith('M  CHG'))) {
    const v = l.slice(9).trim().split(/\s+/).map(Number);
    for (let k = 0; k < v.length; k += 2) charges.set(v[k] - 1, v[k + 1]);
  }
  return { atoms, bonds, charges };
};

test('PDB: recognised by its records', () => {
  assert.ok(isPdb(fixture('1hsg-indinavir.pdb')));
});

test('PDB with hydrogens (Trp-cage, NMR): orders from valences, charged groups and arginine as C=N+', () => {
  const { atoms, charges } = read(pdbMolfile(fixture('1l2y-model1.pdb')));
  assert.equal(atoms.length, 304);
  const parsed = parsePdb(fixture('1l2y-model1.pdb')).atoms;
  const named = (res, name) => parsed.findIndex((a) => a.residue.endsWith(res) && a.name === name);
  assert.equal(charges.get(named('LYS', 'NZ')), 1);
  assert.equal(charges.get(named('ASP', 'OD2')), -1);
  assert.ok([named('ARG', 'NH1'), named('ARG', 'NH2'), named('ARG', 'NE')].some((i) => charges.get(i) === 1));
});

test('PDB without hydrogens (indinavir from 1HSG): CONECT said both ways is single; a flat pyridine gets its three double bonds, the chair piperazine none', () => {
  const parsed = parsePdb(fixture('1hsg-indinavir.pdb')).atoms;
  const { bonds } = read(pdbMolfile(fixture('1hsg-indinavir.pdb')));
  const at = (name) => parsed.findIndex((a) => a.name === name);
  const doubles = (names) => bonds.filter(([a, b, o]) => o === 2 && names.includes(parsed[a].name) && names.includes(parsed[b].name)).length;
  assert.equal(doubles(['N5', 'C32', 'C33', 'C34', 'C35', 'C36']), 3);
  assert.equal(doubles(['N1', 'N3', 'C1', 'C2', 'C8', 'C9']), 0);
  assert.ok(bonds.every(([a, b, o]) => o === 1 || at('N1') !== a));
});

test('PDB: water left out, an atom in two places read once, over 999 atoms refused', () => {
  const line = (serial, name, res, alt, x) => `HETATM${String(serial).padStart(5)} ${name.padEnd(4)}${alt}${res.padStart(3)} A   1    ${x.toFixed(3).padStart(8)}   0.000   0.000  1.00  0.00           ${name[0]}`;
  const text = [line(1, 'C1', 'LIG', 'A', 0), line(2, 'C1', 'LIG', 'B', 0.2), line(3, 'O', 'HOH', ' ', 5)].join('\n');
  assert.equal(parsePdb(text).atoms.length, 1);
  const big = Array.from({ length: 1000 }, (_, k) => line(k + 1, 'C1', 'LIG', ' ', 0).replace('A   1', `A${String(k + 1).padStart(4)}`)).join('\n');
  assert.throws(() => pdbMolfile(big), /1000 atoms/);
});
