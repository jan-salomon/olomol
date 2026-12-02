// Hydrogens, lone pairs and unpaired electrons of each atom, from its
// element, charge, bonds and radical state:
//   implicit H = the smallest allowed valence that fits − bond orders − unpaired electrons
//   lone pairs = (valence electrons − charge − bond orders − H − unpaired electrons) / 2
// for main-group elements (others get no lone pairs). The same rules as
// RDKit's for the usual cases; checked against it in the tests.
//
// Unpaired electrons are set by hand (atom.radical, below) or, by default (0), as the electron count gives them
// (impliedCode): an atom whose H count leaves an odd number of electrons has one unpaired (·CH₃, ·NH₂, ·Cl:
// the H count set one lower, or the radical tool, which does that); a lone atom with its H count set to 0 is its
// Lewis symbol (Na·, ·Ċ̣·, ·Ṇ̈·, ·Ö̤·, ·Cl, H·); one with an even number more than its valence leaves (a carbene's
// CH₂) has them together, ••; anything else is paired.
import { atomicNumber, isMainGroup, valenceElectrons, valencesOf } from './elements.js';
import { bondsByAtom } from '../model/doc.js';
import { overfullLabel } from './abbreviations.js';
import { t } from '../i18n/i18n.js';

// Electrons not in bonds or pairs, per radical code: as in molfiles (0 none, 1 singlet: two electrons
// together, 2 doublet: one, 3 triplet: two) and on (4: three, 5: four), for Lewis symbols (·Ṇ̈·, ·Ċ̣·),
// which molfiles can't say (written there as the atom without its H).
export const RADICAL_ELECTRONS = { 0: 0, 1: 2, 2: 1, 3: 2, 4: 3, 5: 4 };
// How they are drawn: the dots of each place (a singlet's two together; from a triplet on, each unpaired
// electron on a place of its own, as a Lewis symbol fills its sides singly before pairing).
export const RADICAL_PLACES = { 0: [], 1: [2], 2: [1], 3: [1, 1], 4: [1, 1, 1], 5: [1, 1, 1, 1] };
// (0: none set, as the electron count gives: see impliedUnpaired)

// The radical code an atom left to itself (radical 0) is drawn with, of `free` electrons not in bonds or with H: as
// its count gives them. Only where the H count is set by hand or comes from the valence rules: a lone Na or Al of an equation
// (no H of its own) stays Na, not Na·, until its H count is set to 0.
function impliedCode(atom, bonds, bondOrder, hydrogens, free, valences) {
  if (free <= 0 || atom.alias || bonds.some((b) => b.kind === 'partial')) return 0;
  const handSet = atom.hCount !== null && atom.hCount !== undefined;
  if (!handSet && !valences) return 0;
  // (a lone atom: no bond, nor a dative one, nor an H)
  if (atom.hCount === 0 && bondOrder === 0 && !bonds.some((b) => b.kind === 'dative')) return CODE_OF[Math.min(free, 8 - free, 4)] ?? 0;
  if (free % 2) return 2;
  // (an even number of electrons more than the valence leaves, from an H count set lower: a carbene's, a
  // nitrene's pair, drawn together (••) so that it shows without the lone pairs: CH₂, NH, CCl₂)
  const valence = handSet && valences?.find((v) => v >= bondOrder + hydrogens);
  return valence !== undefined && valence !== false && valence - bondOrder - hydrogens >= 2 ? 1 : 0;
}
// unpaired electrons -> the radical code that draws them (RADICAL_PLACES)
const CODE_OF = { 1: 2, 2: 3, 3: 4, 4: 5 };

// For one atom: { hydrogens, lonePairs, unpaired, bondOrder, error }, and when its unpaired electrons are as the
// count gives them (implied), radicalCode: the code that draws them.
// `error` also says when a radical set by hand leaves an electron unpaired that it doesn't draw (an odd one left).
// `error` is a short explanation if the atom has more bonds than allowed.
// A partial bond (in a transition state) counts as a bond, but more bonds
// than allowed are no error there (the carbon of an SN2 transition state);
// hydrogen and dative bonds count nothing, except that a dative bond uses
// one lone pair of its donor.
export function electronsOf(atom, bonds) {
  const bondOrder = bonds.reduce((sum, bond) => sum + (bond.kind && bond.kind !== 'partial' ? 0 : bond.order), 0);
  const donated = 2 * bonds.filter((bond) => bond.kind === 'dative' && bond.a === atom.id).length;
  const partial = bonds.some((bond) => bond.kind === 'partial');
  const unpaired = RADICAL_ELECTRONS[atom.radical ?? 0] ?? 0;
  const z = atomicNumber(atom.el);
  const valences = valencesOf(atom.el, atom.charge);
  let hydrogens = 0;
  let error = null;
  if (overfullLabel(atom, bonds)) error = t('{label} stands for a group on one bond', { label: atom.alias });
  if (atom.hCount !== null && atom.hCount !== undefined) {
    hydrogens = atom.hCount;
  } else if (valences) {
    const fits = valences.find((v) => v >= bondOrder + unpaired);
    if (fits !== undefined) hydrogens = fits - bondOrder - unpaired;
    else if (!partial) error = atom.charge ? t("{el} with this charge can't have {n} bonds", { el: atom.el, n: bondOrder }) : t("{el} can't have {n} bonds", { el: atom.el, n: bondOrder });
  }
  let lonePairs = 0;
  if (z && isMainGroup(z) && z > 2) {
    const free = valenceElectrons(z) - atom.charge - bondOrder - hydrogens - unpaired - donated;
    if (free < 0 && !error && !partial) error = t('{el} has too few electrons for this', { el: atom.el });
    if (atom.radical && free > 0 && free % 2 && !error && !partial) error = t('{el} has an odd electron left over: its unpaired electrons as set don’t fit (set them to auto)', { el: atom.el });
    // (not on an atom in error already, O with three bonds: its electrons are no count to go by)
    const code = atom.radical || error ? 0 : impliedCode(atom, bonds, bondOrder, hydrogens, free, valences);
    const implied = RADICAL_ELECTRONS[code];
    lonePairs = Math.max(0, Math.floor((free - implied) / 2));
    if (code) return { hydrogens, lonePairs, unpaired: implied, implied, radicalCode: code, bondOrder, error };
  } else if (z === 1 && !atom.radical && atom.hCount === 0 && !atom.charge && !bondOrder && !bonds.some((b) => b.kind === 'dative')) {
    // (a lone H atom with no H of its own: H·)
    return { hydrogens, lonePairs, unpaired: 1, implied: 1, radicalCode: 2, bondOrder, error };
  }
  return { hydrogens, lonePairs, unpaired, bondOrder, error };
}

// The radical code an atom is drawn with: set by hand, or as its electron count gives (0: none).
export function radicalCodeOf(atom, bonds) {
  return atom.radical || electronsOf(atom, bonds).radicalCode || 0;
}

// A radical set by hand that is just what the count gives (read from a molfile or SMILES, [CH3] with its H
// count; or chosen in the panel): kept as auto, so that the drawing changes as its count does.
export function radicalAsAuto(atom, bonds) {
  if (!atom.radical) return true;
  return sameElectrons(atom, { ...atom, radical: 0 }, bonds);
}
function sameElectrons(a, b, bonds) {
  const [x, y] = [electronsOf(a, bonds), electronsOf(b, bonds)];
  return !x.error && !y.error && x.hydrogens === y.hydrogens && x.unpaired === y.unpaired && x.lonePairs === y.lonePairs
    && (a.radical || x.radicalCode || 0) === (b.radical || y.radicalCode || 0);
}

// One way to keep a radical, whichever way it was made (the panel, an old file, a molfile): a radical set by hand on
// an atom whose hydrogens are automatic, that its H count set as it is would give anyway (·CH₃: radical 2 and four
// less one H), kept as that H count, the radical automatic; so a bond drawn to it later uses its electron, as the
// radical tool's does. A radical that is what the count gives already: automatic. Anything else as it is.
export function settleRadical(atom, bonds) {
  if (!atom.radical) return;
  if (atom.hCount === null || atom.hCount === undefined) {
    const pinned = { ...atom, hCount: electronsOf(atom, bonds).hydrogens, radical: 0 };
    if (sameElectrons(atom, pinned, bonds)) Object.assign(atom, { hCount: pinned.hCount, radical: 0 });
  } else if (radicalAsAuto(atom, bonds)) atom.radical = 0;
}

// The radical tool and the . key over an atom: an unpaired electron on, by the smallest change, or off again.
// On: one H fewer, its electron left unpaired (·CH₃; a bond drawn to it later uses it); an atom without an H:
// one of its lone pairs as two unpaired electrons. Off: a radical set by hand back to auto, an H count set by
// hand back to the valence's (·CH₃ → CH₄, ·Cl → HCl). Returns false if there was nothing to do.
// `want`: 'on' or 'off' only (a selection: all on, or all off); else on or off as the atom is.
export function toggleRadical(doc, id, bonds, want = null) {
  const atom = doc.atoms.get(id);
  const e = electronsOf(atom, bonds);
  // (an atom in error already, O with three bonds: its electrons are no count to go by; a radical set by hand still
  // goes off, also where it is what put the atom in error, an odd electron left over)
  if (want === (e.unpaired ? 'on' : 'off')) return false;
  if (e.error && !(atom.radical && want !== 'on')) return false;
  if (e.unpaired) {
    // off: what was set by hand, a radical and an H count, back to automatic (a set radical with a set H count
    // that gives the dot anyway: both, in one press)
    if (!atom.radical && (atom.hCount === null || atom.hCount === undefined)) return false;
    atom.radical = 0;
    if (electronsOf(atom, bonds).unpaired) atom.hCount = null;
  } else if (e.hydrogens > 0) {
    atom.hCount = e.hydrogens - 1;
    // (where the count gives no dot, next to a partial bond, on a metal: the dot set by hand, the H count kept)
    if (!electronsOf(atom, bonds).unpaired) Object.assign(atom, { hCount: e.hydrogens, radical: 2 });
  } else if (e.lonePairs > 0) {
    atom.hCount = e.hydrogens;
    atom.radical = 3;
  } else if (!atom.alias && atomicNumber(atom.el) && !isMainGroup(atomicNumber(atom.el))) atom.radical = 2; // (a metal: set)
  else return false;
  // (an H count set by hand that is the valence's anyway: back to automatic)
  if (atom.hCount !== null && atom.hCount !== undefined && !atom.radical) {
    const auto = electronsOf({ ...atom, hCount: null }, bonds);
    if (auto.hydrogens === atom.hCount && !auto.unpaired && !electronsOf(atom, bonds).unpaired) atom.hCount = null;
  }
  showLewisPairs(atom, bonds);
  return true;
}

// settleRadical for the atoms `ids` of `doc` (all of them by default): what a file read says, kept one way
export function settleRadicals(doc, ids = [...doc.atoms.keys()]) {
  const byAtom = bondsByAtom(doc);
  for (const id of ids) if (doc.atoms.get(id)?.radical) settleRadical(doc.atoms.get(id), byAtom.get(id) ?? []);
}

// A lone atom with no H left is a Lewis symbol, which shows all its electrons: its lone pairs come on with its dots
// (·Ṇ̈·, ·Ö̤·), as they do when its unpaired electrons are set in the panel
export function showLewisPairs(atom, bonds) {
  if (atom.hCount === 0 && !bonds.length && (atom.lonePairs === null || atom.lonePairs === undefined) && electronsOf(atom, bonds).lonePairs) atom.lonePairs = 'auto';
}

// electronsOf for every atom: Map id -> result.
export function electronsByAtom(doc, byAtom = bondsByAtom(doc)) {
  const result = new Map();
  for (const atom of doc.atoms.values()) result.set(atom.id, electronsOf(atom, byAtom.get(atom.id)));
  return result;
}
