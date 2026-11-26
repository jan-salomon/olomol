// B7: projection round trips. Each molecule is sent through a chain of the tools that draw it anew (projections,
// conformations, hydrogens drawn and hidden), each step from the one before, and after every step olomol's own SMILES
// of the drawing is compared with the truth: the same molecule, a refusal (olomol says why and draws nothing: the
// chain goes on from the step before), or another molecule (a silent change: what must not happen). The same molecule
// drawn with bonds crossing or atoms on each other that the step wasn't given is unclear (chem/clean.js: clean or
// refuse); not asked of the Newman projections, whose two carbons are on each other by design.
//   a chain bond (a single C–C bond outside rings of any size, both ends with three groups, one end a stereocentre):
//     H drawn (the panel's Draw the H) → H hidden → Newman projection along the bond → seen from the other side →
//     the back turned to three angles (the panel's slider) → sawhorse projection → Newman projection again
//   a six-membered ring (single bonds, not fused nor bridged nor in a larger ring; spiro kept; a stereocentre in it):
//     H drawn → H hidden → chair → ring flip → turned a third → turned over (Flip top–bottom) → the chair seen along
//     a ring bond (Newman) | from the chair: Haworth projection → turned one place → turned over → flat again
// The molecules: drawn from the B1 sample of ChEMBL in a seeded order, those with every stereocentre given, at most
// 60 heavy atoms, and a chain bond or a ring as above; pasted as olomol pastes a SMILES (its own drawing with
// wedges: the input, not the truth). The steps call the functions the tools and panel buttons call.
// Truth: ChEMBL's SMILES, canonicalised by RDKit. A molecule whose pasted drawing already isn't the truth is left out
// (counted: a paste problem, not a projection's).
// Usage: npm run bench:b7 [-- --n=500]
import { writeFileSync } from 'node:fs';
import { docToJSON } from './lib/docjson.mjs';
import { environment } from './lib/env.mjs';
import { identity, rdkit, src } from './lib/olomol.mjs';
import { readDataFile, saveResults } from './lib/results.mjs';
import { rng } from './lib/rng.mjs';
import { wilson } from './lib/stats.mjs';

const started = performance.now();
const SEED = 20261124;
const N = Number(process.argv.find((a) => a.startsWith('--n='))?.slice(4) ?? 500);
const RDKit = await rdkit();
const env = await environment(RDKit);
const { readAny, writeAs } = await src('io/files.js');
const { getRDKit } = await src('io/rdkit.js');
const olomolRDKit = await getRDKit();
const { bondsByAtom, otherEnd } = await src('model/doc.js');
const { smallestRings, fragments } = await src('model/graph.js');
const { drawHydrogensIn, hideHydrogens } = await src('editor/hydrogens.js');
const { toNewman } = await src('chem/toNewman.js');
const { toSawhorse } = await src('chem/toSawhorse.js');
const { toHaworth } = await src('chem/toHaworth.js');
const { ringToChair } = await src('chem/toChair.js');
const { ringFlip, chairTurn } = await src('chem/ringFlip.js');
const { otherSide, setBackAngle } = await src('chem/newman.js');
const { turnHalf } = await src('arrange/align.js');
const { cipOf, chemistry } = await src('chem/chains.js');
const { addsProblems } = await src('chem/clean.js');

// --- what olomol says a drawing is, against the truth ---
async function says(doc) {
  try {
    const smiles = await writeAs(doc, 'smiles');
    return identity(RDKit, smiles).smiles ?? smiles;
  } catch (error) {
    return null;
  }
}

// --- picking: a chain bond, a ring ---
// The bonds in a ring of any size (smallestRings stops at 12 atoms, and a bond in a macrocycle is in a ring too): a
// bond whose two atoms are still joined without it
function ringBondsOf(doc, byAtom) {
  const out = new Set();
  for (const bond of doc.bonds.values()) {
    if (bond.kind) continue;
    const seen = new Set([bond.a]);
    for (const stack = [bond.a]; stack.length && !seen.has(bond.b);) {
      const id = stack.pop();
      for (const b of byAtom.get(id) ?? []) {
        if (b === bond || b.kind) continue;
        const to = otherEnd(b, id);
        if (!seen.has(to)) { seen.add(to); stack.push(to); }
      }
    }
    if (seen.has(bond.b)) out.add(bond.id);
  }
  return out;
}

function chainBond(doc, centres) {
  const byAtom = bondsByAtom(doc);
  const ringBonds = ringBondsOf(doc, byAtom);
  const inRing = new Set([...doc.bonds.values()].filter((b) => ringBonds.has(b.id)).flatMap((b) => [b.a, b.b]));
  const sp3 = (id) => {
    const bonds = (byAtom.get(id) ?? []).filter((b) => !b.kind);
    return doc.atoms.get(id).el === 'C' && !inRing.has(id) && bonds.every((b) => b.order === 1);
  };
  for (const bond of [...doc.bonds.values()].sort((p, q) => p.id - q.id)) {
    if (bond.order !== 1 || bond.kind || !sp3(bond.a) || !sp3(bond.b)) continue;
    if (!centres.has(bond.a) && !centres.has(bond.b)) continue;
    return { bond: bond.id, front: centres.has(bond.a) ? bond.a : bond.b };
  }
  return null;
}
function sixRing(doc, centres) {
  const byAtom = bondsByAtom(doc);
  const unique = new Map();
  for (const r of smallestRings(doc, byAtom).values()) unique.set([...r].sort((p, q) => p - q).join(), r);
  const rings = [...unique.values()];
  for (const ring of rings) {
    if (ring.length !== 6 || !ring.some((id) => centres.has(id))) continue;
    const inRing = new Set(ring);
    if (rings.some((r) => r !== ring && r.filter((id) => inRing.has(id)).length >= 2)) continue;
    // (nor in a larger ring: from no ring atom does a path outside the ring lead to another of its atoms; back to the
    // same atom is a spiro ring, which is kept)
    const isolated = ring.every((c) => (byAtom.get(c) ?? []).filter((b) => !b.kind && !inRing.has(otherEnd(b, c))).every((bond) => {
      const seen = new Set([otherEnd(bond, c)]);
      for (const stack = [...seen]; stack.length;) {
        const id = stack.pop();
        for (const b of byAtom.get(id) ?? []) {
          if (b.kind) continue;
          const to = otherEnd(b, id);
          if (to === c) continue;
          if (inRing.has(to)) return false;
          if (!seen.has(to)) { seen.add(to); stack.push(to); }
        }
      }
      return true;
    }));
    if (!isolated) continue;
    if (ring.some((id) => (byAtom.get(id) ?? []).some((b) => !b.kind && b.order !== 1))) continue;
    return ring;
  }
  return null;
}

// --- the steps: (doc) -> { doc } or { error } ---
const clone = (doc) => structuredClone(doc);
const moved = (doc, at) => {
  const out = clone(doc);
  for (const [id, [x, y]] of at(1)) Object.assign(out.atoms.get(id), { x, y });
  return out;
};
const middleOf = (doc, ids) => {
  const xs = ids.map((id) => doc.atoms.get(id).x);
  const ys = ids.map((id) => doc.atoms.get(id).y);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
const hStep = {
  drawn: async (doc) => {
    const out = clone(doc);
    const skipped = drawHydrogensIn(out, [...out.atoms.keys()], olomolRDKit);
    return skipped.length ? { doc: out, note: `${skipped.length} left implicit` } : { doc: out };
  },
  hidden: async (doc) => {
    const out = clone(doc);
    hideHydrogens({ doc: out, change(fn) { fn(this.doc); } }, [...out.atoms.keys()].filter((id) => out.atoms.get(id).el !== 'H'));
    return { doc: out };
  },
};
function chainSteps({ bond, front }, random) {
  const angles = [random.int(360), random.int(360), random.int(360)];
  return [
    ['hDrawn', hStep.drawn],
    ['hHidden', hStep.hidden],
    ['newman', (doc) => toNewman(olomolRDKit, doc, bond, front)],
    ['otherSide', async (doc) => {
      const turn = otherSide(doc, doc.bonds.get(bond));
      if (!turn) return { error: 'notNewman' };
      const out = clone(doc);
      turnHalf(out, turn.atoms, true, turn.centre);
      return { doc: out };
    }],
    ...angles.map((angle, k) => [`turned${k + 1}`, async (doc) => {
      const out = clone(doc);
      const axle = [...out.bonds.values()].find((b) => b.id === bond);
      return setBackAngle(out, axle, angle) ? { doc: out, note: `${angle}°` } : { error: 'noTurn' };
    }]),
    ['sawhorse', (doc) => toSawhorse(olomolRDKit, doc, bond, doc.bonds.get(bond).a)],
    ['newmanAgain', (doc) => toNewman(olomolRDKit, doc, bond, doc.bonds.get(bond).a)],
  ];
}
function ringSteps(ring) {
  const ringBond = (doc) => [...doc.bonds.values()].find((b) => ring.includes(b.a) && ring.includes(b.b) && doc.atoms.get(b.a).el === 'C' && doc.atoms.get(b.b).el === 'C');
  return [
    ['hDrawn', hStep.drawn],
    ['hHidden', hStep.hidden],
    ['chair', (doc) => ringToChair(olomolRDKit, doc, ring)],
    ['ringFlip', async (doc) => { const f = ringFlip(doc, ring); return f.error ? f : { doc: moved(doc, f.at) }; }],
    ['chairTurn', async (doc) => { const f = chairTurn(doc, ring, 1); return f.error ? f : { doc: moved(doc, f.at) }; }],
    ['turnOver', async (doc) => {
      const atoms = fragments(doc).find((f) => f.includes(ring[0]));
      const out = clone(doc);
      turnHalf(out, atoms, false, middleOf(doc, atoms));
      return { doc: out };
    }],
    // (a branch: the chair seen along a ring bond; the chain goes on from the chair)
    ['ringNewman', async (doc) => {
      const b = ringBond(doc);
      return b ? { ...(await toNewman(olomolRDKit, doc, b.id, b.a)), branch: true } : { error: 'noBond' };
    }],
    ['haworth', (doc) => toHaworth(olomolRDKit, doc, ring[0])],
    ['haworthTurn', (doc) => toHaworth(olomolRDKit, doc, ring[0], { turn: 'left' })],
    ['haworthOver', (doc) => toHaworth(olomolRDKit, doc, ring[0], { turn: 'over' })],
    ['flat', (doc) => toHaworth(olomolRDKit, doc, ring[0])],
  ];
}

// --- the molecules ---
const { header, lines } = readDataFile(new URL('./data/b1-chembl.smi', import.meta.url));
const random = rng(SEED);
const order = random.shuffle(lines.map((line) => line.split('\t')));
const cases = [];
// drawings for the report (out/b7-drawings.json): each path's start, its main projections, and what a refused step
// was given, with the bond or ring the path works on
const drawings = {};
const SHOWN = new Set(['newman', 'sawhorse', 'chair', 'haworth']);
const NEWMAN_STEPS = new Set(['newman', 'otherSide', 'turned1', 'turned2', 'turned3', 'newmanAgain', 'ringNewman']);
let pasteProblems = 0;
let looked = 0;
for (const [chembl, smiles] of order) {
  if (cases.length >= N) break;
  looked += 1;
  const mol = RDKit.get_mol(smiles);
  if (!mol) continue;
  let truth;
  let ok;
  try {
    const descriptors = JSON.parse(mol.get_descriptors());
    const tags = JSON.parse(mol.get_stereo_tags());
    ok = descriptors.NumHeavyAtoms <= 60 && (tags.CIP_atoms ?? []).length > 0 && !descriptors.NumUnspecifiedAtomStereoCenters && !smiles.includes('.');
    truth = mol.get_smiles();
  } finally {
    mol.delete();
  }
  if (!ok) continue;
  const { doc } = await readAny(smiles);
  if ((await says(doc)) !== truth) {
    pasteProblems += 1;
    continue;
  }
  const ids = [...doc.atoms.keys()];
  const centres = new Set(cipOf(olomolRDKit, chemistry(olomolRDKit, doc, ids).drawn, ids).keys());
  const paths = [];
  const chain = chainBond(doc, centres);
  if (chain) paths.push(['chain', chainSteps(chain, random)]);
  const ring = sixRing(doc, centres);
  if (ring) paths.push(['ring', ringSteps(ring)]);
  if (!paths.length) continue;
  for (const [path, steps] of paths) {
    let now = doc;
    const tag = `${chembl}-${path}`;
    const bond = chain && doc.bonds.get(chain.bond);
    const focus = path === 'chain' ? [bond.a, bond.b] : [...ring];
    const record = { chembl, smiles: truth, path, focus, steps: [] };
    drawings[`${tag}:start`] = docToJSON(doc);
    for (const [key, step] of steps) {
      const t0 = performance.now();
      let made;
      try {
        made = await step(now);
      } catch (error) {
        made = { error: `threw: ${error.message}` };
      }
      const ms = Math.round(performance.now() - t0);
      if (made.error) {
        if (!record.steps.some((s) => s.outcome === 'refused')) drawings[`${tag}:refused`] = docToJSON(now);
        record.steps.push({ key, outcome: 'refused', reason: made.error, ms });
        continue;
      }
      const got = await says(made.doc);
      // (the same molecule, but drawn with bonds crossing or atoms on each other that it wasn't given: unclear. Not
      // asked of the Newman projections, whose front and back carbons are on each other by design)
      const unclear = got === truth && !NEWMAN_STEPS.has(key) && addsProblems(now, made.doc, [...made.doc.atoms.keys()]);
      const outcome = got !== truth ? 'changed' : unclear ? 'unclear' : 'same';
      record.steps.push({ key, outcome, ms, ...(made.note && { note: made.note }), ...(outcome === 'changed' && { got }) });
      if (SHOWN.has(key) || outcome !== 'same') drawings[`${tag}:${key}`] = docToJSON(made.doc);
      if (!made.branch && outcome !== 'changed') now = made.doc;
    }
    cases.push(record);
  }
  if (cases.length % 50 === 0) console.log(`B7: ${cases.length} paths…`);
}

// --- the summary: each step's outcomes ---
const steps = {};
for (const c of cases) {
  for (const s of c.steps) {
    const key = `${c.path}.${s.key}`;
    steps[key] ??= { n: 0, same: 0, unclear: 0, refused: 0, changed: 0, reasons: {} };
    steps[key].n += 1;
    steps[key][s.outcome] += 1;
    if (s.outcome === 'refused') steps[key].reasons[s.reason] = (steps[key].reasons[s.reason] ?? 0) + 1;
  }
}
const allSteps = cases.flatMap((c) => c.steps);
const done = allSteps.filter((s) => s.outcome !== 'refused');
const changed = allSteps.filter((s) => s.outcome === 'changed');
const summary = {
  paths: { chain: cases.filter((c) => c.path === 'chain').length, ring: cases.filter((c) => c.path === 'ring').length },
  molecules: new Set(cases.map((c) => c.chembl)).size,
  looked, pasteProblems,
  stepsDone: done.length, stepsRefused: allSteps.length - done.length,
  changed: { ...wilson(changed.length, done.length), k: changed.length, n: done.length },
  pathsWithAChange: cases.filter((c) => c.steps.some((s) => s.outcome === 'changed')).length,
  unclear: allSteps.filter((s) => s.outcome === 'unclear').length,
  pathsUnclear: cases.filter((c) => c.steps.some((s) => s.outcome === 'unclear')).length,
  steps,
};
writeFileSync(new URL('out/b7-drawings.json', import.meta.url), JSON.stringify(drawings));
saveResults({
  id: 'b7', title: 'B7: projection round trips', environment: env, seconds: Math.round((performance.now() - started) / 100) / 10, seed: SEED,
  data: header,
  truth: "ChEMBL's SMILES (B1's sample), canonicalised by RDKit; each step's drawing read by olomol's own SMILES writer",
  summary, cases,
  csvColumns: ['chembl', 'path', 'step', 'outcome', 'reason', 'note', 'ms', 'smiles', 'got'],
  csvRows: cases.flatMap((c) => c.steps.map((s) => ({ chembl: c.chembl, path: c.path, step: s.key, outcome: s.outcome, reason: s.reason ?? '', note: s.note ?? '', ms: s.ms, smiles: c.smiles, got: s.got ?? '' }))),
});
console.log('B7', JSON.stringify({ paths: summary.paths, molecules: summary.molecules, stepsDone: summary.stepsDone, refused: summary.stepsRefused, changed: summary.changed.k, unclear: summary.unclear }));
for (const [key, s] of Object.entries(steps)) console.log(`  ${key.padEnd(20)} n ${String(s.n).padStart(4)}  same ${String(s.same).padStart(4)}  refused ${String(s.refused).padStart(4)}  changed ${String(s.changed).padStart(3)}  unclear ${String(s.unclear).padStart(3)}  ${JSON.stringify(s.reasons)}`);
process.exit(0);
