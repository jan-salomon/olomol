// A curved-arrow step as one string, the same for every drawing of the same answer: whichever of equivalent atoms
// an arrow uses (any of a tert-butyl's three methyls, any H of H₃O⁺), in whatever order the arrows were drawn, by
// whatever atom ids, however laid out, with hydrogens no arrow uses drawn out or not. For a page that checks: the student's get('canonicalForms') against the answer's.
// (Data, not a check: what counts as right, another valid mechanism, a resonance form, is the page's to say.)
//
// How: the molecules as a graph, each curved arrow added to it as two atoms of its own, a tail bonded to where the
// electrons come from (an atom with a lone pair or an unpaired electron, or a bond's two atoms) and a head bonded
// to where they go (an atom, a bond's two atoms, the two atoms of a new bond), the tail bonded to its head, what kind
// of end each is in their isotopes; then RDKit's canonical SMILES of the whole, which numbers a graph the same
// whatever its symmetry. Not a molecule anyone could make (a carbon with five neighbours): read without RDKit's
// checks, written as it stands. What goes into the graph:
// - each atom with its element, charge, unpaired electrons, isotope and its number of H (olomol's count, an H count
//   set by hand included: a carbene's CH2 is no CH4), as its atom map number with its stereo class (below);
// - a hydrogen drawn as an atom that no arrow uses is left out, as implicit ones are (for each arrow alone: one that
//   arrow doesn't use);
// - abbreviations olomol can draw out (Ph, OMe, CO2Et) drawn out first, an arrow on the label then on the group's
//   atom; other labels (R, Nu, X) a dummy atom with a mass of its own from its text;
// - bonds by order; a partial bond (forming, breaking), a hydrogen bond and a dative bond (from its donor) each an
//   atom of its own between their two atoms, so none is a plain bond; an aromatic ring system (RDKit's) whose
//   bonds no arrow starts or ends on with aromatic bonds, either Kekulé structure the same; one an arrow uses as drawn.
//
// Stereo: equivalent means equivalent as drawn in 3D, not only as a graph. In a molecule with stereo drawn (wedges,
// a chair, a Newman or Fischer projection) or a double bond, each atom gets a class: RDKit's isomeric SMILES of the
// molecule with that atom alone labelled. Atoms of one class are interchangeable (the three H of a methyl); others
// not (C2's axial H, anti to an axial Br, and its equatorial one). The classes count only where the stereo says
// something: the molecule has stereo of its own (a stereocentre, an E/Z double bond, cis/trans on a ring), or its
// classes tell apart atoms in the graph alike (a chair's axial and equatorial H) and the step has such an atom in
// it (an atom no H; an H an arrow uses, or one drawn with a charge or isotope), its sibling H counted drawn or not.
// So a wedge that tells nothing apart (t-BuBr drawn with wedges, the Br of 2-bromopropane wedged) changes nothing,
// and a chair's conformation counts only where an arrow uses a ring H. A Newman projection's conformation counts
// where it tells apart groups on one carbon that are alike otherwise: t-BuBr seen along a C–CH3 bond, the H anti to
// Br another than the two gauche ones (each group's relations, anti, gauche, anticlinal or eclipsed, to the other
// carbon's groups, so however the drawing is turned); with no such H in the step, the projection is t-BuBr as any
// other drawing of it. Stereo not drawn doesn't count: the two H
// of a CH2 next to a flat-drawn centre stay alike.
// Mirror images: the whole step's string is the first of its own and its mirror image's (every molecule mirrored at
// once): the same step drawn on an enantiomer the same string; atoms that are mirror images of each other in an
// achiral molecule (C2's and C6's axial H of a bromocyclohexane chair) alike; but (R)-acid with (R)-amine not
// (R)-acid with (S)-amine. Next to a molecule chiral as drawn (wedges; a wiggly bond's centre is no configuration)
// that an arrow of the form uses, mirror-image atoms drawn with stereo are two answers: the pro-R and the pro-S H
// of ethanol's CH2 drawn with a wedge and a hashed wedge, taken by (S)-1-phenylethylamine. Drawn flat, the H stay
// alike, and so do they next to an achiral base, a racemic one drawn wiggly, or a chiral bystander no arrow uses.
//
// canonicalForms(doc, RDKit, sides) → { step, curvedArrows, products }; sides: { step, products }, atom ids (sides.js):
//   step: the step's molecules (before the reaction arrow; all, without one) with every curved arrow;
//   curvedArrows: each arrow alone on them (in get('curvedArrows') order), to say which arrows are right whatever the others;
//   products: the molecules after the reaction arrow as canonical SMILES (RDKit's, sorted, joined by "."), or null.
// (RDKit and the sides given: this works in Node too, for the tests)
import { readMolfile, writeMolfile } from '../io/molfile.js';
import { fragments } from '../model/graph.js';
import { bondsByAtom } from '../model/doc.js';
import { electronsOf, radicalCodeOf } from '../chem/valence.js';
import { atomicNumber } from '../chem/elements.js';
import { formulaOf, formulaText } from '../chem/formula.js';
import { abbreviationOf } from '../chem/abbreviations.js';
import { drawOutWith, expandable, groupKey } from '../editor/groups.js';
import { drawHydrogensIn } from '../editor/hydrogens.js';
import { dihedralBetween, endOnBonds, groupsAround } from '../chem/newman.js';
import { arrowsOf } from './arrows.js';

const TAIL = 'Lv'; // (elements no drawing has)
const HEAD = 'Ts';
const BOND = 'Og'; // (a partial, hydrogen or dative bond's atom)
const FROM = { lonePair: 1, unpairedElectron: 2, bond: 3, orbital: 4 };
const TO = { atom: 1, bond: 2, newBond: 3, orbital: 4 };
const KIND = { partial: 1, hbond: 2, dative: 3 };

const fnv = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0, 2166136261);
// a label (R, Nu, X) as a dummy atom (R#) of its own kind: its mass from its text, 1000…64999 (no isotope has one;
// RDKit keeps 16 bits of it), and where its atom map isn't taken, a second number from its text as that
const labelMass = (text) => 1000 + (fnv(text) % 64000);
const labelMap = (text) => 1 + (fnv(`label ${text}`) % 2000000000);

const pad = (value, width) => String(value).padStart(width);
const pairKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

const LABEL = 900; // (an isotope no atom has: the one atom told apart)

// A V2000 molfile (writeMolfile's) as V3000, every group label (R, Nu; an atom list) a dummy atom with a mass and
// atom map from its text, so that a canonical SMILES tells labels apart ([12345*:678]); all else as it was
// (charges, unpaired electrons, isotopes, valences, atom maps, wedges)
function labelsWeighed(molfile) {
  const lines = molfile.split('\n');
  const count = parseInt(lines[3].slice(0, 3), 10);
  const bondCount = parseInt(lines[3].slice(3, 6), 10);
  const atoms = lines.slice(4, 4 + count).map((line) => ({
    xyz: [line.slice(0, 10), line.slice(10, 20), line.slice(20, 30)].map((v) => v.trim()),
    el: line.slice(31, 34).trim(),
    valence: parseInt(line.slice(48, 51), 10) || 0,
    map: parseInt(line.slice(60, 63), 10) || 0,
    props: {},
    alias: null,
  }));
  const bonds = lines.slice(4 + count, 4 + count + bondCount).map((line) => [3, 6, 9, 12].map((end) => parseInt(line.slice(end - 3, end), 10) || 0));
  for (let k = 4 + count + bondCount; k < lines.length; k++) {
    const line = lines[k];
    const property = /^M {2}(CHG|RAD|ISO)/.exec(line);
    if (property) {
      const n = parseInt(line.slice(6, 9), 10);
      for (let i = 0; i < n; i++) atoms[parseInt(line.slice(9 + 8 * i, 13 + 8 * i), 10) - 1].props[property[1]] = parseInt(line.slice(13 + 8 * i, 17 + 8 * i), 10);
    } else if (line.startsWith('A  ')) atoms[parseInt(line.slice(3), 10) - 1].alias = (lines[++k] ?? '').trim();
    else if (line.startsWith('M  ALS')) atoms[parseInt(line.slice(7, 10), 10) - 1].alias = line.slice(16).trim();
  }
  const out = ['', '  olomol    2D', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${count} ${bondCount} 0 0 0`, 'M  V30 BEGIN ATOM'];
  atoms.forEach((a, k) => {
    const label = a.alias !== null || ['A', 'L', '*', 'R#'].includes(a.el);
    const props = [
      a.props.CHG && `CHG=${a.props.CHG}`,
      a.props.RAD && `RAD=${a.props.RAD}`,
      label ? `MASS=${labelMass(a.alias ?? a.el)}` : a.props.ISO && `MASS=${a.props.ISO}`,
      a.valence && `VAL=${a.valence === 15 ? -1 : a.valence}`,
    ].filter(Boolean);
    out.push(`M  V30 ${k + 1} ${label ? 'R#' : a.el} ${a.xyz.join(' ')} ${label && !a.map ? labelMap(a.alias ?? a.el) : a.map}${props.map((p) => ` ${p}`).join('')}`);
  });
  out.push('M  V30 END ATOM', 'M  V30 BEGIN BOND');
  bonds.forEach(([a, b, type, stereo], k) => {
    const cfg = type === 1 ? { 1: 1, 6: 3, 4: 2 }[stereo] : type === 2 && stereo === 3 ? 2 : 0;
    out.push(`M  V30 ${k + 1} ${type} ${a} ${b}${cfg ? ` CFG=${cfg}` : ''}`);
  });
  out.push('M  V30 END BOND', 'M  V30 END CTAB', 'M  END');
  return out.join('\n');
}

// ---------------------------------------------------------------- abbreviations drawn out

// A group's drawing for drawOutWith (abbreviate.js's, without its layout: where its atoms lie doesn't count here)
function groupDrawing(RDKit, atom, alone) {
  const smiles = abbreviationOf(atom)?.smiles;
  const mol = smiles && RDKit.get_mol(alone ? smiles.replace(/^\*/, '') : smiles);
  if (!mol) return null;
  try {
    mol.set_new_coords();
    return readMolfile(mol.get_molblock()).doc;
  } catch {
    return null;
  } finally {
    mol.delete();
  }
}

// A copy of the drawing with its abbreviations (Ph, OMe, CO2Et) drawn out, curved arrows on a label then on the
// group's atom (joinAtom); `sets`: lists of atom ids (the step's, the products'), each label's atoms in its place.
// A label olomol can't draw out (R, Nu) stays.
function groupsDrawnOut(doc, RDKit, sets) {
  const targets = expandable(doc, [...new Set(sets.flat())]);
  if (!targets.length) return { doc, sets };
  const copy = structuredClone(doc);
  const groups = new Map();
  const out = sets.map((ids) => [...ids]);
  for (const id of targets) {
    const atom = copy.atoms.get(id);
    if (!atom) continue;
    const alone = !(bondsByAtom(copy).get(id) ?? []).some((b) => !['link', 'hbond', 'partial'].includes(b.kind));
    const key = groupKey(atom.alias, atom.charge ?? 0, alone);
    if (!groups.has(key)) groups.set(key, groupDrawing(RDKit, atom, alone));
    if (!groups.get(key)) continue;
    const before = new Set(copy.atoms.keys());
    try {
      drawOutWith(copy, [id], groups);
    } catch {
      continue;
    }
    const added = [...copy.atoms.keys()].filter((x) => !before.has(x));
    for (const ids of out) if (ids.includes(id)) ids.push(...added);
  }
  return { doc: copy, sets: out.map((ids) => ids.filter((x) => copy.atoms.has(x))) };
}

// ---------------------------------------------------------------- stereo classes

// One molecule's atoms as keys: Map id -> [the isomeric SMILES with that atom labelled, its mirror image's]; null
// if RDKit can't read it. `flat`: without wedges (a projection's included), for a molecule whose stereo says nothing
function labelledKeys(doc, members, RDKit, { flat = false } = {}) {
  let written;
  try {
    // (a chair's CH2 with its wedge too: its axial H told from its equatorial one once one of them is labelled)
    written = writeMolfile(doc, members, '', { sided: 'wedges' });
  } catch {
    return null;
  }
  let all = written.molfile.split('\n');
  const count = parseInt(all[3].slice(0, 3), 10);
  if (flat) {
    const bondCount = parseInt(all[3].slice(3, 6), 10);
    all = all.map((line, k) => (k >= 4 + count && k < 4 + count + bondCount ? `${line.slice(0, 9)}  0${line.slice(12)}` : line));
  }
  const mirrored = (lines) => {
    const n = parseInt(lines[3].slice(0, 3), 10);
    return lines.map((line, k) => (k >= 4 && k < 4 + n ? (-parseFloat(line.slice(0, 10))).toFixed(4).padStart(10) + line.slice(10) : line));
  };
  const smiles = (source, at, isotope) => {
    const label = `M  ISO  1${pad(at + 1, 4)}${pad(LABEL + isotope, 4)}`;
    // (hydrogens wedged at a stereocentre taken off once their wedges are read, as implicit ones; the labelled one
    // stays, an isotope)
    const mol = RDKit.get_mol(labelsWeighed([...source.slice(0, -1), label, 'M  END'].join('\n')), JSON.stringify({ removeHs: true }));
    if (!mol) return null;
    try {
      return mol.get_smiles();
    } finally {
      mol.delete();
    }
  };
  // (every key read without the plain drawn H but the one labelled: an atom's key the same whether its H are drawn
  // or not)
  const base = withoutDrawnHs(all, -1);
  const keys = written.atomIds.map((id, k) => {
    const version = !base ? { lines: all, at: new Map([[k, k]]) } : base.at.has(k) ? base : withoutDrawnHs(all, k);
    const at = version.at.get(k);
    const isotope = doc.atoms.get(id).isotope ?? 0;
    return [smiles(version.lines, at, isotope), smiles(mirrored(version.lines), at, isotope)];
  });
  if (keys.some(([key, mirror]) => !key || !mirror)) return null;
  return new Map(written.atomIds.map((id, k) => [id, keys[k]]));
}

const merged = ([key, mirror]) => (key < mirror ? key : mirror);

// Each group's conformation in the molecule's Newman projections, where it tells apart groups on one carbon: Map
// atom id (a group's first atom on a carbon seen end on) -> its relations to the other carbon's groups, each as anti, gauche, anticlinal or eclipsed and
// that group's class as a graph (`graph`: Map id -> key), sorted. t-BuBr seen along a C–CH3 bond: the H anti to Br
// is another than the two gauche ones, which are alike. (Relations, not angles: a conformation and its mirror image
// alike, as the canonical form wants; and however the drawing is turned.)
const RELATION = { 0: 'eclipsed', 60: 'gauche', 120: 'anticlinal', 180: 'anti', 240: 'anticlinal', 300: 'gauche' };
function newmanTags(doc, members, graph) {
  const inside = new Set(members);
  const tags = new Map();
  for (const bond of endOnBonds(doc)) {
    if (!inside.has(bond.a) || !inside.has(bond.b)) continue;
    const front = groupsAround(doc, bond, 'front');
    const back = groupsAround(doc, bond, 'back');
    const tag = (mine, others, pair) => mine.forEach((g) => {
      const relations = others.map((o) => `${RELATION[pair(g.atom, o.atom)] ?? '?'}:${graph.get(o.atom) ?? o.atom}`).sort();
      tags.set(g.atom, [tags.get(g.atom), relations.join(',')].filter(Boolean).join(';'));
    });
    tag(front, back, (f, b) => dihedralBetween(doc, bond, f, b));
    tag(back, front, (b, f) => dihedralBetween(doc, bond, f, b));
  }
  // (a conformation counts only where it tells apart groups on one carbon alike otherwise, a methyl's H: not t-BuBr's
  // two front methyls, both gauche to the same H, nor them against the back carbon, a methyl that is no group here)
  const kept = new Map();
  for (const bond of endOnBonds(doc)) {
    if (!inside.has(bond.a) || !inside.has(bond.b)) continue;
    for (const side of ['front', 'back']) {
      const byClass = new Map();
      for (const g of groupsAround(doc, bond, side)) {
        const key = graph.get(g.atom) ?? g.atom;
        if (!byClass.has(key)) byClass.set(key, []);
        byClass.get(key).push(g.atom);
      }
      for (const ids of byClass.values()) {
        if (new Set(ids.map((id) => tags.get(id))).size > 1) for (const id of ids) kept.set(id, tags.get(id));
      }
    }
  }
  return kept;
}

// Each atom's class as a graph, stereo left out: the SMILES without stereo of the molecule (every H an atom) with
// that atom alone labelled (an atom map); null if RDKit can't read it
function graphKeys(doc, members, RDKit) {
  let written;
  try {
    written = writeMolfile(doc, members);
  } catch {
    return null;
  }
  const lines = written.molfile.split('\n');
  const keys = new Map();
  for (const [k, id] of written.atomIds.entries()) {
    const copy = [...lines];
    copy[4 + k] = copy[4 + k].slice(0, 60).padEnd(60) + '  1' + copy[4 + k].slice(63);
    const text = labelsWeighed(copy.join('\n'));
    const mol = RDKit.get_mol(text, JSON.stringify({ removeHs: false })) ?? RDKit.get_mol(text, JSON.stringify({ removeHs: false, sanitize: false }));
    if (!mol) return null;
    try {
      keys.set(id, mol.get_smiles(JSON.stringify({ doIsomericSmiles: false })));
    } finally {
      mol.delete();
    }
  }
  return keys;
}

// What a molecule's stereo says (null: nothing, or RDKit couldn't read it): { keys (labelledKeys), configured (it
// has stereo of its own: its isomeric SMILES an @, / or \, drawn H or not), chiral (configured, and not its own
// mirror image as drawn: a wiggly bond's centre, or a meso compound, isn't), split (the atoms whose class as a graph
// its stereo classes divide, every H drawn: a chair's ring H, axial and equatorial, an isopropyl's two methyls
// next to a stereocentre drawn; ids of the drawing, its implicit H not among them), mirrorSplit (the same where
// mirror images count apart too: an enantiotopic pair, the two H of ethanol's CH2 drawn with a wedge and a hashed
// wedge; in split they are alike) }.
function moleculeStereo(doc, members, RDKit) {
  let lines;
  try {
    lines = writeMolfile(doc, members, '', { sided: 'wedges' }).molfile.split('\n');
  } catch {
    return null;
  }
  // (only molecules with stereo drawn or a double bond: in the rest, symmetry is the graph's)
  const count = parseInt(lines[3].slice(0, 3), 10);
  const bondLines = lines.slice(4 + count, 4 + count + parseInt(lines[3].slice(3, 6), 10));
  const newman = endOnBonds(doc).some((bond) => members.includes(bond.a) && members.includes(bond.b));
  if (!newman && !bondLines.some((line) => line.slice(6, 9).trim() === '2' || line.slice(9, 12).trim() !== '0')) return null;
  const drawnKeys = labelledKeys(doc, members, RDKit);
  if (!drawnKeys) return null;
  // (a Newman projection's groups: their conformation with their class, labelledKeys's own and its mirror image's)
  let tags = new Map();
  if (newman) {
    const flat = labelledKeys(doc, members, RDKit, { flat: true });
    tags = flat ? newmanTags(doc, members, new Map([...flat].map(([id, k]) => [id, merged(k)]))) : new Map();
  }
  const keys = new Map([...drawnKeys].map(([id, [key, mirror]]) => [id, tags.has(id) ? [`${key}|${tags.get(id)}`, `${mirror}|${tags.get(id)}`] : [key, mirror]]));
  const bare = withoutDrawnHs(lines, -1);
  const mol = RDKit.get_mol(labelsWeighed((bare ? bare.lines : lines).join('\n')), JSON.stringify({ removeHs: true }));
  let configured = true;
  if (mol) {
    try {
      configured = /[@/\\]/.test(mol.get_smiles());
    } finally {
      mol.delete();
    }
  }
  let chiral = false;
  if (configured) {
    const source = bare ? bare.lines : lines;
    const n = parseInt(source[3].slice(0, 3), 10);
    const mirrored = source.map((line, k) => (k >= 4 && k < 4 + n ? (-parseFloat(line.slice(0, 10))).toFixed(4).padStart(10) + line.slice(10) : line));
    const [own, other] = [source, mirrored].map((text) => {
      const m = RDKit.get_mol(labelsWeighed(text.join('\n')), JSON.stringify({ removeHs: true }));
      try {
        return m?.get_smiles() ?? null;
      } finally {
        m?.delete();
      }
    });
    chiral = Boolean(own && other && own !== other);
  }
  // every H drawn (on a chair's free places, as Draw the H puts them; one that would turn a stereocentre round left
  // implicit), to see whether stereo tells apart the H of one atom, one drawn and one not
  const full = structuredClone(doc);
  try {
    drawHydrogensIn(full, members, RDKit);
  } catch {
    return { keys, configured, chiral, split: new Set(members), mirrorSplit: new Set(members) };
  }
  const all = [...members, ...[...full.atoms.keys()].filter((id) => !doc.atoms.has(id))];
  const stereo = labelledKeys(full, all, RDKit);
  const graph = graphKeys(full, all, RDKit);
  // (unread: as if every atom were told apart, the stereo kept)
  if (!stereo || !graph) return { keys, configured, chiral, split: new Set(members), mirrorSplit: new Set(members) };
  const byGraph = new Map();
  for (const id of all) {
    const key = graph.get(id);
    if (!byGraph.has(key)) byGraph.set(key, []);
    byGraph.get(key).push(id);
  }
  const split = new Set();
  const mirrorSplit = new Set();
  for (const ids of byGraph.values()) {
    const drawn = ids.filter((id) => doc.atoms.has(id));
    // (a Newman projection's conformation tells apart what is alike in 3D otherwise: a methyl's H, anti or gauche)
    const tag = (id) => tags.get(id) ?? '';
    if (new Set(ids.map((id) => `${merged(stereo.get(id))}|${tag(id)}`)).size > 1) for (const id of drawn) split.add(id);
    if (new Set(ids.map((id) => `${stereo.get(id)[0]}|${tag(id)}`)).size > 1) for (const id of drawn) mirrorSplit.add(id);
  }
  return { keys, configured, chiral, split, mirrorSplit };
}

// The class of an atom in the graph, as its atom map number: its stereo class (a key, above, or none) and its
// number of H, as a number of its own (not a rank among the atoms written: a drawn H left out or not leaves every
// other number as it is)
const mapNumber = (key, hydrogens) => (key ? 10 + (fnv(`${key}|${hydrogens}`) % 2000000000) : 1 + hydrogens);

// An atom's H: implicit ones (olomol's count, a count set by hand included) and those drawn as atoms
function hydrogenCount(doc, byAtom, id) {
  const atom = doc.atoms.get(id);
  if (atom.el === 'H' || atom.el === '*') return 0;
  const bonds = byAtom.get(id) ?? [];
  let implicit = 0;
  try {
    implicit = electronsOf(atom, bonds).hydrogens ?? 0;
  } catch {
    implicit = 0;
  }
  return implicit + bonds.filter((b) => !b.kind && doc.atoms.get(b.a === id ? b.b : b.a)?.el === 'H').length;
}

// A hydrogen drawn as an atom that none of a form's arrows uses (`used`: their atoms), with nothing of its own (no
// charge, isotope, unpaired electron or label) on one plain single bond to an atom not an H: left out of the graph,
// as an implicit H is, so the string is the same whether the student drew it or not
function foldable(doc, byAtom, id, used) {
  const atom = doc.atoms.get(id);
  if (atom.el !== 'H' || atom.alias || atom.charge || atom.isotope || atom.radical || used.has(id)) return false;
  const bonds = byAtom.get(id) ?? [];
  if (bonds.length !== 1 || bonds[0].kind || (bonds[0].order ?? 1) !== 1) return false;
  return doc.atoms.get(bonds[0].a === id ? bonds[0].b : bonds[0].a)?.el !== 'H';
}

// The atoms an arrow's end is at: a bond's or a new bond's two, or the one atom
const endAtoms = (end) => end.bond ?? end.newBond ?? [end.lonePair ?? end.unpairedElectron ?? end.atom];

// The aromatic ring systems (RDKit's aromaticity) of these molecules: Map bond (pairKey) -> its system's number
function aromaticSystems(doc, molecules, RDKit) {
  const systems = new Map();
  let next = 0;
  for (const members of molecules) {
    let written;
    try {
      written = writeMolfile(doc, members);
    } catch {
      continue;
    }
    const mol = RDKit.get_mol(labelsWeighed(written.molfile));
    if (!mol) continue;
    let aromatic;
    try {
      aromatic = JSON.parse(mol.get_json()).molecules[0].extensions?.find((e) => e.name === 'rdkitRepresentation')?.aromaticBonds ?? [];
    } catch {
      aromatic = [];
    } finally {
      mol.delete();
    }
    if (!aromatic.length) continue;
    const lines = written.molfile.split('\n');
    const count = parseInt(lines[3].slice(0, 3), 10);
    const pairs = aromatic.map((k) => {
      const line = lines[4 + count + k];
      return [written.atomIds[parseInt(line.slice(0, 3), 10) - 1], written.atomIds[parseInt(line.slice(3, 6), 10) - 1]];
    });
    // (bonds sharing an atom: one system, a naphthalene's two rings one)
    const system = new Map();
    const find = (id) => (system.get(id) === id ? id : find(system.get(id)));
    for (const [a, b] of pairs) {
      if (!system.has(a)) system.set(a, a);
      if (!system.has(b)) system.set(b, b);
      system.set(find(a), find(b));
    }
    const numbers = new Map();
    for (const [a, b] of pairs) {
      const root = find(a);
      if (!numbers.has(root)) numbers.set(root, next++);
      systems.set(pairKey(a, b), numbers.get(root));
    }
  }
  return systems;
}

// Every atom's class, stereo as drawn, for a page asking which atoms are alike (get('atomClasses'): "click the most
// acidic H" right whichever of equivalent H): Map id -> a short string, the same for atoms alike (the three H of a
// methyl; mirror images in a molecule that is its own mirror image; the same atom of two molecules alike), another
// for the rest. The string is the molecule's isomeric SMILES with that atom alone labelled (or its mirror image's,
// whichever comes first), hashed; wedges that tell nothing apart (moleculeStereo) left out. A molecule RDKit can't
// read: each of its atoms a class of its own.
export function atomClasses(doc, RDKit) {
  const classes = new Map();
  for (const members of fragments(doc)) {
    const info = moleculeStereo(doc, members, RDKit);
    const meaningful = info && (info.configured || members.some((id) => info.split.has(id)));
    const keys = meaningful ? info.keys : labelledKeys(doc, members, RDKit, { flat: true });
    for (const id of members) classes.set(id, keys ? fnv(merged(keys.get(id))).toString(36) : `atom${id}`);
  }
  return classes;
}

// A V2000 molfile (its lines) without its plain drawn hydrogens but the atom `keep` (an index): an H with no
// charge, isotope or unpaired electron on one single bond to an atom not an H and without a wedge. RDKit reads such an H
// beside an implicit one as a double bond's stereo (propene with one H of its CH2 drawn), and keeps it; left out,
// it is an implicit H, as in the drawing without it. → { lines, at: Map old index -> new }, or null for a molfile
// with more in it than atoms, bonds, labels, charges, unpaired electrons and isotopes.
function withoutDrawnHs(lines, keep) {
  const count = parseInt(lines[3].slice(0, 3), 10);
  const bondCount = parseInt(lines[3].slice(3, 6), 10);
  const atomLines = lines.slice(4, 4 + count);
  const bondLines = lines.slice(4 + count, 4 + count + bondCount);
  const rest = [];
  const aliases = []; // [index, text]
  const after = lines.slice(4 + count + bondCount);
  for (let k = 0; k < after.length; k++) {
    if (after[k].startsWith('A  ')) aliases.push([parseInt(after[k].slice(3), 10) - 1, after[++k] ?? '']);
    else rest.push(after[k]);
  }
  if (rest.some((line) => !/^M {2}(CHG|RAD|ISO|END)/.test(line))) return null;
  const entries = (line) => Array.from({ length: parseInt(line.slice(6, 9), 10) }, (_, i) => [parseInt(line.slice(9 + 8 * i, 13 + 8 * i), 10) - 1, parseInt(line.slice(13 + 8 * i, 17 + 8 * i), 10)]);
  const named = new Set(rest.filter((line) => line !== 'M  END').flatMap((line) => entries(line).map(([atom]) => atom)));
  const el = (k) => atomLines[k].slice(31, 34).trim();
  const bonds = bondLines.map((line) => [parseInt(line.slice(0, 3), 10) - 1, parseInt(line.slice(3, 6), 10) - 1, parseInt(line.slice(6, 9), 10), parseInt(line.slice(9, 12), 10)]);
  // (atoms with a wedge keep their H: RDKit reads such a centre from every bond drawn, as a Newman projection's,
  // whose carbons lie on each other, needs it; and takes them off itself once read)
  const wedged = new Set(bonds.filter(([, , , stereo]) => stereo).flatMap(([a, b]) => [a, b]));
  const drop = new Set();
  for (let k = 0; k < count; k++) {
    if (k === keep || el(k) !== 'H' || named.has(k)) continue;
    const mine = bonds.filter(([a, b]) => a === k || b === k);
    if (mine.length !== 1) continue;
    const [a, b, order] = mine[0];
    const atom = a === k ? b : a;
    if (order === 1 && !wedged.has(k) && !wedged.has(atom) && el(atom) !== 'H') drop.add(k);
  }
  const at = new Map();
  for (let k = 0; k < count; k++) if (!drop.has(k)) at.set(k, at.size);
  const keptBonds = bonds.map((bond, k) => [bond, bondLines[k]]).filter(([[a, b]]) => at.has(a) && at.has(b));
  const out = [...lines.slice(0, 3), `${pad(at.size, 3)}${pad(keptBonds.length, 3)}${lines[3].slice(6)}`];
  for (let k = 0; k < count; k++) if (at.has(k)) out.push(atomLines[k]);
  for (const [[a, b], line] of keptBonds) out.push(`${pad(at.get(a) + 1, 3)}${pad(at.get(b) + 1, 3)}${line.slice(6)}`);
  for (const [atom, text] of aliases) if (at.has(atom)) out.push(`A  ${pad(at.get(atom) + 1, 3)}`, text);
  for (const line of rest) {
    if (line === 'M  END') continue;
    const list = entries(line).filter(([atom]) => at.has(atom));
    if (list.length) out.push(`${line.slice(0, 6)}${pad(list.length, 3)}${list.map(([atom, value]) => `${pad(at.get(atom) + 1, 4)}${pad(value, 4)}`).join('')}`);
  }
  out.push('M  END');
  return { lines: out, at };
}

// These atoms' canonical SMILES (RDKit's, isomeric, hydrogens drawn out or not alike, labels told apart), '?' if RDKit
// can't read them: a molecule of a scheme (scheme.js)
export function smilesOfAtoms(doc, ids, RDKit) {
  try {
    return canonicalSmiles(RDKit, writeMolfile(doc, ids).molfile, { removeHs: true }) ?? '?';
  } catch {
    return '?';
  }
}

// Each molecule's canonical SMILES (RDKit's, isomeric, hydrogens drawn out or not alike, labels told apart), in the
// drawing's order: to compare molecules where bond orders and charges count (resonance forms), which InChIKeys don't tell apart
export function canonicalSmilesOf(doc, RDKit) {
  return fragments(doc).map((members) => {
    try {
      return canonicalSmiles(RDKit, writeMolfile(doc, members).molfile, { removeHs: true }) ?? '?';
    } catch {
      return '?';
    }
  });
}

// Each molecule as a page checking answers asks about it (get('molecules')), in the drawing's order: { atoms: ids, smiles (as
// canonicalSmilesOf), lewis (the same, with the lone pairs shown on each atom and its δ+ or δ− counted: a Lewis
// structure's), pairs (with the lone pairs alone), formula ("C4H10O", with its charge: "NO3-"), chiral (true: not its own mirror image as drawn; drawn
// flat, true where it has a stereocentre, one of its stereoisomers chiral then; false; null: unread), contains (with a
// `group`, { doc, ids }: whether the molecule has those atoms of that drawing, bonded so, groupSmarts: an ester) }.
// `drawOut` (async: a doc and atom ids → { doc, ids }, the bridge's): abbreviations (CHO, OMe) drawn out first, so a
// label and the atoms it stands for are the same molecule.
export async function moleculeFacts(doc, RDKit, group = null, drawOut = async (d, ids) => ({ doc: d, ids })) {
  const byAtom = bondsByAtom(doc);
  let query = null;
  if (group?.ids.length) {
    try {
      query = RDKit.get_qmol(groupSmarts(group.doc, group.ids));
    } catch {
      query = null;
    }
  }
  try {
    const all = [];
    for (const members of fragments(doc)) all.push(await one(members));
    return all;
  } finally {
    query?.delete();
  }
  async function one(members) {
    {
      const facts = { atoms: members, smiles: '?', lewis: '?', pairs: '?', formula: '', chiral: null, contains: null };
      try {
        const { formula, charge } = formulaOf(doc, members);
        facts.formula = formulaText(formula) + (charge ? `${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '-'}` : '');
      } catch {
        // (a label olomol doesn't know: no formula)
      }
      let written;
      const out = await drawOut(doc, members);
      const drawn = out.doc;
      try {
        written = writeMolfile(drawn, out.ids);
      } catch {
        return facts;
      }
      facts.smiles = canonicalSmiles(RDKit, written.molfile, { removeHs: true }) ?? '?';
      // (each atom's lone pairs shown and δ as its atom map number: the canonical SMILES counts them, alike atoms alike)
      const shown = (atom, deltas) => {
        const want = atom.lonePairs;
        const pairs = want === null || want === undefined ? 0 : want === 'auto' ? electronsOf(atom, (drawn === doc ? byAtom : bondsByAtom(drawn)).get(atom.id)).lonePairs : Math.min(want, 4);
        const delta = !deltas ? 0 : atom.partialCharge > 0 ? 1 : atom.partialCharge < 0 ? 2 : 0;
        return pairs || delta ? 1 + pairs * 3 + delta : 0;
      };
      const labelled = (deltas) => {
        const lines = written.molfile.split('\n');
        written.atomIds.forEach((id, k) => {
          const map = shown(drawn.atoms.get(id), deltas);
          if (map) lines[4 + k] = lines[4 + k].slice(0, 60).padEnd(60) + pad(map, 3) + lines[4 + k].slice(63);
        });
        return canonicalSmiles(RDKit, lines.join('\n'), { removeHs: true }) ?? '?';
      };
      facts.lewis = labelled(true);
      facts.pairs = labelled(false); // (the lone pairs alone: which of the two is off, told)
      const mol = RDKit.get_mol(written.molfile);
      if (!mol) return facts;
      try {
        const isomeric = mol.get_smiles();
        if (isomeric.includes('@')) {
          const mirrored = RDKit.get_mol(isomeric.replace(/@@?/g, (m) => (m === '@' ? '@@' : '@')));
          try {
            facts.chiral = mirrored ? mirrored.get_smiles() !== isomeric : null;
          } finally {
            mirrored?.delete();
          }
        } else facts.chiral = JSON.parse(mol.get_descriptors()).NumAtomStereoCenters > 0;
        if (query) facts.contains = mol.get_substruct_match(query) !== '{}';
      } finally {
        mol.delete();
      }
      return facts;
    }
  }
}

// A group of a molecule (`ids`, picked in it) as SMARTS, to find it in others: its atoms by element and charge, a
// heteroatom with as many H as it has in the molecule (an alcohol's O–H is no ether's O, an ester's O no acid's
// however little of it is picked), a carbon with any; its bonds by order, single and double ones aromatic too (a
// phenyl drawn either Kekulé way); labels as any atom. Hydrogens drawn as atoms count as their atom's H.
export function groupSmarts(doc, ids) {
  const byAtom = bondsByAtom(doc);
  const keep = new Set(ids.filter((id) => doc.atoms.has(id) && doc.atoms.get(id).el !== 'H'));
  const covalent = (b) => !b.kind || b.kind === 'dative';
  const hydrogens = (a) => electronsOf(a, byAtom.get(a.id) ?? []).hydrogens + (byAtom.get(a.id) ?? []).filter((b) => covalent(b) && doc.atoms.get(b.a === a.id ? b.b : b.a)?.el === 'H').length;
  const atomSmarts = (id) => {
    const a = doc.atoms.get(id);
    if (a.alias || a.el === '*') return '*';
    const parts = [`#${atomicNumber(a.el)}`];
    if (a.el !== 'C') parts.push(`H${hydrogens(a)}`);
    parts.push(a.charge ? `${a.charge > 0 ? '+' : '-'}${Math.abs(a.charge)}` : '+0');
    return `[${parts.join(';')}]`;
  };
  const bondSmarts = (b) => (b.order === 3 ? '#' : b.order === 2 ? '=,:' : '-,:');
  const near = (id) => (byAtom.get(id) ?? []).filter((b) => covalent(b) && keep.has(b.a) && keep.has(b.b));
  const other = (b, id) => (b.a === id ? b.b : b.a);
  // (a spanning tree; the bonds left over close rings)
  const seen = new Set();
  const tree = new Set();
  const closures = new Map();
  const walk = (id) => {
    seen.add(id);
    for (const b of near(id)) {
      if (tree.has(b.id) || closures.has(b.id)) continue;
      if (seen.has(other(b, id))) closures.set(b.id, closures.size + 1);
      else { tree.add(b.id); walk(other(b, id)); }
    }
  };
  const opened = new Set();
  const write = (id, from) => {
    let text = atomSmarts(id);
    for (const b of near(id).filter((x) => closures.has(x.id))) {
      const digit = closures.get(b.id) > 9 ? `%${closures.get(b.id)}` : String(closures.get(b.id));
      text += opened.has(b.id) ? digit : `${bondSmarts(b)}${digit}`;
      opened.add(b.id);
    }
    const next = near(id).filter((b) => tree.has(b.id) && b.id !== from);
    next.forEach((b, k) => {
      const part = `${bondSmarts(b)}${write(other(b, id), b.id)}`;
      text += k < next.length - 1 ? `(${part})` : part;
    });
    return text;
  };
  const parts = [];
  for (const id of keep) {
    if (seen.has(id)) continue;
    walk(id);
    parts.push(write(id, null));
  }
  return parts.join('.');
}

// The atoms `ids` (and the bonds among them) with `arrows` (arrows.js), as a V3000 molfile RDKit reads unchecked.
// `maps`: each atom's map number (mapNumber: its class and H, which RDKit's canonical order counts); `aromatic`:
// the bonds (pairKey) written as aromatic
function graphMolfile(doc, ids, arrows, maps, aromatic = new Set()) {
  const index = new Map(ids.map((id, k) => [id, k + 1]));
  const byAtom = bondsByAtom(doc);
  const atoms = ids.map((id) => {
    const a = doc.atoms.get(id);
    const label = a.el === '*' || a.alias;
    return { el: label ? 'R#' : a.el, charge: a.charge ?? 0, isotope: label ? labelMass(a.alias ?? '*') : a.isotope ?? 0, radical: ((code) => (code > 3 ? 0 : code))(radicalCodeOf(a, byAtom.get(id) ?? [])), map: label ? labelMap(a.alias ?? '*') : maps.get(id) ?? 0 };
  });
  const bonds = [];
  for (const b of doc.bonds.values()) {
    if (b.kind === 'link' || !index.has(b.a) || !index.has(b.b)) continue;
    const order = Math.min(3, Math.max(1, b.order ?? 1));
    if (b.kind) {
      // (a partial, hydrogen or dative bond: an atom between its two, the dative one's acceptor on a double bond)
      atoms.push({ el: BOND, charge: 0, isotope: (KIND[b.kind] ?? 9) * 10 + order, radical: 0 });
      bonds.push([atoms.length, index.get(b.a), 1], [atoms.length, index.get(b.b), b.kind === 'dative' ? 2 : 1]);
    } else bonds.push([index.get(b.a), index.get(b.b), aromatic.has(pairKey(b.a, b.b)) ? 4 : order]);
  }
  const ends = (end) => endAtoms(end).filter((id) => index.has(id));
  for (const arrow of arrows) {
    // (an orbital end also names its atom, arrows.js: an orbital's, whatever else it has)
    const kindOf = (kinds, end) => (end.orbital !== undefined ? 'orbital' : Object.keys(kinds).find((key) => end[key] !== undefined));
    const fromKind = kindOf(FROM, arrow.from);
    const toKind = kindOf(TO, arrow.to);
    atoms.push({ el: TAIL, charge: 0, isotope: arrow.electrons * 10 + FROM[fromKind], radical: 0 });
    const tail = atoms.length;
    atoms.push({ el: HEAD, charge: 0, isotope: TO[toKind], radical: 0 });
    const head = atoms.length;
    bonds.push([tail, head, 1]);
    for (const id of ends(arrow.from)) bonds.push([tail, index.get(id), 1]);
    for (const id of ends(arrow.to)) bonds.push([head, index.get(id), 1]);
  }
  // (V3000: a class number is larger than V2000's three places hold, a label's mass than its four)
  const lines = ['', '  olomol canonical', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${atoms.length} ${bonds.length} 0 0 0`, 'M  V30 BEGIN ATOM'];
  atoms.forEach((a, k) => {
    const props = [a.charge && `CHG=${a.charge}`, a.radical && `RAD=${a.radical}`, a.isotope && `MASS=${a.isotope}`].filter(Boolean);
    lines.push(`M  V30 ${k + 1} ${a.el} 0 0 0 ${a.map ?? 0}${props.map((x) => ` ${x}`).join('')}`);
  });
  lines.push('M  V30 END ATOM', 'M  V30 BEGIN BOND');
  bonds.forEach(([a, b, order], k) => lines.push(`M  V30 ${k + 1} ${order} ${a} ${b}`));
  lines.push('M  V30 END BOND', 'M  V30 END CTAB');
  lines.push('M  END');
  return lines.join('\n');
}

// RDKit's canonical SMILES of a molfile (a V2000 one, writeMolfile's: its labels told apart; or V3000 as it is)
function canonicalSmiles(RDKit, molfile, details) {
  const mol = RDKit.get_mol(molfile.includes('V3000') ? molfile : labelsWeighed(molfile), JSON.stringify(details));
  if (!mol) return null;
  try {
    return mol.get_smiles();
  } finally {
    mol.delete();
  }
}

export function canonicalForms(doc, RDKit, { step = [...doc.atoms.keys()], products = null } = {}) {
  const drawn = groupsDrawnOut(doc, RDKit, [step, products ?? []]);
  const [stepIds, productIds] = drawn.sets;
  doc = drawn.doc;
  const arrows = arrowsOf(doc);
  const raw = { sanitize: false, removeHs: false };
  const byAtom = bondsByAtom(doc);
  const inStep = new Set(stepIds);
  const molecules = fragments(doc).filter((members) => members.every((id) => inStep.has(id)));
  const stereo = new Map(); // id -> its molecule's moleculeStereo
  for (const members of molecules) {
    const info = moleculeStereo(doc, members, RDKit);
    if (info) for (const id of members) stereo.set(id, info);
  }
  const systems = aromaticSystems(doc, molecules, RDKit);
  const hydrogens = new Map(stepIds.map((id) => [id, hydrogenCount(doc, byAtom, id)]));
  const form = (list) => {
    const used = new Set(list.flatMap((arrow) => [...endAtoms(arrow.from), ...endAtoms(arrow.to)]));
    const kept = stepIds.filter((id) => !foldable(doc, byAtom, id, used));
    // (a molecule's stereo classes where they say something in this form)
    // (next to a molecule chiral as drawn that an arrow of this form uses, mirror-image atoms of an achiral one are
    // two answers: a chiral base takes the pro-R or the pro-S H of ethanol's CH2, not either)
    const handed = [...new Set([...used].map((id) => stereo.get(id)).filter((info) => info?.chiral))].length > 0;
    const counts = new Set();
    for (const id of kept) {
      const info = stereo.get(id);
      if (info && (info.configured || (handed ? info.mirrorSplit : info.split).has(id))) counts.add(info);
    }
    // (aromatic systems no arrow of this form starts or ends on a bond of: aromatic bonds)
    const touched = new Set(list.flatMap((arrow) => [arrow.from, arrow.to]).filter((end) => end.bond).map((end) => systems.get(pairKey(...end.bond))));
    const aromatic = new Set([...systems].filter(([, system]) => !touched.has(system)).map(([key]) => key));
    const write = (side) => {
      const maps = new Map(kept.map((id) => {
        const info = stereo.get(id);
        return [id, mapNumber(info && counts.has(info) ? info.keys.get(id)[side] : null, hydrogens.get(id) ?? 0)];
      }));
      return canonicalSmiles(RDKit, graphMolfile(doc, kept, list, maps, aromatic), raw);
    };
    const own = write(0);
    if (!counts.size) return own;
    // (the step and its mirror image, every molecule mirrored: the first of the two)
    const mirror = write(1);
    return own && mirror ? (own < mirror ? own : mirror) : null;
  };
  let productSmiles = null;
  if (products?.length) {
    const inProducts = new Set(productIds);
    productSmiles = fragments(doc).filter((members) => members.some((id) => inProducts.has(id))).map((members) => {
      try {
        return canonicalSmiles(RDKit, writeMolfile(doc, members).molfile, { removeHs: true }) ?? '?';
      } catch {
        return '?';
      }
    }).sort().join('.');
  }
  const curvedArrows = arrows.map((arrow) => form([arrow]));
  // (arrows: curvedArrows by its name before 0.6.0, for pages written then)
  return { step: form(arrows), curvedArrows, arrows: curvedArrows, products: productSmiles };
}
