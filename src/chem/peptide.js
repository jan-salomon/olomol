// A peptide typed by its sequence, as the search bar reads it: three-letter codes joined by hyphens (Ala-Gly-Ser,
// H-Ala-Gly-Ser-OH, any case) or one-letter codes (AGS, capitals only). Drawn as the L-peptide with a free amine
// and a free acid at its ends (the neutral form, as textbooks write a peptide's formula), or as it is at pH 7:
// NH3+ and COO− at the ends, lysine and arginine protonated, aspartate and glutamate not (histidine, pKa about 6,
// mostly neutral; cysteine and tyrosine too).
//
//   peptideOf(text) → null (not a sequence) | { codes: ['Ala', 'Gly', 'Ser'], one: false, smiles, ph7, tooLong }
//
// The SMILES is written N → C, each residue as N[C@@H](side chain)C(=O), its side chain from Cβ: with Cα's
// neighbours in the same order in every residue, @@ is L in each of them (cysteine's R by CIP too); glycine has
// no stereocentre, proline's ring closes on its own N.
//
// Drawn as textbooks draw a peptide (peptideMolfile): the backbone a zigzag, N-terminus on the left, the side chains
// taking turns up and down, the chain bent at a proline inside it (backboneMolfile); where neither way round is
// clean (chem/clean.js), the layout engine's own drawing.
import { drawingProblems } from './clean.js';
import { AMINO_ACID_CODES } from './searchParts.js';
import { readMolfile } from '../io/molfile.js';
import { smilesToMolfile } from '../io/rdkit.js';

// at most this many residues: a drawing of a peptide, not of a protein
export const MOST_RESIDUES = 20;

// each side chain from Cβ, written as in the templates (chem/templates.js), by the three-letter code
const SIDE_CHAINS = {
  Ala: 'C', Val: 'C(C)C', Leu: 'CC(C)C', Ile: '[C@@H](C)CC', Phe: 'Cc1ccccc1', Tyr: 'Cc1ccc(O)cc1',
  Trp: 'Cc1c[nH]c2ccccc12', Ser: 'CO', Thr: '[C@H](O)C', Cys: 'CS', Met: 'CCSC', Asn: 'CC(N)=O', Gln: 'CCC(N)=O',
  Asp: 'CC(=O)O', Glu: 'CCC(=O)O', Lys: 'CCCCN', Arg: 'CCCNC(N)=N', His: 'Cc1c[nH]cn1',
};
// at pH 7: the side chains that are charged then
const CHARGED = { Lys: 'CCCC[NH3+]', Arg: 'CCCNC(N)=[NH2+]', Asp: 'CC(=O)[O-]', Glu: 'CCC(=O)[O-]' };
const THREE = new Map(Object.values(AMINO_ACID_CODES).map(([three]) => [three.toLowerCase(), three]));
const ONE = new Map(Object.values(AMINO_ACID_CODES).map(([three, one]) => [one, three]));

// a residue in the chain: its N, Cα (with H and side chain) and C=O; the next residue's N or the acid's OH follows.
// At pH 7 (`ph7`) the side chain as it is charged then, and the first residue's N an ammonium (the same atom, written
// first as before: Cα's neighbours in the same order, still L).
function residue(code, { ph7 = false, first = false } = {}) {
  const n = ph7 && first ? (code === 'Pro' ? '[NH2+]' : '[NH3+]') : 'N';
  if (code === 'Gly') return `${n}CC(=O)`;
  if (code === 'Pro') return `${n}1[C@@H](CCC1)C(=O)`;
  return `${n}[C@@H](${(ph7 && CHARGED[code]) || SIDE_CHAINS[code]})C(=O)`;
}

// The backbone as textbooks draw it, as a molfile to align the peptide to (smilesToMolfile's `core`): a zigzag
// from the N-terminus on the left to the acid's OH on the right, each C=O pointing away from the chain, so the side
// chains on the Cα take turns up and down. Bonds 1.5 long, as RDKit lays out; `up`: the first N on an upper corner.
//
// A proline inside the chain bends it there. Its ring needs the residues on both sides of its N–Cα bond on the
// same side, away from the ring, which a zigzag can't give: the chain turns 54° at N and again at Cα (a regular
// pentagon's outer angles, 126° to the ring), the ring a pentagon on the outside of the turn, and turns back 48° at
// the next C=O to go on as a zigzag. So the chain steps up or down about a bond's length at each inner proline.
export function backboneMolfile(codes, { up = false } = {}) {
  const L = 1.5;
  const n = codes.length;
  const deg = Math.PI / 180;
  // the heading of each chain bond, N → C (degrees, y up): ±30 in turn; an inner proline's N–Cα and Cα–C turned
  const headings = [];
  for (let j = 0; j < 3 * n; j++) {
    const before = headings[j - 1];
    const proline = j % 3 === 0 && j > 0 && codes[j / 3] === 'Pro';
    if (j === 0) headings.push(up ? -30 : 30);
    else if (proline) {
      const turn = before < 0 ? 54 : -54; // (towards the side the chain came from: the ring outside)
      headings.push(before + turn, before + 2 * turn);
      j += 1;
    } else if (Math.abs(before) > 30) headings.push(Math.sign(before) * 30); // (back onto the zigzag after a proline)
    else headings.push(-before);
  }
  const atoms = []; // [el, x, y]
  const bonds = []; // [from, to, order], 1-based
  let [x, y] = [0, 0];
  for (let k = 0; k <= 3 * n; k++) {
    if (k) {
      x += L * Math.cos(headings[k - 1] * deg);
      y += L * Math.sin(headings[k - 1] * deg);
    }
    atoms.push([k === 3 * n ? 'O' : ['N', 'C', 'C'][k % 3], x, y]);
    if (k) bonds.push([k, k + 1, 1]);
  }
  const unit = ([dx, dy]) => [dx / Math.hypot(dx, dy), dy / Math.hypot(dx, dy)];
  const from = (a, b) => unit([atoms[b][1] - atoms[a][1], atoms[b][2] - atoms[a][2]]);
  // each carbonyl's O, away from the chain: on the outer bisector of its two chain bonds
  for (let i = 0; i < n; i++) {
    const k = 3 * i + 2;
    const [ax, ay] = from(k, k - 1);
    const [bx, by] = from(k, k + 1);
    const [ox, oy] = unit([-(ax + bx), -(ay + by)]);
    atoms.push(['O', atoms[k][1] + L * ox, atoms[k][2] + L * oy]);
    bonds.push([k + 1, atoms.length, 2]);
  }
  // an inner proline's ring: a regular pentagon on its N–Cα bond, on the side away from the chain's turn
  for (let i = 1; i < n; i++) {
    if (codes[i] !== 'Pro') continue;
    const [nk, ck] = [3 * i, 3 * i + 1];
    const [dx, dy] = from(nk, ck);
    // (the chain's neighbours are on the side it turned to: the ring on the other)
    const side = Math.sign(headings[ck] - headings[nk]) || 1;
    const normal = [dy * side, -dx * side];
    const mid = [(atoms[nk][1] + atoms[ck][1]) / 2, (atoms[nk][2] + atoms[ck][2]) / 2];
    const inset = L / 2 / Math.tan(36 * deg);
    const centre = [mid[0] + normal[0] * inset, mid[1] + normal[1] * inset];
    const radius = L / 2 / Math.sin(36 * deg);
    const angleOf = (k) => Math.atan2(atoms[k][2] - centre[1], atoms[k][1] - centre[0]);
    // Cβ next to Cα, then Cγ, then Cδ next to N, going round from Cα away from N
    const step = Math.sign(Math.sin(angleOf(ck) - angleOf(nk))) * 72 * deg;
    let previous = ck + 1;
    for (let r = 1; r <= 3; r++) {
      const a = angleOf(ck) + r * step;
      atoms.push(['C', centre[0] + radius * Math.cos(a), centre[1] + radius * Math.sin(a)]);
      bonds.push([previous, atoms.length, 1]);
      previous = atoms.length;
    }
    bonds.push([previous, nk + 1, 1]);
  }
  const f = (v) => v.toFixed(4).padStart(10);
  const i3 = (v) => String(v).padStart(3);
  return ['', '  olomol', '', `${i3(atoms.length)}${i3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([el, ax, ay]) => `${f(ax)}${f(ay)}${f(0)} ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, order]) => `${i3(a)}${i3(b)}${i3(order)}  0`), 'M  END'].join('\n');
}

export function peptideOf(text) {
  const typed = text.trim();
  let codes = null;
  let one = false;
  // three-letter codes, at least two, hyphens between; H- and -OH at the ends may be written
  if (/^(H-)?[A-Za-z]{3}(-[A-Za-z]{3})+(-OH)?$/.test(typed)) {
    const words = typed.replace(/^H-/, '').replace(/-OH$/, '').split('-');
    const found = words.map((word) => THREE.get(word.toLowerCase()));
    if (found.length >= 2 && found.every(Boolean)) codes = found;
  // one-letter codes, at least three (two letters are too often something else: CO, NO, HF)
  } else if (/^[A-Z]{3,}$/.test(typed) && [...typed].every((letter) => ONE.has(letter))) {
    codes = [...typed].map((letter) => ONE.get(letter));
    one = true;
  }
  if (!codes) return null;
  const tooLong = codes.length > MOST_RESIDUES;
  const written = (ph7) => `${codes.map((code, i) => residue(code, { ph7, first: i === 0 })).join('')}${ph7 ? '[O-]' : 'O'}`;
  return { codes, one, tooLong, smiles: tooLong ? null : written(false), ph7: tooLong ? null : written(true) };
}

// The peptide's molfile (`ph7`: as at pH 7), laid out: the zigzag, first N down or up, whichever is clean first;
// else the layout with the fewest crossings and atoms on each other, the layout engine's own last. (The backbone
// written uncharged matches the charged ends too: a query atom without a charge matches any.)
export async function peptideMolfile(peptide, { ph7 = false } = {}) {
  let best = null;
  for (const core of [backboneMolfile(peptide.codes), backboneMolfile(peptide.codes, { up: true }), null]) {
    const molfile = await smilesToMolfile(ph7 ? peptide.ph7 : peptide.smiles, core ? { core } : {});
    const { doc, atomIds } = readMolfile(molfile);
    const { crossings, overlaps } = drawingProblems(doc, atomIds);
    if (!crossings && !overlaps) return molfile;
    if (!best || crossings + overlaps < best.problems) best = { molfile, problems: crossings + overlaps };
  }
  return best.molfile;
}
