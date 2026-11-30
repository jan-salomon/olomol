// PDB files (the Protein Data Bank's): atoms by residue with their 3D coordinates, bonds only partly said (CONECT, for
// ligands). olomol is no viewer for biomolecules: small structures only (a peptide, a short strand of DNA or RNA, a
// ligand), at most 999 atoms, what a molfile holds. Read: the first model (an NMR file has many), of an atom in
// two places the first, no water. Bonds from distances, their orders from the valences where the file has its
// hydrogens (an NMR structure: as an XYZ file is read, xyz.js); without them (most X-ray structures) from what each
// standard residue is (an amino acid's, a nucleotide's double bonds by atom name), and for anything else from how
// short a bond is (a double bond is shorter). Then as a 3D molfile, as an XYZ file is (drawn in 2D, a 3D model of
// the coordinates beside it).
import { perceiveBonds, molfile3D, RADII } from './xyz.js';
import { t } from '../i18n/i18n.js';

const WATER = new Set(['HOH', 'WAT', 'DOD', 'H2O', 'TIP', 'TIP3', 'SOL']);
// (metal ions: no covalent bonds drawn to them)
const METALS = new Set(['Li', 'Na', 'K', 'Rb', 'Cs', 'Mg', 'Ca', 'Sr', 'Ba', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn', 'Cd', 'Hg', 'Al']);
const TWO_LETTER = new Set(['CL', 'BR', 'FE', 'ZN', 'MG', 'MN', 'CA', 'NA', 'CU', 'CO', 'NI', 'CD', 'HG', 'SE', 'LI', 'AL', 'SR', 'BA', 'RB', 'CS']);

// The double bonds of the standard residues, by atom names (Kekulé structures for the rings), the backbone's C=O
// and a phosphate's P=O for all of them
const AROMATIC6 = [['CG', 'CD1'], ['CE1', 'CZ'], ['CE2', 'CD2']];
const DOUBLES = {
  ASP: [['CG', 'OD1']], ASN: [['CG', 'OD1']], GLU: [['CD', 'OE1']], GLN: [['CD', 'OE1']], ARG: [['CZ', 'NH2']],
  PHE: AROMATIC6, TYR: AROMATIC6, HIS: [['CG', 'CD2'], ['ND1', 'CE1']], HID: [['CG', 'CD2'], ['NE2', 'CE1']], HIE: [['CG', 'CD2'], ['ND1', 'CE1']],
  TRP: [['CG', 'CD1'], ['CD2', 'CE3'], ['CZ3', 'CH2'], ['CZ2', 'CE2']],
  A: [['C8', 'N7'], ['C4', 'C5'], ['C6', 'N1'], ['C2', 'N3']], G: [['C8', 'N7'], ['C4', 'C5'], ['C6', 'O6'], ['C2', 'N3']],
  C: [['C2', 'O2'], ['N3', 'C4'], ['C5', 'C6']], T: [['C2', 'O2'], ['C4', 'O4'], ['C5', 'C6']], U: [['C2', 'O2'], ['C4', 'O4'], ['C5', 'C6']],
};
for (const [base, names] of Object.entries({ A: ['DA', 'ADE', 'RA'], G: ['DG', 'GUA', 'RG'], C: ['DC', 'CYT', 'RC'], T: ['DT', 'THY'], U: ['DU', 'URA', 'RU'] })) {
  for (const name of names) DOUBLES[name] = DOUBLES[base];
}
const AMINO_ACIDS = new Set(['ALA', 'ARG', 'ASN', 'ASP', 'CYS', 'GLN', 'GLU', 'GLY', 'HIS', 'HID', 'HIE', 'HIP', 'ILE', 'LEU', 'LYS', 'MET', 'PHE', 'PRO', 'SER', 'THR', 'TRP', 'TYR', 'VAL', 'MSE']);
const NUCLEOTIDES = new Set(['A', 'G', 'C', 'T', 'U', 'DA', 'DG', 'DC', 'DT', 'DU', 'ADE', 'GUA', 'CYT', 'THY', 'URA', 'RA', 'RG', 'RC', 'RU']);

// Whether a text is a PDB file: ATOM or HETATM records
export const isPdb = (text) => /^(ATOM {2}|HETATM)[ \d]{5}/m.test(text) && !/M {2}END/.test(text);

// The element of a record: its columns 77–78, else from its atom name (a two-letter one where the name starts in
// column 13, as PDB writes them: " CA " is a carbon, "CA  " calcium)
function elementOf(line) {
  const given = line.slice(76, 78).trim();
  const raw = given || (() => {
    const name = line.slice(12, 16);
    const letters = name.replace(/[^A-Za-z]/g, '').toUpperCase();
    return name[0] !== ' ' && !/\d/.test(name[0]) && TWO_LETTER.has(letters.slice(0, 2)) ? letters.slice(0, 2) : letters.slice(0, 1);
  })();
  const el = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  return el === 'D' ? 'H' : el;
}

// The atoms [{ el, x, y, z, name, res, residue (its key), charge }] of a PDB text's first model, and CONECT's bonds
// [[i, j, times]] (indexes; each bond is said from both its atoms, and some programs say a double bond twice from
// the same atom: `times` how often from one)
export function parsePdb(text) {
  const atoms = [];
  const bySerial = new Map();
  const seen = new Set();
  let ended = false;
  const conect = new Map();
  for (const line of text.split(/\r?\n/)) {
    const record = line.slice(0, 6);
    if (record === 'ENDMDL') ended = true;
    if (record === 'CONECT') {
      const serials = line.slice(6).match(/.{1,5}/g)?.map((s) => Number.parseInt(s, 10)).filter(Number.isFinite) ?? [];
      const from = serials[0];
      for (const to of serials.slice(1, 5)) conect.set(`${from}-${to}`, (conect.get(`${from}-${to}`) ?? 0) + 1);
      continue;
    }
    if (ended || (record !== 'ATOM  ' && record !== 'HETATM')) continue;
    const name = line.slice(12, 16).trim();
    const res = line.slice(17, 20).trim();
    if (WATER.has(res)) continue;
    const residue = `${line[21] ?? ' '}${line.slice(22, 27)}${res}`;
    // (an atom in two places, altLoc (column 17) A, B…: the first. Only those: atoms of one residue may share a name,
    // as OpenBabel writes a small molecule, each atom named by its element)
    if (line[16] && line[16] !== ' ') {
      if (seen.has(`${residue}:${name}`)) continue;
      seen.add(`${residue}:${name}`);
    }
    const [x, y, z] = [line.slice(30, 38), line.slice(38, 46), line.slice(46, 54)].map(Number);
    if (![x, y, z].every(Number.isFinite)) throw new Error(t('not a PDB line: {line}', { line }));
    const sign = line.slice(78, 80).trim().match(/^(\d)([+-])$/);
    bySerial.set(Number.parseInt(line.slice(6, 11), 10), atoms.length);
    atoms.push({ el: elementOf(line), x, y, z, name, res, residue, charge: sign ? Number(sign[1]) * (sign[2] === '-' ? -1 : 1) : 0 });
  }
  if (!atoms.length) throw new Error(t('no atoms in this PDB file'));
  const pairs = new Map();
  for (const [key, times] of conect) {
    const [i, j] = key.split('-').map((s) => bySerial.get(Number(s)));
    if (i === undefined || j === undefined || i === j) continue;
    const pair = i < j ? `${i}-${j}` : `${j}-${i}`;
    pairs.set(pair, [Math.min(i, j), Math.max(i, j), Math.max(times, pairs.get(pair)?.[2] ?? 0)]);
  }
  return { atoms, conect: [...pairs.values()] };
}

// Bonds by distance (bonded nearer than 1.2 × the sum of the covalent radii; a hydrogen its nearest; none to a metal
// ion), and what CONECT adds: [{ a, b, order: 1 }]
function bondsByDistance(atoms, conect) {
  const pairs = new Map();
  const r = (el) => RADII[el] ?? 1.5;
  // (a grid of 2.5 Å cells: a strand's 900 atoms not each with each)
  const cell = 2.5;
  const grid = new Map();
  const at = (a) => [Math.floor(a.x / cell), Math.floor(a.y / cell), Math.floor(a.z / cell)];
  atoms.forEach((a, i) => {
    const key = at(a).join();
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(i);
  });
  const nearestH = new Map();
  atoms.forEach((p, i) => {
    if (METALS.has(p.el)) return;
    const [cx, cy, cz] = at(p);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const j of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
        if (j <= i) continue;
        const q = atoms[j];
        if (METALS.has(q.el) || (p.el === 'H' && q.el === 'H')) continue;
        const d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
        if (d >= 1.2 * (r(p.el) + r(q.el)) || d < 0.4) continue;
        for (const [h, other] of [[i, j], [j, i]]) {
          if (atoms[h].el === 'H' && (!nearestH.has(h) || nearestH.get(h).d > d)) nearestH.set(h, { j: other, d });
        }
        if (p.el !== 'H' && q.el !== 'H') pairs.set(`${i}-${j}`, { a: i, b: j, order: 1 });
      }
    }
  });
  for (const [h, { j }] of nearestH) pairs.set(h < j ? `${h}-${j}` : `${j}-${h}`, { a: Math.min(h, j), b: Math.max(h, j), order: 1 });
  for (const [i, j] of conect) {
    if (METALS.has(atoms[i].el) || METALS.has(atoms[j].el)) continue;
    const [a, b] = i < j ? [i, j] : [j, i];
    if (!pairs.has(`${a}-${b}`)) pairs.set(`${a}-${b}`, { a, b, order: 1 });
  }
  return [...pairs.values()];
}

const VALENCE = { C: 4, N: 3, O: 2, S: 2, P: 5, B: 3, Se: 2 };

// Without hydrogens: bond orders of the standard residues by name; of other atoms, double bonds between atoms that
// look sp2 where the bond is shorter than a single one, the shortest first, each atom one at most and within its
// valence; CONECT's pairs said twice double. sp2 (a crystal structure's lengths and angles are rough: a pyridine's
// C–N can be 0.95 × the sum of the radii, as long as an amine's, its N's angle 111°): in a ring of five or six,
// the ring flat (every torsion in it under 15°; a piperazine is a chair); else flat itself (three bonds' angles
// adding up to 360°, two bonds about 120° apart), a lone O, S or N clearly near (under 0.93 × the sum, C=O 0.87).
function ordersWithoutHydrogens(atoms, bonds, conect) {
  const byName = new Map();
  atoms.forEach((a, i) => byName.set(`${a.residue}:${a.name}`, i));
  const key = (i, j) => (i < j ? `${i}-${j}` : `${j}-${i}`);
  const bond = new Map(bonds.map((b) => [key(b.a, b.b), b]));
  const neighbours = atoms.map(() => []);
  for (const b of bonds) {
    neighbours[b.a].push(b);
    neighbours[b.b].push(b);
  }
  const standard = (a) => AMINO_ACIDS.has(a.res) || NUCLEOTIDES.has(a.res);
  const set = (i, j) => {
    const b = i !== undefined && j !== undefined ? bond.get(key(i, j)) : null;
    if (b) b.order = 2;
  };
  const residues = new Map();
  atoms.forEach((a) => residues.set(a.residue, a.res));
  for (const [residue, res] of residues) {
    const named = (name) => byName.get(`${residue}:${name}`);
    if (AMINO_ACIDS.has(res)) set(named('C'), named('O'));
    if (NUCLEOTIDES.has(res)) set(named('P'), named('OP1') ?? named('O1P'));
    for (const [p, q] of DOUBLES[res] ?? []) set(named(p), named(q));
  }
  for (const [i, j, times] of conect) if (times > 1) set(i, j);
  const sum = (i) => neighbours[i].reduce((s, b) => s + b.order, 0);
  const free = (i) => !standard(atoms[i]) && VALENCE[atoms[i].el] && sum(i) < VALENCE[atoms[i].el] && neighbours[i].every((b) => b.order === 1);
  const ratio = (b) => {
    const [p, q] = [atoms[b.a], atoms[b.b]];
    return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) / ((RADII[p.el] ?? 1.5) + (RADII[q.el] ?? 1.5));
  };
  const other = (b, i) => (b.a === i ? b.b : b.a);
  const angle = (i, j, k) => {
    const [u, v] = [j, k].map((m) => [atoms[m].x - atoms[i].x, atoms[m].y - atoms[i].y, atoms[m].z - atoms[i].z]);
    const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v));
    return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  };
  const torsion = (a, b, c, d) => {
    const v = (p, q) => [atoms[q].x - atoms[p].x, atoms[q].y - atoms[p].y, atoms[q].z - atoms[p].z];
    const cross = (u, w) => [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const [n1, n2] = [cross(v(a, b), v(b, c)), cross(v(b, c), v(c, d))];
    const cos = (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]) / (Math.hypot(...n1) * Math.hypot(...n2) || 1);
    return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  };
  // (each atom's rings of five or six: flat or not)
  const ringFlat = new Map();
  const walk = (path) => {
    const last = path.at(-1);
    for (const b of neighbours[last]) {
      const next = other(b, last);
      if (atoms[next].el === 'H' || next < path[0]) continue;
      if (next === path[0] && path.length >= 5) {
        const flatRing = path.every((_, k) => torsion(...[0, 1, 2, 3].map((m) => path[(k + m) % path.length])) < 15);
        for (const i of path) ringFlat.set(i, (ringFlat.get(i) ?? false) || flatRing);
      } else if (path.length < 6 && !path.includes(next)) walk([...path, next]);
    }
  };
  atoms.forEach((a, i) => {
    if (a.el !== 'H' && !standard(a)) walk([i]);
  });
  const flat = (i) => {
    const near = neighbours[i].map((b) => other(b, i));
    if (ringFlat.has(i) && (ringFlat.get(i) || near.length === 2)) return ringFlat.get(i);
    if (near.length === 1) return ['O', 'S', 'N'].includes(atoms[i].el) && ratio(neighbours[i][0]) < 0.93;
    if (near.length === 2) return angle(i, near[0], near[1]) > 114;
    if (near.length === 3) return angle(i, near[0], near[1]) + angle(i, near[1], near[2]) + angle(i, near[0], near[2]) > 350;
    return false;
  };
  const candidates = bonds.filter((b) => b.order === 1 && ratio(b) < 1 && free(b.a) && free(b.b) && flat(b.a) && flat(b.b)).sort((p, q) => ratio(p) - ratio(q));
  // (the shortest first; then an atom left without one takes one from a neighbour, that one's partner from its
  // other neighbour, and so on, as the double bonds of a ring shift: a pyridine gets all three)
  const mate = new Map();
  const pair = (b) => {
    b.order = 2;
    mate.set(b.a, b);
    mate.set(b.b, b);
  };
  for (const b of candidates) if (!mate.has(b.a) && !mate.has(b.b)) pair(b);
  const around = atoms.map(() => []);
  for (const b of candidates) {
    around[b.a].push(b);
    around[b.b].push(b);
  }
  const augment = (i, visited) => {
    for (const b of around[i]) {
      const j = other(b, i);
      if (visited.has(j)) continue;
      visited.add(j);
      const taken = mate.get(j);
      if (!taken || augment(other(taken, j), visited)) {
        if (taken) taken.order = 1;
        pair(b);
        return true;
      }
    }
    return false;
  };
  for (let i = 0; i < atoms.length; i++) if (around[i].length && !mate.has(i)) augment(i, new Set([i]));
}

// A PDB text as a 3D molfile (xyz.js's molfile3D), or an error where it is too large
export function pdbMolfile(text) {
  const { atoms, conect } = parsePdb(text);
  if (atoms.length > 999) throw new Error(t('{count} atoms: olomol opens small structures only, up to 999 atoms (a peptide, a short strand, a ligand)', { count: atoms.length }));
  const heavy = atoms.filter((a) => a.el !== 'H').length;
  const hydrogens = atoms.length - heavy;
  // (its hydrogens there, about one for each heavy atom or more: orders from the valences, as for an XYZ file)
  if (hydrogens >= 0.6 * heavy) {
    const read = perceiveBonds(atoms);
    return molfile3D(atoms, read);
  }
  const bonds = bondsByDistance(atoms, conect);
  ordersWithoutHydrogens(atoms, bonds, conect);
  const charges = atoms.map((a) => a.charge);
  return molfile3D(atoms, { bonds, charges, radicals: atoms.map(() => 0) });
}
