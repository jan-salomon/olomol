// The 3D model Turn in 3D shows, built in this one place: for Turn in 3D (and so the 3D models put on the canvas) and
// for an XYZ file, which is that very model, its points in Å (no difference between what is seen and what is
// written). One molecule: as drawn from a 3D view before, if it was (its kept shape), else its 3D model (relayout.js
// model3D: a conformer, or a complex as UFF built it) seen from its clearest side, the stick model laid onto it.
// Several: each built on its own and put together (scene3d.js), docked along their hydrogen bonds and minimised as
// one. `unit`: how many Å one of the stick model's units is (a conformer's, UFF's, the scene's own), so that a file
// gets it at its size.
import { drawing3D, handedLike, model3D, placed, pointHydrogenBonds, prepare, sameMolecule, towardAcceptors, withCandidate } from './relayout.js';
import { shapeOf, shapeSticks } from './shape3d.js';
import { arrange, hydrogenBondsBetween, inSceneUnits, relaxed, sceneSticks } from './scene3d.js';
import { bestRotation, builtRound, projected, views } from './threeD.js';

const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const SCENE_UNIT = 1.54; // (scene3d.js's unit, a C–C bond, in Å)
const sub = (a, b) => a.map((v, i) => v - b[i]);
const centroid = (points) => [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
const turn = (r, v) => r.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
const median = (list) => [...list].sort((p, q) => p - q)[Math.floor(list.length / 2)] ?? null;
// (the median of the bonds between heavy atoms of these points)
const medianBond = (points, links) => median(links.map(([a, b]) => Math.hypot(...sub(points[a], points[b]))).filter((d) => d > 1e-6));

// The turn from a view (`points`) to its clearest (views()), round its middle: Turn in 3D's Clearest view for a
// drawing it opens as drawn (a view used before), whose clearest is another; null if none is found
function turnToClearest(points, pairs, labelled) {
  const [best] = views(points, pairs, { count: 1, labelled });
  if (!best) return null;
  const [a, b] = [centroid(points), centroid(best.points3)];
  return bestRotation(points.map((p) => sub(p, a)), best.points3.map((p) => sub(p, b)));
}

// The model's every atom (model.atoms) placed as the view starts (`start`: the molecule's own atoms as the
// view has them), so that the stick model turns with the drawing: the same rigid move as from the model's points.
// With the drawing's colours and highlights of the molecule's atoms and bonds (`doc`: the drawing).
export function sticksAt(model, start, molecule, doc) {
  if (!model.atoms) return null;
  const [cf, ct] = [centroid(model.points), centroid(start)];
  const r = bestRotation(model.points.map((p) => sub(p, cf)), start.map((p) => sub(p, ct)));
  return { elements: model.atoms.elements, bonds: model.atoms.bonds, groups: model.atoms.groups, marks: marksOf(molecule, doc), drawn: molecule.atomIds.length, base: model.atoms.points.map((p) => turn(r, sub(p, cf)).map((v, k) => v + ct[k])) };
}

// The drawing's colours and highlights of a molecule's atoms and bonds, as a stick model takes them
export function marksOf(molecule, doc) {
  const marks = { atomColour: new Map(), atomHighlight: new Map(), bondColour: new Map(), bondHighlight: new Map(), bondDelocalized: new Map(), ringFills: [] };
  molecule.atomIds.forEach((id, k) => {
    const atom = doc.atoms.get(id);
    if (atom?.color) marks.atomColour.set(k, atom.color);
    if (atom?.highlight) marks.atomHighlight.set(k, atom.highlight);
  });
  molecule.bondIds.forEach((id, k) => {
    const bond = doc.bonds.get(id);
    const { a, b } = molecule.links[k];
    const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
    if (bond?.color) marks.bondColour.set(key, bond.color);
    if (bond?.highlight) marks.bondHighlight.set(key, bond.highlight);
    if (bond?.delocalized) marks.bondDelocalized.set(key, true); // (aromatic, COO⁻: drawn so, Rings → aromatic)
  });
  // (its rings' fills: by its atoms' places)
  for (const fill of doc.fills?.values() ?? []) {
    const atoms = fill.atoms.map((id) => molecule.atomIds.indexOf(id));
    if (atoms.every((k) => k >= 0)) marks.ringFills.push({ atoms, color: fill.color });
  }
  return marks;
}

// The shape a drawing from a 3D view kept (shape3d.js), as a model to turn (Turn in 3D's model: points, pairs), or
// null: none, its drawing moved away from it, or neither it nor its mirror image this molecule (a drawing flipped
// as its enantiomer: the mirror image). `round`: what a complex or a transition state is built round (builtRound),
// drawn round it again; its stick model not the shape's (the drawing's metal bonds made longer) but its 3D model's,
// as UFF built it, laid onto the shape (sticksAt), so none here.
export async function keptShape(job, molecule, doc, round = null) {
  const fitted = shapeOf(doc, molecule.atomIds);
  if (!fitted) return null;
  const model = { pairs: molecule.links.map((l) => [l.a, l.b]), complex: null, metal: round?.metal ?? null, axial: round?.axial ?? null, atoms: null };
  for (const points of [fitted.points3, fitted.points3.map(([x, y, z]) => [x, y, -z])]) {
    const drawing = placed(molecule, drawing3D(job, molecule, { ...model, points }, projected(points, IDENTITY), { seen: true }));
    if (await sameMolecule(job, molecule, withCandidate(doc, job, { drawings: [drawing] }))) return { ...model, points, sticks: round ? null : shapeSticks(job.RDKit, molecule, points) };
  }
  return null;
}

// A 3D model's stick model laid onto a kept shape (`start`: its molecule's own atoms there), made the shape's size
// first (its bonds as long as the shape's), so that a stick model of a kept shape is in the shape's units whichever
// way it comes (the shape's own, its hydrogens placed on it; or its 3D model's, a molecule with labels or a complex)
export function sticksOnShape(built, start, molecule, doc) {
  const links = molecule.links.filter((l) => !l.kind).map((l) => [l.a, l.b]);
  const [ours, theirs] = [medianBond(start, links), medianBond(built.points, links)];
  const k = ours && theirs ? ours / theirs : 1;
  const scaled = (points) => points?.map((p) => p.map((v) => v * k));
  return sticksAt({ ...built, points: scaled(built.points), atoms: built.atoms && { ...built.atoms, points: scaled(built.atoms.points) } }, start, molecule, doc);
}

// How many Å a kept shape's unit is: the 3D model of its molecule, built, its bonds in Å laid on the shape's (a
// shape is a drawing's, its bonds about one long)
export function keptUnit(built, points, molecule) {
  const links = molecule.links.filter((l) => !l.kind).map((l) => [l.a, l.b]);
  const [ours, theirs] = [medianBond(points, links), medianBond(built.points, links)];
  return built.angstrom && ours && theirs ? (built.angstrom * theirs) / ours : null;
}

// One molecule (`targets`: prepare's), as Turn in 3D opens on it: { job, molecule, model, kept, clearest (its view to
// start from: points3), sticks, unit } or { reason }. A kept shape with labels has its stick model (the groups drawn
// out are the 3D model's) once the 3D model is built: `wait` waits for it (a file), else sticks is null till then
// (Turn in 3D lays it on when it comes, sticksAt).
export async function moleculeView(ed, targets, cancelled = () => false, { wait = false } = {}) {
  const job = await prepare(ed, targets);
  job.cancelled = cancelled; // (closed: its 3D tries stop)
  const [molecule] = job.molecules;
  // a drawing from a 3D view whose shape it kept (shape3d.js): opened on it as drawn, the 3D model (for the stick
  // model) built meanwhile and laid onto it; else a 3D model built and its clearest view
  // (a coordination or partial bond: kept too where the molecule is a complex or a transition state, drawn round its
  // metal or centre; a dative bond elsewhere, N→B, or a hydrogen bond in it: built anew)
  // (a metal bonded by plain bonds, cisplatin drawn so, as much as by coordination bonds)
  const kinds = molecule.links.filter((l) => l.kind);
  const round = builtRound(molecule);
  const keeps = !kinds.length || (round && kinds.every((l) => l.kind === 'dative' || l.kind === 'partial'));
  const kept = keeps ? await keptShape(job, molecule, ed.doc, round) : null;
  if (cancelled()) return { reason: 'cancelled' };
  // (built anew for a drawing with depth, an atom added since, say: a helix the way round it is drawn)
  const depth = molecule.atomIds.map((id, k) => [k, ed.doc.atoms.get(id)]).filter(([, a]) => typeof a?.z === 'number').map(([k, a]) => [k, [a.x, -a.y, a.z]]);
  const model = kept ?? handedLike(job, molecule, await model3D(job, molecule), depth);
  if (cancelled()) return { reason: 'cancelled' };
  if (model.reason) return { reason: model.reason };
  // starting from the clearest view
  const { complex } = model;
  const [clearest] = kept ? [{ points3: kept.points }] : views(model.points, model.pairs, { axes: !complex, flat: complex?.flat, prefer: complex?.prefer, complex, count: 1, labelled: molecule.elements.map((el) => el !== 'C') });
  // (a kept shape's stick model: the shape with its hydrogens placed on it, at once)
  let sticks = kept?.sticks ? { ...kept.sticks, marks: marksOf(molecule, ed.doc) } : sticksAt(model, clearest.points3, molecule, ed.doc);
  let unit = kept ? null : model.angstrom ?? null;
  if (kept && wait) {
    const built = await model3D(job, molecule);
    if (cancelled()) return { reason: 'cancelled' };
    if (!built.reason) {
      sticks ??= sticksOnShape(built, clearest.points3, molecule, ed.doc);
      unit = keptUnit(built, kept.points, molecule);
    }
  }
  // (opened as drawn: its clearest view another, Clearest view turns to it)
  const clearestTurn = kept ? turnToClearest(kept.points, model.pairs, molecule.elements.map((el) => el !== 'C')) : null;
  return { job, molecule, model, kept, clearest, clearestTurn, sticks, unit };
}

// Several molecules turned together (scene3d.js): each built in 3D on its own (or, all drawn from a 3D view before,
// as drawn), put together (docked along their hydrogen bonds, the rest where they are drawn), one stick model of
// them all: { job, hbonds, all (the atoms, the molecules' in turn), kept, bases (each molecule's own points),
// together (sceneSticks'), unit } or { reason }. `inAngstrom`: a file's, the unit worked out where the scene is kept
// as drawn (its molecules' 3D models built for their size); for Turn in 3D, not needed, null there.
export async function sceneView(ed, pieces, cancelled = () => false, { inAngstrom = false } = {}) {
  const job = await prepare(ed, { molecules: pieces, partial: false });
  job.cancelled = cancelled;
  const hbonds = hydrogenBondsBetween(ed.doc, job.molecules.map((m) => m.atomIds));
  const all = job.molecules.flatMap((m) => m.atomIds);
  const kept = shapeOf(ed.doc, all);
  let bases;
  let sticks;
  let unit = SCENE_UNIT;
  let clearestTurn = null;
  if (kept) {
    // as drawn: each molecule's part of the shape kept (and its stick model: the shape, its hydrogens placed on it)
    let start = 0;
    bases = job.molecules.map((m) => kept.points3.slice(start, (start += m.atomIds.length)));
    sticks = job.molecules.map((m, p) => shapeSticks(job.RDKit, m, bases[p]));
    unit = null;
    // (its clearest view, for Clearest view: it opens as drawn)
    const offsets = job.molecules.map((m, p) => job.molecules.slice(0, p).reduce((sum, x) => sum + x.atomIds.length, 0));
    const pairs = [...job.molecules.flatMap((m, p) => m.links.map((l) => [l.a + offsets[p], l.b + offsets[p]])), ...hbonds.map(({ p, i, q, j }) => [i + offsets[p], j + offsets[q]])];
    clearestTurn = turnToClearest(kept.points3, pairs, job.molecules.flatMap((m) => m.elements.map((el) => el !== 'C')));
    for (const [p, m] of job.molecules.entries()) {
      if (sticks[p]) continue;
      const built = await model3D(job, m);
      if (built.reason) return built;
      sticks[p] = sticksOnShape(built, bases[p], m, ed.doc);
    }
    // (a file: the scene's size in Å from its first molecule's 3D model)
    if (inAngstrom) {
      const built = await model3D(job, job.molecules[0]);
      if (!built.reason) unit = keptUnit(built, bases[0], job.molecules[0]);
    }
  } else {
    const models = [];
    for (const m of job.molecules) {
      const built = await model3D(job, m);
      if (cancelled()) return { reason: 'cancelled' };
      if (built.reason) return built;
      models.push(inSceneUnits(built));
    }
    const placedPoints = arrange(job.molecules.map((m, p) => ({
      elements: models[p].atoms?.elements ?? m.elements, points: models[p].atoms?.points ?? models[p].points,
      bonds: models[p].atoms?.bonds ?? m.links.map((l) => [l.a, l.b, l.order ?? 1, l.kind ?? null]), own: m.atomIds.length,
      page: m.atomIds.map((id) => [ed.doc.atoms.get(id).x, ed.doc.atoms.get(id).y]),
    })), hbonds);
    // (seen from its clearest side, as one molecule is: the scene turned as views() would see it)
    const own = placedPoints.flatMap((points, p) => points.slice(0, job.molecules[p].atomIds.length));
    const offsets = job.molecules.map((m, p) => job.molecules.slice(0, p).reduce((sum, x) => sum + x.atomIds.length, 0));
    const pairs = [...job.molecules.flatMap((m, p) => m.links.map((l) => [l.a + offsets[p], l.b + offsets[p]])), ...hbonds.map(({ p, i, q, j }) => [i + offsets[p], j + offsets[q]])];
    const [clearest] = views(own, pairs, { count: 1, labelled: job.molecules.flatMap((m) => m.elements.map((el) => el !== 'C')) });
    const from = centroid(own);
    const turned = bestRotation(own.map((q) => sub(q, from)), clearest.points3);
    const seen = placedPoints.map((points) => points.map((q) => turn(turned, sub(q, from))));
    bases = seen.map((points, p) => points.slice(0, job.molecules[p].atomIds.length));
    sticks = job.molecules.map((m, p) => ({ elements: models[p].atoms?.elements ?? m.elements, bonds: models[p].atoms?.bonds ?? [], groups: models[p].atoms?.groups ?? [], drawn: m.atomIds.length, base: seen[p] }));
  }
  const together = sceneSticks(sticks, hbonds);
  // (a hydrogen bond's hydrogen the models added, turned to its acceptor in the other molecule)
  towardAcceptors({ points: together.base, bonds: together.bonds, elements: together.elements }, together.drawn, together.bonds.filter(([, , , kind]) => kind === 'hbond').map(([a, b]) => [a, b]));
  // built anew (not as drawn): the docked scene minimised as one by the force field, its hydrogen bonds its own
  if (!kept && hbonds.length) {
    const charges = [...job.molecules.flatMap((m) => m.atomIds.map((id) => ed.doc.atoms.get(id).charge ?? 0)), ...new Array(together.elements.length - together.drawn).fill(0)];
    const points = await relaxed(together, charges);
    if (cancelled()) return { reason: 'cancelled' };
    if (points) {
      together.base = points;
      let from = 0;
      bases = job.molecules.map((m) => points.slice(from, (from += m.atomIds.length)));
    }
  }
  // (the hydrogen bonds' sticks from the hydrogens the force field gave them)
  pointHydrogenBonds({ points: together.base, bonds: together.bonds, elements: together.elements });
  return { job, hbonds, all, kept, bases, together, unit, clearestTurn };
}
