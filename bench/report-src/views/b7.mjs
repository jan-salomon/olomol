// B7 in the report: each path (a molecule through a chain of projections) with each step's outcome: the same molecule,
// refused (and why), or another molecule (a silent change); per step, how many of each.
import { esc, pctCi, table } from '../html.mjs';
import { tex } from './b2common.mjs';

export const meta = {
  id: 'b7',
  title: 'B7 · Projection round trips',
  short: 'B7 round trips',
  description: 'Molecules from ChEMBL sent through chains of the tools that draw them anew (Draw the H and back, Newman projections, the other side, the back turned, sawhorse; chair, ring flip, turned, turned over, Newman along a ring bond, Haworth, turned, turned over, flat again): after every step olomol\'s SMILES of the drawing against ChEMBL\'s. Each step keeps the molecule or refuses and says why; another molecule is a silent change.',
};
export const facets = [
  { key: 'path', label: 'Path' },
  { key: 'outcome', label: 'Outcome' },
];
const STEPS = {
  hDrawn: 'H drawn', hHidden: 'H hidden', newman: 'Newman projection', otherSide: 'from the other side', turned1: 'back turned (1)', turned2: 'back turned (2)', turned3: 'back turned (3)', sawhorse: 'sawhorse', newmanAgain: 'Newman again',
  chair: 'chair', ringFlip: 'ring flip', chairTurn: 'turned a third', turnOver: 'turned over', ringNewman: 'Newman along a ring bond', haworth: 'Haworth', haworthTurn: 'Haworth turned', haworthOver: 'Haworth turned over', flat: 'flat again',
};
export const headline = (r) => {
  const s = r.summary;
  return { big: `${s.changed.k}`, text: `silent changes in ${s.stepsDone.toLocaleString('en')} steps done (${s.paths.chain} chain and ${s.paths.ring} ring paths, ${s.molecules} molecules); ${s.stepsRefused} steps refused, each with its reason.` };
};
// (a path passes when no step changed the molecule; refusals are olomol saying no, not errors)
export const passFail = (r) => ({ pass: r.cases.filter((c) => !c.steps.some((s) => s.outcome === 'changed')).length, n: r.cases.length, excluded: 0 });

export function top(r) {
  const s = r.summary;
  const rows = Object.entries(s.steps).map(([key, x]) => {
    const [path, step] = key.split('.');
    const done = x.n - x.refused;
    return [esc(path), esc(STEPS[step] ?? step), x.n, `${x.same}`, `${x.refused}${x.refused ? ` <span class="small muted">(${esc(Object.entries(x.reasons).map(([k, v]) => `${k} ${v}`).join(', '))})</span>` : ''}`, x.changed ? `<b style="color:var(--fail)">${x.changed}</b>` : '0', done ? `${(100 * x.same / done).toFixed(1)} %` : '–'];
  });
  return `<div class="panel"><h2>${s.paths.chain + s.paths.ring} paths, ${s.molecules} molecules</h2>
  ${table(['', ''], [
    ['Steps done (not refused)', s.stepsDone.toLocaleString('en')],
    ['Silent changes (another molecule)', `${pctCi(s.changed)}`],
    ['Paths with a change', `${s.pathsWithAChange} of ${s.paths.chain + s.paths.ring}`],
    ['Steps refused', s.stepsRefused.toLocaleString('en')],
    ['Molecules looked at / left out because the paste wasn\'t the truth', `${s.looked} / ${s.pasteProblems}`],
  ])}
  <h3>Each step</h3>
  ${table(['Path', 'Step', 'Paths', 'Same', 'Refused (why)', 'Changed', 'Same of those done'], rows, { numeric: [2, 3, 5] })}
  <p class="small muted">Truth: ${esc(r.truth)}. Seed ${r.seed}. A refused step leaves the drawing as it was; the path goes on from the last step that kept the molecule. "Newman along a ring bond" is a branch: the ring's path goes on from the chair. Reasons: ring, ringEnd (a bond in a ring, or to a ring atom), fused, double, bonds, shape (not a chair to flip or turn), stereo (olomol's own check found the drawing would not be the same stereoisomer, and drew nothing), notNewman, noTurn, notHaworth (a step before was refused).</p></div>`;
}

export function caseView(c) {
  const changed = c.steps.some((s) => s.outcome === 'changed');
  return {
    id: `${c.chembl}-${c.path}`, status: changed ? 'fail' : 'pass', title: `${c.chembl}: ${c.path} path`, smiles: c.smiles,
    facets: { path: c.path, outcome: changed ? 'a change' : c.steps.some((s) => s.outcome === 'refused') ? 'kept, some refused' : 'kept throughout' },
    reason: changed ? `changed at ${c.steps.filter((s) => s.outcome === 'changed').map((s) => STEPS[s.key] ?? s.key).join(', ')}` : '',
    drawings: [],
    open: 0,
    tables: [{
      title: 'Steps',
      columns: ['step', 'outcome', 'why / note', 'ms'],
      rows: c.steps.map((s) => [STEPS[s.key] ?? s.key, s.outcome, s.reason ?? s.note ?? '', s.ms]),
      bad: c.steps.flatMap((s, i) => (s.outcome === 'changed' ? [i] : [])),
    }],
    compareHeads: ['ChEMBL', 'olomol'],
    compare: c.steps.filter((s) => s.outcome === 'changed').map((s) => ({ label: STEPS[s.key] ?? s.key, expected: c.smiles, got: s.got, differs: true })),
  };
}

export function tableRows(r) {
  const s = r.summary;
  return [
    `B7 projection round trips & ${s.paths.chain + s.paths.ring} paths (${s.paths.chain} chain, ${s.paths.ring} ring), ${s.molecules} molecules & ${s.stepsDone} steps & ${tex({ ...s.changed, p: s.changed.p === null ? null : 1 - s.changed.p, lo: 1 - s.changed.hi, hi: 1 - s.changed.lo })} the same molecule; ${s.stepsRefused} refused with a reason \\\\`,
  ];
}
