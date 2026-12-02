// 3D models on the canvas (render/model3d.js): put there from Turn in 3D, built again by Update when their molecule
// has changed, turned from the panel. Each change one undo step.
import { handedLike, model3D, pointHydrogenBonds, prepare, towardAcceptors } from '../layout/relayout.js';
import { arrange, covalentPieces, hydrogenBondsBetween, inSceneUnits, relaxed, sceneSticks } from '../layout/scene3d.js';
import { bestRotation } from '../layout/threeD.js';
import { addModel, bondsByAtom } from '../model/doc.js';

const SCENE_UNIT = 1.54; // (scene3d.js's unit, a C–C bond, in Å)
import { fragments } from '../model/graph.js';
import { keptModel, modelBox, moleculeSignature, turnedPoints } from '../render/model3d.js';
import { t } from '../i18n/i18n.js';

const centred = (points) => {
  const middle = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
  return points.map((p) => p.map((v, k) => v - middle[k]));
};

// The model of a molecule (`sticks`: Turn in 3D's stick model, { elements, bonds, groups, drawn, base }), turned by
// `rotation`, put on the canvas to the right of its molecule (`atomIds`: the molecule's atoms, the model's first),
// as large as the drawing, selected. Returns its id.
export function putModel(editor, { sticks, rotation, atomIds, look = {} }) {
  let id = null;
  editor.change((doc) => {
    const model = keptModel(sticks);
    const atoms = atomIds.map((a) => doc.atoms.get(a)).filter(Boolean);
    const right = Math.max(...atoms.map((a) => a.x));
    const middle = (Math.min(...atoms.map((a) => a.y)) + Math.max(...atoms.map((a) => a.y))) / 2;
    const item = addModel(doc, 0, 0, { rotation, atoms: [...atomIds], model, signature: moleculeSignature(doc, atomIds), look: { ...look } });
    // (its left edge a bond and a half beyond the molecule's right end)
    const box = modelBox(item);
    Object.assign(item, { x: right + 1.5 - box.x1, y: middle - (box.y1 + box.y2) / 2 });
    id = item.id;
  });
  editor.select([id]);
  return id;
}

// The molecule a model shows now: all bonded to its atoms that are still there (links between molecules not
// followed), or null.
function moleculeNow(doc, item) {
  const left = new Set(item.atoms.filter((id) => doc.atoms.has(id)));
  if (!left.size) return null;
  // (a model of several molecules: all of them)
  const found = fragments(doc, bondsByAtom(doc, { links: false })).filter((members) => members.some((id) => left.has(id)));
  return found.length ? found.flat() : null;
}

// Builds a model's 3D model again from its molecule as it is now, seen as before (the new model turned so that the
// atoms both have lie where they did), its look kept. Says why if it can't. Resolves true when done.
export async function updateModel(editor, id) {
  const item = editor.doc.models.get(id);
  if (!item) return false;
  const members = moleculeNow(editor.doc, item);
  if (!members || members.length < 2) {
    editor.say(t('The molecule of this 3D model is no longer in the drawing.'), 'error', 5000);
    return false;
  }
  // (the molecule as the model is built from it: changed meanwhile, the model would be the old one's, marked as the new one's)
  const signature = moleculeSignature(editor.doc, members);
  const pieces = covalentPieces(editor.doc, members);
  if (pieces.length > 1) return updateScene(editor, id, pieces, members, signature);
  try {
    const ed = { doc: editor.doc, settings: editor.settings, selectedAtoms: () => members };
    const job = await prepare(ed, { molecules: [members], partial: false });
    const [molecule] = job.molecules;
    const built = await model3D(job, molecule);
    if (built.reason || !built.atoms) {
      editor.say(t('No 3D model of this molecule: {reason}.', { reason: built.reason ?? t('its atoms only') }), 'error', 6000);
      return false;
    }
    const current = editor.doc.models.get(id);
    if (!current) return false;
    if (!members.every((a) => editor.doc.atoms.has(a)) || moleculeSignature(editor.doc, members) !== signature) {
      editor.say(t('The molecule changed while its 3D model was being built: click Update again.'), 'error', 5000);
      return false;
    }
    // seen as before: the atoms it had and has, turned onto where they were (three at least, else as it was turned);
    // a helix the same way round as before (handedLike)
    const was = turnedPoints({ ...current, size: 1 });
    const before = new Map(current.atoms.map((a, k) => [a, was[k]]));
    const model = handedLike(job, molecule, built, molecule.atomIds.map((a, k) => [k, before.get(a)]).filter(([, p]) => p));
    const kept = keptModel({ ...model.atoms, drawn: molecule.atomIds.length, base: model.atoms.points, unit: model.angstrom });
    const common = molecule.atomIds.map((a, k) => [before.get(a), kept.points[k]]).filter(([p]) => p);
    const rotation = common.length >= 3 ? bestRotation(centred(common.map(([, q]) => q)), centred(common.map(([p]) => p))) : current.rotation;
    editor.change((doc) => {
      const target = doc.models.get(id);
      if (!target) return;
      Object.assign(target, { model: kept, rotation, atoms: [...molecule.atomIds], signature: moleculeSignature(doc, molecule.atomIds) });
    });
    return true;
  } catch (error) {
    console.error('[3D model]', error);
    editor.say(t('No 3D model of this molecule: {reason}.', { reason: error.message }), 'error', 6000);
    return false;
  }
}

// Update for a model of several molecules (scene3d.js): each built again, and each put where it was (its atoms that
// both models have turned onto their places before); one new or with too few of its atoms left: all put together
// anew (docked along their hydrogen bonds, the rest as drawn), seen from the front.
async function updateScene(editor, id, pieces, members, signature) {
  try {
    const ed = { doc: editor.doc, settings: editor.settings, selectedAtoms: () => members };
    const job = await prepare(ed, { molecules: pieces, partial: false });
    const current = editor.doc.models.get(id);
    if (!current) return false;
    const was = turnedPoints({ ...current, size: 1 });
    const before = new Map(current.atoms.map((a, k) => [a, was[k]]));
    const models = [];
    for (const molecule of job.molecules) {
      const built = await model3D(job, molecule);
      if (built.reason || !built.atoms) {
        editor.say(t('No 3D model of this molecule: {reason}.', { reason: built.reason ?? t('its atoms only') }), 'error', 6000);
        return false;
      }
      models.push(inSceneUnits(handedLike(job, molecule, built, molecule.atomIds.map((a, k) => [k, before.get(a)]).filter(([, p]) => p))));
    }
    if (!members.every((a) => editor.doc.atoms.has(a)) || moleculeSignature(editor.doc, members) !== signature) {
      editor.say(t('The molecule changed while its 3D model was being built: click Update again.'), 'error', 5000);
      return false;
    }
    const hbonds = hydrogenBondsBetween(editor.doc, job.molecules.map((m) => m.atomIds));
    // (the old model in its own unit, its median bond: in the new models' unit, theirs, so that they fit together again)
    const median = (list) => list.sort((p, q) => p - q)[Math.floor(list.length / 2)] ?? 1;
    const bondLengths = (elements, points, bonds) => bonds.filter(([a, b, , kind]) => !kind && elements[a] !== 'H' && elements[b] !== 'H').map(([a, b]) => Math.hypot(...points[a].map((v, q) => v - points[b][q])));
    const scale = median(models.flatMap((m) => bondLengths(m.atoms.elements, m.atoms.points, m.atoms.bonds))) / median(bondLengths(current.model.elements, was, current.model.bonds));
    for (const [a, p] of before) before.set(a, p.map((v) => v * scale));
    // each where it was: its new points turned and moved onto its atoms' places before
    let placed = job.molecules.map((molecule, p) => {
      const points = models[p].atoms.points;
      const common = molecule.atomIds.map((a, k) => [before.get(a), points[k]]).filter(([q]) => q);
      if (common.length < 3) return null;
      const middle = (list) => [0, 1, 2].map((q) => list.reduce((s, v) => s + v[q], 0) / list.length);
      const [from, to] = [middle(common.map(([, q]) => q)), middle(common.map(([q]) => q))];
      const r = bestRotation(centred(common.map(([, q]) => q)), centred(common.map(([q]) => q)));
      return points.map((v) => r.map((row) => row[0] * (v[0] - from[0]) + row[1] * (v[1] - from[1]) + row[2] * (v[2] - from[2])).map((w, q) => w + to[q]));
    });
    if (placed.some((points) => !points)) {
      placed = arrange(job.molecules.map((m, p) => ({ elements: models[p].atoms.elements, points: models[p].atoms.points, bonds: models[p].atoms.bonds, own: m.atomIds.length,
        page: m.atomIds.map((a) => [editor.doc.atoms.get(a).x, editor.doc.atoms.get(a).y]) })), hbonds);
    }
    const together = sceneSticks(job.molecules.map((m, p) => ({ elements: models[p].atoms.elements, bonds: models[p].atoms.bonds, groups: models[p].atoms.groups ?? [], drawn: m.atomIds.length, base: placed[p] })), hbonds);
    towardAcceptors({ points: together.base, bonds: together.bonds, elements: together.elements }, together.drawn, together.bonds.filter(([, , , kind]) => kind === 'hbond').map(([a, b]) => [a, b]));
    // (held by hydrogen bonds: minimised as one by the force field, from where they were)
    if (hbonds.length) {
      const charges = [...job.molecules.flatMap((m) => m.atomIds.map((a) => editor.doc.atoms.get(a).charge ?? 0)), ...new Array(together.elements.length - together.drawn).fill(0)];
      const points = await relaxed(together, charges);
      if (points) together.base = points;
    }
    pointHydrogenBonds({ points: together.base, bonds: together.bonds, elements: together.elements });
    const kept = keptModel({ ...together, unit: SCENE_UNIT });
    const atoms = job.molecules.flatMap((m) => m.atomIds);
    if (moleculeSignature(editor.doc, members) !== signature) return false;
    editor.change((doc) => {
      const target = doc.models.get(id);
      if (!target) return;
      // (its points already as it was seen: no turn of their own)
      Object.assign(target, { model: kept, rotation: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], atoms, signature: moleculeSignature(doc, atoms) });
    });
    return true;
  } catch (error) {
    console.error('[3D model]', error);
    editor.say(t('No 3D model of this molecule: {reason}.', { reason: error.message }), 'error', 6000);
    return false;
  }
}
