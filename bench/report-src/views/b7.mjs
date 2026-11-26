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
  { key: 'first', label: 'First refusal' },
];
const STEPS = {
  hDrawn: 'H drawn', hHidden: 'H hidden', newman: 'Newman projection', otherSide: 'from the other side', turned1: 'back turned (1)', turned2: 'back turned (2)', turned3: 'back turned (3)', sawhorse: 'sawhorse', newmanAgain: 'Newman again',
  chair: 'chair', ringFlip: 'ring flip', chairTurn: 'turned a third', turnOver: 'turned over', ringNewman: 'Newman along a ring bond', haworth: 'Haworth', haworthTurn: 'Haworth turned', haworthOver: 'Haworth turned over', flat: 'flat again',
};
// what each refusal says, short (the tools' own messages: src/editor/tools/fischer.js)
const REASONS = {
  ring: 'the bond is in a ring', ringEnd: 'one end of the bond is in a ring', fused: 'the ring is fused to another', double: 'a double bond in the way',
  bonds: 'bonds the tool can\'t take', shape: 'not a chair to flip or turn', stereo: 'olomol\'s own check: it would be another stereoisomer',
  notNewman: 'not a Newman projection (a step before was refused)', noTurn: 'nothing to turn (a step before was refused)', notHaworth: 'not a Haworth projection (a step before was refused)', noBond: 'no ring bond to look along',
};
const reasonText = (r) => REASONS[r] ?? r;
const SELF_CHECK = new Set(['stereo']);
const firstRefusal = (c) => c.steps.find((s) => s.outcome === 'refused');
const causeOf = (c) => { const f = firstRefusal(c); return f ? `${STEPS[f.key] ?? f.key}: ${f.reason}` : ''; };

export const headline = (r) => {
  const s = r.summary;
  const stopped = r.cases.filter(firstRefusal).length;
  return { big: `${s.changed.k}`, text: `silent changes in ${s.stepsDone.toLocaleString('en')} steps done (${s.paths.chain} chain and ${s.paths.ring} ring paths, ${s.molecules} molecules); ${stopped} of ${r.cases.length} paths stopped at a refusal, each with its reason (${s.stepsRefused} refused steps in all, most of them after the first).` };
};
// (a path passes when no step changed the molecule; refusals are olomol saying no, not errors)
export const passFail = (r) => ({ pass: r.cases.filter((c) => !c.steps.some((s) => s.outcome === 'changed')).length, n: r.cases.length, excluded: 0 });
// the paths with a refusal first, then the rest
const unclearIn = (c) => c.steps.some((s) => s.outcome === 'unclear');
export const select = (cases) => [...cases.filter(unclearIn), ...cases.filter((c) => !unclearIn(c) && firstRefusal(c)), ...cases.filter((c) => !unclearIn(c) && !firstRefusal(c))];

// --- charts (inline SVG; status colours from the report's own variables, light and dark) ---
const COLOR = { same: 'var(--pass)', unclear: '#8f5bd6', first: 'var(--warn)', after: 'var(--warn-soft)', changed: 'var(--fail)', self: '#ec835a' };
const LEGEND = [['same', 'the same molecule'], ['unclear', 'the same molecule, drawn unclearly (new crossing bonds or atoms on each other)'], ['first', 'refused (the path\'s first refusal)'], ['after', 'refused after an earlier refusal'], ['changed', 'another molecule (a silent change)']];
function legend(items) {
  return `<div class="b7-legend">${items.map(([k, text]) => `<span><i style="background:${COLOR[k]}"></i>${esc(text)}</span>`).join('')}</div>`;
}
// one row per step of a path: a bar of its paths split by outcome, the counts beside it
function ladder(r, path) {
  const cases = r.cases.filter((c) => c.path === path);
  if (!cases.length) return '';
  const keys = [...new Set(cases.flatMap((c) => c.steps.map((s) => s.key)))];
  const rows = keys.map((key) => {
    const n = { same: 0, unclear: 0, first: 0, after: 0, changed: 0 };
    for (const c of cases) {
      const i = c.steps.findIndex((s) => s.key === key);
      if (i < 0) continue;
      const s = c.steps[i];
      if (s.outcome === 'refused') n[c.steps.slice(0, i).some((t) => t.outcome === 'refused') ? 'after' : 'first'] += 1;
      else n[s.outcome] += 1;
    }
    return { key, n };
  });
  const W = 900, labelW = 200, barW = 380, rowH = 22, top = 6;
  const x = (v) => (v / cases.length) * barW;
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${top + rows.length * rowH + 4}" width="${W}" height="${top + rows.length * rowH + 4}" role="img" aria-label="${esc(path)} path: outcomes at each step">`;
  rows.forEach(({ key, n }, i) => {
    const y = top + i * rowH;
    svg += `<text x="${labelW - 8}" y="${y + 14}" text-anchor="end">${i + 1}. ${esc(STEPS[key] ?? key)}</text>`;
    let at = labelW;
    for (const k of ['same', 'unclear', 'first', 'after', 'changed']) {
      if (!n[k]) continue;
      const w = Math.max(1.5, x(n[k]) - 2);
      svg += `<rect x="${at}" y="${y + 3}" width="${w}" height="${rowH - 8}" rx="2" fill="${COLOR[k]}"${k === 'after' ? ' stroke="var(--warn)" stroke-width="0.8"' : ''}><title>${esc(STEPS[key] ?? key)}: ${n[k]} of ${cases.length} paths ${esc(LEGEND.find((l) => l[0] === k)[1])}</title></rect>`;
      at += x(n[k]);
    }
    const parts = [`${n.same} same`, n.unclear && `${n.unclear} unclear`, n.first && `${n.first} refused`, n.after && `${n.after} after a refusal`, n.changed && `${n.changed} changed`].filter(Boolean);
    svg += `<text x="${labelW + barW + 10}" y="${y + 14}"${n.changed ? ' style="fill:var(--fail);font-weight:600"' : ''}>${esc(parts.join(' · '))}</text>`;
  });
  return `<h3>The ${esc(path)} path, step by step <span class="small muted">(${cases.length} paths; each step starts from the last one that kept the molecule)</span></h3>${svg}</svg>`;
}
// where paths first stop, and why: one bar per (step, reason), largest first; a click shows those paths below
function causes(r) {
  const groups = new Map();
  for (const c of r.cases) {
    const f = firstRefusal(c);
    if (!f) continue;
    const key = causeOf(c);
    if (!groups.has(key)) groups.set(key, { key, path: c.path, step: f.key, reason: f.reason, n: 0 });
    groups.get(key).n += 1;
  }
  const list = [...groups.values()].sort((a, b) => b.n - a.n);
  if (!list.length) return '<p>No path was stopped by a refusal.</p>';
  const max = list[0].n, W = 900, labelW = 340, barW = 300, rowH = 36, top = 4;
  let svg = `<svg class="chart b7-causes" viewBox="0 0 ${W} ${top + list.length * rowH + 4}" width="${W}" height="${top + list.length * rowH + 4}" role="img" aria-label="first refusals by step and reason">`;
  list.forEach((g, i) => {
    const y = top + i * rowH;
    const self = SELF_CHECK.has(g.reason);
    const w = Math.max(2, (g.n / max) * barW);
    const show = `const s=document.querySelector('select[data-facet=first]');if(s){s.value=${esc(JSON.stringify(g.key))};s.onchange();document.getElementById('bar').scrollIntoView({behavior:'smooth'});}`;
    svg += `<g class="b7-cause" onclick="${show}" style="cursor:pointer"><title>${g.n} ${g.path} paths stop at ${esc(STEPS[g.step] ?? g.step)}: ${esc(reasonText(g.reason))}. Click to show them below.</title>`;
    svg += `<rect x="0" y="${y}" width="${W}" height="${rowH - 2}" fill="transparent"/>`;
    svg += `<text x="${labelW - 8}" y="${y + 14}" text-anchor="end">${esc(STEPS[g.step] ?? g.step)} <tspan class="muted">(${esc(g.path)})</tspan></text>`;
    svg += `<text x="${labelW - 8}" y="${y + 29}" text-anchor="end" style="fill:var(--muted);font-size:11px">${esc(reasonText(g.reason))}</text>`;
    svg += `<rect x="${labelW}" y="${y + 8}" width="${w}" height="${rowH - 16}" rx="2" fill="${self ? COLOR.self : COLOR.first}"/>`;
    svg += `<text x="${labelW + w + 6}" y="${y + 23}">${g.n}${self ? ' · self-check' : ''}</text></g>`;
  });
  return `<h3>Where paths stop, and why <span class="small muted">(each path's first refusal; click a bar to see those paths below)</span></h3>
  <div class="b7-legend"><span><i style="background:${COLOR.first}"></i>refused by a rule of the tool</span><span><i style="background:${COLOR.self}"></i>refused by olomol's own check: the drawing would have been another stereoisomer</span></div>${svg}</svg>`;
}

export function top(r) {
  const s = r.summary;
  const stopped = r.cases.filter(firstRefusal).length;
  const rows = Object.entries(s.steps).map(([key, x]) => {
    const [path, step] = key.split('.');
    const done = x.n - x.refused;
    return [esc(path), esc(STEPS[step] ?? step), x.n, `${x.same}`, `${x.refused}${x.refused ? ` <span class="small muted">(${esc(Object.entries(x.reasons).map(([k, v]) => `${k} ${v}`).join(', '))})</span>` : ''}`, x.changed ? `<b style="color:var(--fail)">${x.changed}</b>` : '0', done ? `${(100 * x.same / done).toFixed(1)} %` : '–'];
  });
  const tile = (big, text, color) => `<div class="b7-tile"><div class="b7-big"${color ? ` style="color:${color}"` : ''}>${big}</div><div class="small">${text}</div></div>`;
  return `<style>
    .b7-tiles{display:flex;gap:12px;flex-wrap:wrap;margin:6px 0 14px}.b7-tile{border:1px solid var(--line);border-radius:8px;padding:8px 12px;min-width:150px}
    .b7-big{font-size:26px;font-weight:650;line-height:1.1}.b7-legend{display:flex;gap:16px;flex-wrap:wrap;font-size:13px;margin:4px 0 6px}
    .b7-legend i{display:inline-block;width:11px;height:11px;border-radius:2px;margin-right:5px;vertical-align:-1px;border:0.8px solid var(--warn)}
    .b7-causes .b7-cause:hover rect:nth-of-type(1){fill:var(--accent-soft)}
  </style>
  <div class="panel"><h2>${s.paths.chain + s.paths.ring} paths, ${s.molecules} molecules</h2>
  <div class="b7-tiles">
    ${tile(s.changed.k, `silent changes in ${s.stepsDone.toLocaleString('en')} steps done (95 % upper bound ${(100 * s.changed.hi).toFixed(2)} %)`, s.changed.k ? 'var(--fail)' : 'var(--pass)')}
    ${tile(`${r.cases.length - stopped}`, `of ${r.cases.length} paths went all the way through`)}
    ${tile(stopped, `paths stopped at a refusal (${s.stepsRefused} refused steps, the rest follow the first)`, 'var(--warn)')}
    ${tile(r.cases.filter((c) => SELF_CHECK.has(firstRefusal(c)?.reason)).length, 'of them stopped by olomol\'s own stereo check', COLOR.self)}
    ${tile(s.unclear ?? 0, `steps kept the molecule but drew it unclearly, in ${s.pathsUnclear ?? 0} paths`, COLOR.unclear)}
  </div>
  ${causes(r)}
  ${legend(LEGEND)}
  ${ladder(r, 'chain')}
  ${ladder(r, 'ring')}
  <details><summary>The same as a table</summary>
  ${table(['', ''], [
    ['Steps done (not refused)', s.stepsDone.toLocaleString('en')],
    ['Silent changes (another molecule)', `${pctCi(s.changed)}`],
    ['Paths with a change', `${s.pathsWithAChange} of ${s.paths.chain + s.paths.ring}`],
    ['Steps refused', s.stepsRefused.toLocaleString('en')],
    ['Molecules looked at / left out because the paste wasn\'t the truth', `${s.looked} / ${s.pasteProblems}`],
  ])}
  ${table(['Path', 'Step', 'Paths', 'Same', 'Refused (why)', 'Changed', 'Same of those done'], rows, { numeric: [2, 3, 5] })}</details>
  <p class="small muted">Truth: ${esc(r.truth)}. Seed ${r.seed}. A refused step leaves the drawing as it was; the path goes on from the last step that kept the molecule. "Newman along a ring bond" is a branch: the ring's path goes on from the chair. In the drawings below, the bond or ring the path works on is circled.</p></div>`;
}

export function caseView(c, drawings = {}) {
  const changed = c.steps.some((s) => s.outcome === 'changed');
  const first = firstRefusal(c);
  const tag = `${c.chembl}-${c.path}`;
  const ring = (color) => (c.focus ?? []).map((atom) => ({ atom, color, r: 0.38 }));
  const shown = [
    { key: `${tag}:start`, label: 'pasted', overlays: ring('#2a78d6') },
    ...c.steps.filter((s) => s.outcome !== 'refused' && drawings[`${tag}:${s.key}`]).map((s) => ({ key: `${tag}:${s.key}`, label: `${STEPS[s.key] ?? s.key}${s.outcome === 'unclear' ? ': unclear' : ''}`, classes: s.outcome === 'same' ? [] : ['red'] })),
    ...(first ? [{ key: `${tag}:refused`, label: `given to "${STEPS[first.key] ?? first.key}", refused`, caption: esc(reasonText(first.reason)), overlays: ring('#d40000'), classes: ['red'] }] : []),
  ];
  return {
    id: `${c.chembl}-${c.path}`, status: changed ? 'fail' : 'pass', title: `${c.chembl}: ${c.path} path`, smiles: c.smiles,
    facets: { path: c.path, outcome: changed ? 'a change' : c.steps.some((s) => s.outcome === 'unclear') ? 'kept, drawn unclearly' : first ? 'kept, some refused' : 'kept throughout', first: causeOf(c) },
    reason: changed ? `changed at ${c.steps.filter((s) => s.outcome === 'changed').map((s) => STEPS[s.key] ?? s.key).join(', ')}` : first ? `stopped at ${STEPS[first.key] ?? first.key}: ${reasonText(first.reason)}` : '',
    drawings: shown,
    open: 0,
    tables: [{
      title: 'Steps',
      columns: ['step', 'outcome', 'why / note', 'ms'],
      rows: c.steps.map((s) => [STEPS[s.key] ?? s.key, s.outcome, s.reason ? `${s.reason}: ${reasonText(s.reason)}` : s.note ?? '', s.ms]),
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
