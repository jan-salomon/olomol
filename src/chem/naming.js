// IUPAC names of the molecules drawn. Octet Draw's namer names a molecule (src/vendor/octet), and OPSIN reads the
// name back (src/vendor/opsin): a name is given only where OPSIN's structure is the molecule drawn, atom for atom,
// charges, isotopes and stereo as drawn (RDKit's canonical SMILES the same). Where the namer has no name, or its name
// reads as something else, there is none: no name is better than a wrong one.
//
// Both run in a worker (namingWorker.js), started the first time a name is asked for; OPSIN downloads then (about
// 1.5 MB). In Node (the tests) they run in this thread.
import { bondsByAtom, emptyDoc, isCovalent } from '../model/doc.js';
import { fragments } from '../model/graph.js';
import { cachedNumbering } from './numbering.js';
import { electronsOf, radicalCodeOf } from './valence.js';
import { stereoLabels } from './stereo.js';
import { withGroupsDrawnOut } from '../editor/abbreviate.js';
import { writeMolfile } from '../io/molfile.js';
import { getRDKit } from '../io/rdkit.js';
import { progress } from '../io/download.js';
import { cidOf, lookUp } from '../io/pubchem.js';

// --- the worker ---

let worker = null;
let nextId = 1;
const waiting = new Map();
let local = null; // (Node: namingEngine.js itself)

function stop(error) {
  for (const job of waiting.values()) job.reject(error);
  waiting.clear();
  worker?.terminate();
  worker = null;
  progress('OPSIN', null);
}

async function call(message) {
  if (typeof Worker === 'undefined') {
    // (a name the build doesn't follow: the browser has the worker, which bundles the engine itself)
    local ??= import(/* @vite-ignore */ ['.', 'namingEngine.js'].join('/'));
    const engine = await local;
    return message.op === 'name' ? engine.iupacNameWhy(message.graph) : message.op === 'locants' ? engine.iupacNumbering(message.graph) : engine.readName(message.name);
  }
  if (!worker) {
    worker = new Worker(new URL('./namingWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if ('progress' in data) return progress('OPSIN', data.progress);
      const job = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) job?.reject(new Error(data.error));
      else job?.resolve(data.result);
    };
    worker.onerror = (event) => stop(new Error(event.message || 'the namer failed to load'));
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, ...message });
  });
}

// --- a molecule as the namer's graph ---

// The molecule `members` (atom ids, abbreviations drawn out) alone: its atoms and the bonds among them
// (copies: the drawing may change while the name is worked out (OPSIN downloading), and the name is checked against
// this molecule, kept by its graph; with the drawing's own atoms a name checked against the changed molecule was
// kept as wrong for the molecule it was asked for)
function moleculeDoc(doc, members) {
  const ids = new Set(members);
  const own = emptyDoc();
  for (const id of members) own.atoms.set(id, structuredClone(doc.atoms.get(id)));
  for (const bond of doc.bonds.values()) if (ids.has(bond.a) && ids.has(bond.b)) own.bonds.set(bond.id, structuredClone(bond));
  return own;
}

// An H drawn as an atom that is only a molecule's hydrogen: on one atom by a plain single bond, no charge, mass,
// radical or wedge of its own. The namer counts it on its atom (a CH3 drawn with its H is a methyl).
function plainH(doc, atom, bonds) {
  if (atom.el !== 'H' || atom.charge || atom.isotope || atom.radical || bonds.length !== 1) return false;
  const [bond] = bonds;
  return isCovalent(bond) && bond.order === 1 && !bond.stereo && doc.atoms.get(bond.a === atom.id ? bond.b : bond.a)?.el !== 'H';
}

// Octet's graph of a molecule ({ atoms: [{ el, charge, h, cip?, iso? }], bonds: [{ a, b, order, cip? }] }), or
// { why } where it can't hold it. `stereo`: R/S and E/Z labels (stereo.js), by atom and bond id. The links of One
// compound join nothing: a salt's ions are parts of one graph, which the namer names as a salt.
export function namingGraph(doc, stereo = { atoms: new Map(), bonds: new Map() }) {
  return graphWithIds(doc, stereo).graph;
}

// namingGraph, and the atom id of each of its atoms
function graphWithIds(doc, stereo) {
  const byAtom = bondsByAtom(doc);
  const atoms = [...doc.atoms.values()];
  if (atoms.some((a) => a.el === '*' || a.alias)) return { graph: { why: 'label' } };
  if (atoms.some((a) => radicalCodeOf(a, byAtom.get(a.id) ?? []))) return { graph: { why: 'radical' } };
  for (const bond of doc.bonds.values()) {
    if (bond.kind === 'link' || bond.kind === 'hbond') continue;
    if (!isCovalent(bond) || ![1, 2, 3].includes(bond.order)) return { graph: { why: 'bond' } };
  }
  const folded = new Set(atoms.filter((a) => plainH(doc, a, byAtom.get(a.id))).map((a) => a.id));
  const kept = atoms.filter((a) => !folded.has(a.id));
  if (!kept.length) return { graph: { why: 'empty' } };
  const index = new Map(kept.map((a, k) => [a.id, k]));
  return { ids: kept.map((a) => a.id), graph: {
    atoms: kept.map((a) => {
      const bonds = byAtom.get(a.id);
      const drawnH = bonds.filter((b) => isCovalent(b) && folded.has(b.a === a.id ? b.b : b.a)).length;
      const label = stereo.atoms.get(a.id);
      return {
        el: a.el, charge: a.charge ?? 0, h: (electronsOf(a, bonds).hydrogens ?? 0) + drawnH,
        ...(/^[RSrs]$/.test(label ?? '') && { cip: label }), ...(a.isotope && { iso: a.isotope }),
      };
    }),
    bonds: [...doc.bonds.values()].filter((b) => isCovalent(b) && index.has(b.a) && index.has(b.b)).map((b) => {
      const label = stereo.bonds.get(b.id);
      return { a: index.get(b.a), b: index.get(b.b), order: b.order, ...(/^[EZ]$/.test(label ?? '') && { cip: label }) };
    }),
  } };
}

// --- names ---

// The same molecule, the same answer: by its graph (atoms in their order), a few hundred kept
const known = new Map();
const KEEP = 500;

// RDKit's canonical isomeric SMILES of a molfile or SMILES (its H atoms taken in), or null
function canonical(RDKit, input) {
  const mol = RDKit.get_mol(input, JSON.stringify({ removeHs: true }));
  if (!mol) return null;
  try {
    return mol.get_smiles();
  } finally {
    mol.delete();
  }
}

// The name of the molecule with the atoms `members` of `doc` (a salt made One compound: its ions together): { name }
// where it has one OPSIN reads back as it, else { why }: 'label' (a label not drawn out, *), 'radical', 'bond' (a
// dative, partial or aromatic bond), 'empty', 'namer' (the namer has none; `detail`: its reason), 'unread' (OPSIN
// can't read the name), 'other' (OPSIN reads it as another structure), 'failed' (something broke: `detail`).
export async function nameOf(doc, members) {
  const prepared = await prepare(doc, members);
  return prepared.why ? prepared : prepared.answer;
}

// The molecule drawn out, as the namer's graph, and its name (a promise; kept by graph)
async function prepare(doc, members) {
  let drawn;
  try {
    drawn = await withGroupsDrawnOut(doc, members);
  } catch (error) {
    return { why: 'failed', detail: String(error?.message ?? error) };
  }
  const atomIds = drawn.ids.filter((id) => drawn.doc.atoms.has(id));
  const own = moleculeDoc(drawn.doc, atomIds);
  const stereo = await stereoLabels(own);
  const { graph, ids } = graphWithIds(own, stereo);
  if (graph.why) return graph;
  const key = JSON.stringify(graph);
  if (!known.has(key)) {
    if (known.size >= KEEP) known.delete(known.keys().next().value);
    const answer = checkedName(own, atomIds, graph);
    known.set(key, answer);
    answer.then((result) => result.why === 'failed' && known.delete(key)); // (a download that failed: tried again)
  }
  return { answer: known.get(key), graph, ids };
}

// The numbering of the molecule as its name numbers it (fused rings: 4a, 8a; steroids: their ring atoms 1 to 17, as
// cyclopenta[a]phenanthrene's), its parent's and its substituents' (from where each joins, primed in the order the
// name cites them: CBD's menthene ring 1′ to 6′, its pentyl 1″ to 5″; one-atom ones none): Map atom id -> locant;
// null where it has no checked name, or is named in a way that numbers no one parent (an ester, a salt)
export async function nameLocants(doc, members) {
  const prepared = await prepare(doc, members);
  if (prepared.why || !(await prepared.answer).name) return null;
  try {
    const locants = await call({ op: 'locants', graph: prepared.graph });
    if (!locants) return null;
    return new Map(prepared.ids.map((id, k) => [id, locants[k]]).filter(([, locant]) => locant !== undefined && locant !== null));
  } catch {
    return null;
  }
}

// The IUPAC numbering of the molecules of `doc` that ask for it (atom.autoNumber) and have a parent, as their checked
// names number them (nameLocants), for buildScene's namedNumbers: Map atom id -> locant, or null where none asks
export async function namedNumbersOf(doc) {
  const byAtom = bondsByAtom(doc);
  const systems = fragments(doc, byAtom).filter((members) => members.some((id) => doc.atoms.get(id).autoNumber) && cachedNumbering(doc, members, byAtom).parent);
  if (!systems.length) return null;
  const numbers = new Map();
  for (const members of systems) for (const [id, locant] of (await nameLocants(doc, members)) ?? []) numbers.set(id, locant);
  return numbers;
}

async function checkedName(own, atomIds, graph) {
  try {
    const { name, why } = await call({ op: 'name', graph });
    if (!name) return { why: 'namer', detail: why ?? '' };
    const read = await call({ op: 'read', name });
    if (!read) return { why: 'unread', name };
    const RDKit = await getRDKit();
    const drawn = canonical(RDKit, writeMolfile(own, atomIds).molfile);
    return drawn && drawn === canonical(RDKit, read) ? { name } : { why: 'other', name, read };
  } catch (error) {
    return { why: 'failed', detail: String(error?.message ?? error) };
  }
}

// --- structures from names ---

// The structure OPSIN reads a name as (here in the browser): { smiles }, or { why: 'unread' } where OPSIN reads none,
// or { why: 'failed', detail } where it didn't load
export async function readName(name) {
  try {
    const smiles = await call({ op: 'read', name: name.trim() });
    return smiles ? { smiles } : { why: 'unread' };
  } catch (error) {
    return { why: 'failed', detail: String(error?.message ?? error) };
  }
}

// The structure OPSIN reads a name as (SMILES), or null: where it can't, or OPSIN won't load
export async function structureFromName(name) {
  return (await readName(name)).smiles ?? null;
}

// The namer and OPSIN loaded now, ahead of the first name (about 1.5 MB the first time): true once they are
export async function prepareNaming() {
  const { smiles } = await readName('methane');
  return Boolean(smiles);
}

// A name (or a PubChem number) as a structure: read by OPSIN here, else looked up on PubChem (names OPSIN doesn't
// know: aspirin, caffeine). { smiles, title, from: 'opsin' | 'pubchem' }; throws as lookUp does
export async function findByName(text) {
  const smiles = cidOf(text) ? null : await structureFromName(text);
  if (smiles) return { smiles, title: text.trim(), from: 'opsin' };
  const found = await lookUp(text);
  return { ...found, from: 'pubchem' };
}

// The molecules of `doc` with the atoms `atoms` (some of each: the selection's), each its atoms, as the panel has
// them (a salt made One compound: one)
export const moleculesWith = (doc, atoms) => {
  const wanted = new Set(atoms);
  return fragments(doc).filter((members) => members.some((id) => wanted.has(id)));
};
