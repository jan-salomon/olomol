// An XYZ file of molecules: the 3D model olomol shows of them, its points in Å, nothing built another way. A 3D
// model in the drawing of just these molecules, up to date: its own points, turned as it is shown. Else the model
// Turn in 3D opens on (layout/viewModel.js, the one place it is built): one molecule as drawn from a 3D view or as
// built (a conformer; a complex as UFF built it, its metal's bonds their own length), several put together as
// Turn in 3D puts them. Every hydrogen of the stick model is written.
import { describeMolecule } from '../layout/relayout.js';
import { covalentPieces } from '../layout/scene3d.js';
import { hasMetal } from '../layout/threeD.js';
import { moleculeView, sceneView } from '../layout/viewModel.js';
import { bondsByAtom } from '../model/doc.js';
import { fragments } from '../model/graph.js';
import { moleculeSignature, turnedPoints } from '../render/model3d.js';
import { t } from '../i18n/i18n.js';

// (a model or stick model whose size in Å isn't known, a 3D model from before 0.7.0: its median bond as an organic
// molecule's mean, about 1.45 Å, as scene3d.js takes it)
const MEAN_BOND = 1.45;
const median = (list) => [...list].sort((p, q) => p - q)[Math.floor(list.length / 2)] ?? null;

// The atoms ([{ el, x, y, z }], Å) and how they were made (`how`, for the comment line) of the molecules of `atomIds`
// in `doc`, or throws why there are none. `watch`: { job (given a cancel), onProgress(k, n, tries, how) }.
export async function modelAtoms3D(doc, atomIds, settings, { job = {}, onProgress = () => {} } = {}) {
  let cancelled = false;
  job.cancel = () => {
    cancelled = true;
  };
  const keep = new Set(atomIds);
  const molecules = fragments(doc, bondsByAtom(doc, { links: false })).filter((members) => members.some((id) => keep.has(id)));
  const members = molecules.flat();
  if (!members.length) throw new Error(t('no 3D structure found for this molecule'));
  onProgress(0, 1, 0);
  // a 3D model in the drawing of just these molecules, its molecule as it was built: what is shown, as it is shown
  const wanted = new Set(members);
  for (const item of doc.models?.values() ?? []) {
    if (!item.model || !item.atoms.length || !item.atoms.every((id) => doc.atoms.has(id))) continue;
    const shows = fragments(doc, bondsByAtom(doc, { links: false })).filter((m) => m.some((id) => item.atoms.includes(id))).flat();
    if (shows.length !== wanted.size || !shows.every((id) => wanted.has(id))) continue;
    if (moleculeSignature(doc, item.atoms) !== item.signature) continue;
    const scale = item.model.angstrom ?? MEAN_BOND;
    const points = turnedPoints({ ...item, size: 1 });
    onProgress(1, 1, 0);
    return { atoms: item.model.elements.map((el, i) => ({ el, x: points[i][0] * scale, y: points[i][1] * scale, z: points[i][2] * scale })), how: 'canvas' };
  }
  // else as Turn in 3D opens on them (a metal complex said: UFF builds it, which takes a moment)
  if (molecules.some((m) => hasMetal(describeMolecule(doc, m)))) onProgress(0, 1, 0, 'uff');
  const ed = { doc, settings, selectedAtoms: () => members };
  const pieces = covalentPieces(doc, members);
  const isCancelled = () => cancelled;
  let sticks;
  let unit;
  let how;
  if (pieces.length > 1) {
    const built = await sceneView(ed, pieces, isCancelled, { inAngstrom: true });
    if (cancelled) throw new Error('cancelled');
    if (built.reason) throw Object.assign(new Error(t('No 3D model of this molecule: {reason}.', { reason: built.reason })), { refused: true });
    sticks = built.together;
    unit = built.unit;
    how = built.kept ? 'kept' : 'scene';
  } else {
    const view = await moleculeView(ed, { molecules: molecules, partial: false }, isCancelled, { wait: true });
    if (cancelled) throw new Error('cancelled');
    if (view.reason) throw Object.assign(new Error(t('No 3D model of this molecule: {reason}.', { reason: view.reason })), { refused: true });
    if (!view.sticks) throw Object.assign(new Error(t('no 3D structure found for this molecule')), { refused: true });
    sticks = view.sticks;
    unit = view.unit;
    const { complex } = view.model;
    // (a transition state on its bipyramid, a main-group centre on its VSEPR shape, a metal on its polyhedron; a
    // conformer, as generated where MMFF94 has no atom types)
    if (view.kept) how = 'kept';
    else if (!complex) how = view.model.unminimised ? 'generated' : 'conformer';
    else how = complex.axial?.length ? 'transition' : complex.polyhedron === 'vsepr' ? 'vsepr' : 'complex';
  }
  // (its size in Å: where nothing says it, its median heavy bond an organic molecule's mean)
  if (!(unit > 0)) {
    const lengths = sticks.bonds.filter(([a, b, , kind]) => !kind && sticks.elements[a] !== 'H' && sticks.elements[b] !== 'H').map(([a, b]) => Math.hypot(...sticks.base[a].map((v, k) => v - sticks.base[b][k])));
    unit = MEAN_BOND / (median(lengths) || 1);
  }
  onProgress(1, 1, 0);
  return { atoms: sticks.elements.map((el, i) => ({ el, x: sticks.base[i][0] * unit, y: sticks.base[i][1] * unit, z: sticks.base[i][2] * unit })), how };
}
