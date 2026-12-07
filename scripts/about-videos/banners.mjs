// What's new's release bands: thin pictures (1200 × 200, 1 : 6) under each main release's heading, of what it
// brought, made of olomol's own drawings (parts of Help's examples, a template's stick model) exported as SVG at
// one bond length, side by side. No words in them (they serve every language): an example's texts are left out
// unless they are formulas or numbers; the version is the heading's. A release about the interface rather than
// drawing (0.5.0, files) has small pictures of the interface instead (ui below): drawn here in the app's look, with
// its own icons and molecules drawn by olomol, file names but no words. 0.6.0 has both: a Fischer projection as the
// Fischer tool draws it (its spine lit, as when read), a molecule with its 3D model put on the canvas, and a web page
// with olomol embedded in it (ui: embedded). 0.8.0: touch, a tablet with a fingertip on a curved arrow it drew (as
// screen recordings show touches); a reaction whose two reactants' arrows merge into one (a Diels–Alder reaction); a
// molecule drawn aromatic, its ring filled, beside its 3D model (the circle, the fill and the carboxylate's 1½ bonds
// in 3D too); a peptide from its sequence; adrenaline highlighted with patterns (its ring hatched, the catechol OH
// groups dotted, the N-methylamine cross-hatched), as on a black-and-white handout.
//   node banners.mjs public/changelog [0.5.0 …]   banner-0.1.0.svg … banner-0.5.0.svg, or only the versions named
//                                                 (OLOMOL_URL: a dev server)
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
const APP = process.env.OLOMOL_URL ?? 'http://localhost:5179/';
const [out, ...only] = process.argv.slice(2);
const [W, H] = [1200, 200];
const PAD = 36; // before the first picture and after the last
const GAP = 40; // between the pictures

// [example, box in drawing units [x1, y1, x2, y2] or null for all of it]; { sticks: template } for a stick model
const RELEASES = {
  '0.1.0': [['carbonate', null], ['sugars', null], ['hbonds', null]],
  '0.2.0': [['aspirin', null], ['retrosynthesis', [-1, -3, 16, 2.5]]],
  '0.3.0': [['cobalt', [-1, -3, 4.6, 3]], ['enzyme', null], ['sn2', null]],
  '0.4.0': [['conformations', [9.5, -2, 24, 2]], ['orbitals', [-2, -1.5, 1.8, 4.5]], ['radical', [-0.5, 2, 5.5, 4.5]], { sticks: 'β-D-Glucose, chair' }],
  '0.5.0': [{ ui: 'tabs' }, { ui: 'styles' }, { ui: 'show' }, { ui: 'search' }],
  // D-threose, ibuprofen
  '0.6.0': [{ fischer: 'O=C[C@@H](O)[C@H](O)CO', spine: '#bbf7d0' }, { model: 'CC(C)Cc1ccc(cc1)[C@H](C)C(=O)O' }, { ui: 'embedded' }],
  // an SN2 step drawn with a finger on a tablet; butadiene + maleic anhydride, merging arrows; aspirin's anion, aromatic
  // and its ring filled, with its 3D model; Met-enkephalin from its sequence
  '0.8.0': [{ ui: 'tablet' }, { merging: ['C=CC=C', 'O=C1OC(=O)C=C1', 'O=C1OC(=O)C2CC=CCC12'] },
    { model: 'CC(=O)Oc1ccccc1C(=O)[O-]', aromatic: true, fill: '#cfe2ff', alone: true }, { ui: 'peptide' },
    { patterns: 'CNC[C@H](O)c1ccc(O)c(O)c1' }],
};
const WORDLESS = /^[\d\s.,°+−\-–]*$|[_^]\{|^hν$|^(NADH|NAD|LDH|Et|Ph)/; // texts kept: numbers, formulas

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`${APP}?test&lang=en`);
await page.waitForFunction(() => window.olomolTest);

const part = (name, box, marks = []) => page.evaluate(async ([name, box, wordless, marks]) => {
  const { readOlom } = await import('/src/io/olom.js');
  const { svgOf } = await import('/src/io/files.js');
  const { doc } = readOlom(await (await fetch(`/src/ui/examples/${name}.olom`)).text());
  const inside = (x, y) => !box || (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]);
  const atoms = new Set([...doc.atoms.values()].filter((a) => inside(a.x, a.y)).map((a) => a.id));
  const bonds = new Set([...doc.bonds.values()].filter((b) => atoms.has(b.a) && atoms.has(b.b)).map((b) => b.id));
  const kept = new Set([...atoms, ...bonds]);
  for (const a of doc.arrows.values()) if (inside((a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2)) kept.add(a.id);
  for (const p of doc.pluses.values()) if (inside(p.x, p.y)) kept.add(p.id);
  for (const b of doc.brackets.values()) if (inside(b.x1, b.y1) && inside(b.x2, b.y2)) kept.add(b.id);
  for (const o of doc.orbitals?.values() ?? []) if (atoms.has(o.atom)) kept.add(o.id);
  // a curved arrow when what it starts and ends on is kept
  const on = (end) => end.atom ?? end.bond ?? end.orbital ?? end.electron ?? null;
  for (const c of doc.curves.values()) {
    const ends = [on(c.from), on(c.to)];
    if (ends.every((id) => id == null || kept.has(id) || doc.orbitals?.get(id) && atoms.has(doc.orbitals.get(id).atom))) kept.add(c.id);
  }
  for (const t of doc.texts.values()) {
    const at = t.arrow != null ? kept.has(t.arrow) : t.anchor != null ? atoms.has(t.anchor) : inside(t.x, t.y);
    if (at && new RegExp(wordless).test(t.text)) kept.add(t.id);
  }
  [...doc.curves.values()].filter((c) => kept.has(c.id)).forEach((c, k) => {
    if (marks[k]) c.highlight = marks[k];
  });
  return svgOf(doc, olomol.settings, { ids: [...kept], scale: 40 });
}, [name, box, WORDLESS.source, marks]);

// a molecule's Fischer projection, drawn by the Fischer tool's own code (chem/chains.js) from the molecule drawn with
// wedges; `spine`: its chain's bonds highlighted, as the tool lights them when it has read a projection
const fischer = (smiles, spine = null) => page.evaluate(async ([smiles, spine]) => {
  const { smilesToMolfile, getRDKit } = await import('/src/io/rdkit.js');
  const { readMolfile } = await import('/src/io/molfile.js');
  const { svgOf } = await import('/src/io/files.js');
  const { toFischer } = await import('/src/chem/chains.js');
  const { fischerSpine } = await import('/src/chem/fischer.js');
  const doc = readMolfile(await smilesToMolfile(smiles)).doc;
  const made = await toFischer(await getRDKit(), doc, [...doc.atoms.keys()][0]);
  if (made.error) throw new Error(`no Fischer projection of ${smiles}: ${made.error}`);
  const keep = new Set(made.atoms);
  if (spine) {
    const centre = made.atoms.find((id) => made.doc.atoms.get(id).projection === 'fischer');
    for (const id of fischerSpine(made.doc, { kind: 'atom', id: centre })?.bonds ?? []) made.doc.bonds.get(id).highlight = spine;
  }
  const bonds = [...made.doc.bonds.values()].filter((b) => keep.has(b.a) && keep.has(b.b)).map((b) => b.id);
  return svgOf(made.doc, olomol.settings, { ids: [...made.atoms, ...bonds], scale: 40 });
}, [smiles, spine]);

// two reactants and their product, the reactants one above the other, their arrows merging into one (a reaction arrow
// with a second tail, as one drawn into another's head makes it)
const merging = ([a, b, product]) => page.evaluate(async ([a, b, product]) => {
  const { smilesToMolfile } = await import('/src/io/rdkit.js');
  const { readMolfile } = await import('/src/io/molfile.js');
  const { emptyDoc } = await import('/src/model/doc.js');
  const { svgOf } = await import('/src/io/files.js');
  const doc = emptyDoc();
  // each molecule's atoms and bonds moved so that its box's middle is at `at`; its box
  const put = async (smiles, at) => {
    const own = readMolfile(await smilesToMolfile(smiles)).doc;
    const xs = [...own.atoms.values()].map((t) => t.x);
    const ys = [...own.atoms.values()].map((t) => t.y);
    const [mx, my] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const ids = new Map();
    for (const atom of own.atoms.values()) {
      const id = doc.nextId++;
      ids.set(atom.id, id);
      doc.atoms.set(id, { ...atom, id, x: atom.x - mx + at[0], y: atom.y - my + at[1] });
    }
    for (const bond of own.bonds.values()) {
      const id = doc.nextId++;
      doc.bonds.set(id, { ...bond, id, a: ids.get(bond.a), b: ids.get(bond.b) });
    }
    return { x1: Math.min(...xs) - mx + at[0], x2: Math.max(...xs) - mx + at[0], y: at[1] };
  };
  const top = await put(a, [0, -1.6]);
  const bottom = await put(b, [0, 1.6]);
  const made = await put(product, [6.3, 0]);
  const gap = 0.6;
  const id = doc.nextId++;
  doc.arrows.set(id, { id, kind: 'forward', x1: Math.max(top.x2, bottom.x2) + gap, y1: top.y, x2: made.x1 - gap - 0.2, y2: 0, tails: [[Math.max(top.x2, bottom.x2) + gap, bottom.y]] });
  return svgOf(doc, olomol.settings, { scale: 40 });
}, [a, b, product]);

// a molecule highlighted with patterns: its benzene ring filled and hatched, the O of its phenols (and their bonds)
// dotted, an N with its methyl cross-hatched; each pattern in its own colour
const patterned = (smiles) => page.evaluate(async (smiles) => {
  const { smilesToMolfile } = await import('/src/io/rdkit.js');
  const { readMolfile } = await import('/src/io/molfile.js');
  const { addFill } = await import('/src/model/doc.js');
  const { svgOf } = await import('/src/io/files.js');
  const { doc } = readMolfile(await smilesToMolfile(smiles));
  const bondsOf = (id) => [...doc.bonds.values()].filter((b) => b.a === id || b.b === id);
  const near = (id) => bondsOf(id).map((b) => (b.a === id ? b.b : b.a));
  const el = (id) => doc.atoms.get(id).el;
  const walk = (path) => {
    if (path.length === 6) return near(path[5]).includes(path[0]) ? path : null;
    for (const next of near(path.at(-1))) if (!path.includes(next)) { const found = walk([...path, next]); if (found) return found; }
    return null;
  };
  const ring = [...doc.atoms.keys()].map((id) => walk([id])).find(Boolean);
  addFill(doc, ring, 'hatch:#3b82f6');
  const mark = (ids, colour) => {
    for (const id of ids) doc.atoms.get(id).highlight = colour;
    for (const b of doc.bonds.values()) if (ids.includes(b.a) && ids.includes(b.b)) b.highlight = colour;
  };
  // the phenols' O (on the ring) with the ring atom they hang on; the N with its methyl
  for (const id of doc.atoms.keys()) {
    if (el(id) === 'O' && near(id).some((n) => ring.includes(n))) mark([id, near(id).find((n) => ring.includes(n))], 'dots:#db2777');
    if (el(id) === 'N') mark([id, ...near(id).filter((n) => near(n).length === 1)], 'cross:#ea580c');
  }
  return svgOf(doc, olomol.settings, { scale: 40 });
}, smiles);

// a molecule and its 3D model beside it, put on the canvas as a user puts it: Turn in 3D, Stick model, Put on canvas;
// `aromatic`: drawn so first (the panel's Rings), `fill`: its benzene ring filled in this colour; `alone`: the model
// only, its drawing hidden (Hide the drawing)
const withModel = async (smiles, { aromatic = false, fill = null, alone = false } = {}) => {
  await page.evaluate(async ([smiles, fill]) => {
    const { smilesToMolfile } = await import('/src/io/rdkit.js');
    const { readMolfile } = await import('/src/io/molfile.js');
    const { addFill } = await import('/src/model/doc.js');
    const { doc } = readMolfile(await smilesToMolfile(smiles));
    if (fill) {
      // (the six-membered ring: its atoms in their order round it)
      const near = (id) => [...doc.bonds.values()].filter((b) => b.a === id || b.b === id).map((b) => (b.a === id ? b.b : b.a));
      const ring = (start) => {
        const walk = (path) => {
          if (path.length === 6) return near(path[5]).includes(start) ? path : null;
          for (const next of near(path.at(-1))) if (!path.includes(next)) { const found = walk([...path, next]); if (found) return found; }
          return null;
        };
        return walk([start]);
      };
      const atoms = [...doc.atoms.keys()].map(ring).find(Boolean);
      if (atoms) addFill(doc, atoms, fill);
    }
    olomol.setDoc(doc);
  }, [smiles, fill]);
  await page.keyboard.press('Control+a');
  if (aromatic) {
    await page.waitForTimeout(300);
    await page.getByTestId('rings').getByRole('button', { name: 'aromatic' }).click();
    await page.keyboard.press('Control+a');
  }
  await page.getByTestId('turn3d').click();
  await page.getByTestId('turn3d-stage').waitFor({ timeout: 90_000 });
  await page.waitForTimeout(1200);
  await page.keyboard.press('s');
  await page.waitForTimeout(600);
  await page.getByTestId('turn3d-put').click();
  await page.waitForFunction(() => olomol.doc.models.size === 1, null, { timeout: 30_000 });
  return page.evaluate(async (alone) => {
    const { svgOf } = await import('/src/io/files.js');
    const item = [...olomol.doc.models.values()][0];
    item.look = { ...item.look, hydrogens: 'small' };
    if (alone) item.hideDrawing = true;
    return svgOf(olomol.doc, olomol.settings, { scale: 40, ...(alone && { ids: [item.id] }) });
  }, alone);
};

// a template's stick model, as Turn in 3D draws it, turned a little so that the chair shows
const sticks = async (template) => {
  await page.evaluate(async (template) => {
    const { CHAIRS } = await import('/src/chem/chair.js');
    const doc = CHAIRS.find(([n]) => n === template)[1]();
    // (the demo's colours: the anomeric OH blue, the ring O purple)
    const ring = [...doc.atoms.values()].find((a) => a.el === 'O' && [...doc.bonds.values()].filter((b) => b.a === a.id || b.b === a.id).length === 2);
    if (ring) ring.highlight = '#d9bdff';
    olomol.setDoc(doc);
  }, template);
  await page.keyboard.press('Control+a');
  await page.getByTestId('turn3d').click();
  await page.getByTestId('turn3d-stage').waitFor({ timeout: 90_000 });
  await page.waitForTimeout(800);
  const svg = await page.evaluate(async () => {
    const { stickPicture } = await import('/src/render/sticks.js');
    const el = document.querySelector('[data-testid=turn3d-stage]');
    const k = Object.keys(el).find((x) => x.startsWith('__reactFiber'));
    let live;
    for (let f = el[k]; f && !live; f = f.return)
      for (let h = f.memoizedState; h && typeof h === 'object' && 'next' in h; h = h.next) { const v = h.memoizedState; if (v?.current?.base && v.current?.molecule) { live = v.current; break; } }
    const [c, s] = [Math.cos(-0.9), Math.sin(-0.9)]; // 52° about the page's horizontal: the chair from a little above
    const R = [[1, 0, 0], [0, c, -s], [0, s, c]];
    const points = live.sticks.base.map((p) => R.map((row) => row[0] * p[0] + row[1] * p[1] + row[2] * p[2]));
    return stickPicture({ ...live.sticks, points }, 40, { collapsed: false });
  });
  await page.keyboard.press('Escape');
  return svg;
};

// --- the interface's pictures (ui) ---
const FONT = `font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"`;
const [ACCENT, SOFT, TEXT, MUTED, EDGE] = ['#1035a9', '#e7ebf6', '#1c1f26', '#687082', '#dfe4ef'];
const SHADOW = '<filter id="shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="3" stdDeviation="5" flood-color="#19203c" flood-opacity="0.12"/></filter>';
// a molecule from its SMILES, drawn by olomol as Export draws it
const molecule = (smiles) => page.evaluate(async (smiles) => {
  const { smilesToMolfile } = await import('/src/io/rdkit.js');
  const { readMolfile } = await import('/src/io/molfile.js');
  const { svgOf } = await import('/src/io/files.js');
  return svgOf(readMolfile(await smilesToMolfile(smiles)).doc, olomol.settings, { scale: 40 });
}, smiles);
// one of the app's icons (an SVG in a button), at x, y, size, in a colour
const icon = async (selector, x, y, size, color) => {
  const svg = await page.evaluate((selector) => document.querySelector(selector)?.querySelector('svg')?.outerHTML, selector);
  if (!svg) throw new Error(`no icon in ${selector}`);
  return `<g color="${color}">${svg.replace(/<svg\b[^>]*?(\sviewBox="[^"]*")[^>]*>/, `<svg x="${x}" y="${y}" width="${size}" height="${size}"$1 fill="none" stroke="currentColor">`)}</g>`;
};
// a picture fitted into a box, in its middle (k: its own key for parse)
const fit = (svg, k, x, y, w, h) => {
  const p = parse(svg, k);
  const s = Math.min(w / p.vw, h / p.vh);
  return `<svg x="${(x + (w - p.vw * s) / 2).toFixed(1)}" y="${(y + (h - p.vh * s) / 2).toFixed(1)}" width="${(p.vw * s).toFixed(1)}" height="${(p.vh * s).toFixed(1)}" viewBox="${p.vx} ${p.vy} ${p.vw} ${p.vh}">${p.inner}</svg>`;
};
const picture = (w, h, inside) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs>${SHADOW}</defs>${inside}</svg>`;
const card = (x, y, w, h, r = 12) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="#fff" stroke="${EDGE}" filter="url(#shadow)"/>`;
const cross = (x, y, color) => `<path d="M${x - 3.5} ${y - 3.5}l7 7m0 -7l-7 7" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>`;
// an example's molecules (no texts) drawn in a style ({ style: 'rsc' | 'acs' | 'slides' } or { style: 'custom',
// customStyle }, render/style.js) at that style's true size (`bond` in pt), as Export draws it, turned by `turn`
// (radians). The style put in place by the editor (the app's own render/style.js: one imported from here may be
// another copy of it, once the dev server has reloaded it), the app's own style back after.
const styled = (name, style, bond, turn = 0) => page.evaluate(async ([name, style, bond, turn]) => {
  const { readOlom } = await import('/src/io/olom.js');
  const { svgOf } = await import('/src/io/files.js');
  const { doc } = readOlom(await (await fetch(`/src/ui/examples/${name}.olom`)).text());
  const [c, n] = [Math.cos(turn), Math.sin(turn)];
  for (const a of doc.atoms.values()) [a.x, a.y] = [a.x * c - a.y * n, a.x * n + a.y * c];
  const own = olomol.doc.style;
  olomol.doc.style = style;
  olomol.styleKey = null;
  olomol.applyDrawingStyle();
  try {
    return svgOf(doc, olomol.settings, { ids: [...doc.atoms.keys(), ...doc.bonds.keys()], scale: (bond * 4) / 3 });
  } finally {
    olomol.doc.style = own;
    olomol.styleKey = null;
    olomol.applyDrawingStyle();
  }
}, [name, style, bond, turn]);
// a picture placed at its own size (k: its own key for parse), its bottom at `bottom`
const at = (svg, k, x, bottom, s = 1) => {
  const p = parse(svg, k);
  return { svg: `<svg x="${x.toFixed(1)}" y="${(bottom - p.vh * s).toFixed(1)}" width="${(p.vw * s).toFixed(1)}" height="${(p.vh * s).toFixed(1)}" viewBox="${p.vx} ${p.vy} ${p.vw} ${p.vh}">${p.inner}</svg>`, w: p.vw * s };
};
const UI = {
  // several drawings in tabs, the one in front with changes not saved yet (its dot)
  async tabs() {
    const [w, h] = [390, 166];
    const names = ['aspirin.olom', 'caffeine.mol', 'esters.cdxml'];
    // (each name's width in the app's font, as this browser measures it)
    const widths = await page.evaluate((names) => names.map((name, i) => {
      const c = document.createElement('canvas').getContext('2d');
      c.font = `${i === 0 ? 600 : 400} 13px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
      return c.measureText(name).width;
    }), names);
    let x = 10;
    const tabs = names.map((name, i) => {
      const width = widths[i] + (i === 0 ? 44 : 32);
      const at = x;
      x += width + 2;
      return `${i === 0 ? `<rect x="${at}" y="12" width="${width}" height="28" rx="7" fill="${SOFT}"/>` : ''}
<text x="${at + 10}" y="30.5" font-size="13" ${i === 0 ? `font-weight="600" fill="${TEXT}"` : `fill="${MUTED}"`}>${name}</text>
${i === 0 ? `<circle cx="${at + width - 25}" cy="26" r="3.5" fill="${ACCENT}"/>` : ''}${cross(at + width - 11, 26, MUTED)}`;
    }).join('\n');
    return picture(w, h, `${card(0.5, 0.5, w - 1, h - 1)}<g ${FONT}>${tabs}
<text x="${x + 6}" y="31.5" font-size="18" fill="${TEXT}">+</text></g>
<path d="M1 48.5H${w - 1}" stroke="${EDGE}"/>
${fit(await molecule('CC(=O)Oc1ccccc1C(=O)O'), 'a', 20, 56, w - 40, h - 66)}`);
  },
  // drawing styles: one molecule (the style example's: its new C–O bond and its O bold) in RSC's, ACS's and a
  // style of one's own in Serif with heavier lines, each at its true size, side by side on a page
  async styles() {
    const h = 166;
    const UP = -Math.PI / 2; // (standing: the ester up)
    const looks = [
      await styled('style', { style: 'rsc' }, 12.2, UP),
      await styled('style', { style: 'acs' }, 14.4, UP),
      await styled('style', { style: 'custom', customStyle: { bond: 20, line: 1.5, bold: 4.5, hash: 3, margin: 2, label: 14, family: 'serif' } }, 20, UP),
    ].map((svg, i) => ({ svg, ...parse(svg, `y${i}`) }));
    // (all three by one factor, the largest filling the page: their sizes as they are to each other)
    const s = (h - 44) / Math.max(...looks.map((p) => p.vh));
    let x = 18;
    const placed = looks.map(({ svg }, i) => {
      const one = at(svg, `y${i}`, x, h - 24, s);
      x += one.w + 14;
      return one.svg;
    });
    const w = x - 14 + 18; // (the page as wide as they are)
    return picture(w, h, `${card(0.5, 0.5, w - 1, h - 1)}${placed.join('')}
<path d="M14 ${h - 15}H${w - 14}" stroke="${EDGE}"/>`);
  },
  // Show: the drawing alone on a projector's screen (the exercise), its small bar to step to the next one
  async show() {
    const [w, h] = [270, 166];
    const bar = `<rect x="${w / 2 - 44}" y="${h - 36}" width="88" height="24" rx="12" fill="${TEXT}" opacity="0.85"/>
<path d="M${w / 2 - 28} ${h - 29}l-5 5l5 5M${w / 2 + 28} ${h - 29}l5 5l-5 5" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<text x="${w / 2}" y="${h - 19.5}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#fff" ${FONT}>1 / 2</text>`;
    return picture(w, h, `<rect x="2" y="2" width="${w - 4}" height="${h - 4}" rx="6" fill="#fff" stroke="${TEXT}" stroke-width="4" filter="url(#shadow)"/>
${fit(await part('exercise', null), 'x', 18, 14, w - 36, h - 58)}
${bar}`);
  },
  // olomol in a web page (grey lines for its text): a frame with only Select, Erase and the curved arrow on its rail,
  // the first step of Help's SN2 in it, both arrows marked as a page marks the ones it found right
  async embedded() {
    const [w, h] = [400, 166];
    const lines = [[18, 20, 120], [18, 34, 210], [18, 44, 170]].map(([x, y, len], i) => `<rect x="${x}" y="${y}" width="${len}" height="${i ? 5 : 8}" rx="${i ? 2.5 : 4}" fill="${i ? '#d6dbe7' : '#b9c1d4'}"/>`).join('');
    const [fx, fy, fw, fh] = [18, 58, w - 36, h - 72];
    const step = await part('sn2', [0, -2, 8, 2], ['#bbf7d0', '#bbf7d0']);
    return picture(w, h, `${card(0.5, 0.5, w - 1, h - 1)}${lines}
<rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" rx="8" fill="#fff" stroke="#d0d4dc"/>
<path d="M${fx + 31} ${fy}V${fy + fh}" stroke="${EDGE}"/>
${await icon('[data-testid=tool-select]', fx + 7, fy + 9, 17, MUTED)}${await icon('[data-testid=tool-erase]', fx + 7, fy + 33, 17, MUTED)}
<rect x="${fx + 4}" y="${fy + 54}" width="23" height="23" rx="6" fill="${SOFT}"/>${await icon('[data-testid=tool-curve]', fx + 7, fy + 57, 17, ACCENT)}
${fit(step, 'e', fx + 40, fy + 6, fw - 50, fh - 12)}`);
  },
  // the search bar with a part typed (?C=O) and the templates with it above
  async search() {
    const [w, h] = [290, 166];
    const found = await Promise.all(['CC(=O)OC', 'CC(N)=O', 'CC(=O)O'].map(molecule));
    const cells = found.map((svg, i) => `${i === 0 ? `<rect x="${10 + i * 90}" y="12" width="88" height="80" rx="8" fill="${SOFT}"/>` : ''}${fit(svg, `s${i}`, 18 + i * 90, 20, 72, 64)}`).join('');
    return picture(w, h, `${card(0.5, 0.5, w - 1, 104, 10)}${cells}
<rect x="0.5" y="${h - 44}" width="${w - 1}" height="40" rx="10" fill="#fff" stroke="${ACCENT}" stroke-width="1.6" filter="url(#shadow)"/>
${await icon('[data-testid=from-name]', 12, h - 34, 20, MUTED)}
<text x="42" y="${h - 18.5}" font-size="16" fill="${TEXT}" ${FONT}>?C=O</text>
<rect x="84" y="${h - 35}" width="1.6" height="22" fill="${ACCENT}"/>
${cross(w - 20, h - 24, ACCENT)}`);
  },
  // 0.8.0, touch. A tablet (its bezel) with Help's SN2 step, a fingertip on the head of the arrow it has just drawn
  async tablet() {
    const [w, h] = [240, 166];
    const { svg, tip } = await page.evaluate(async () => {
      const { readOlom } = await import('/src/io/olom.js');
      const { svgOf } = await import('/src/io/files.js');
      const { buildScene } = await import('/src/render/scene.js');
      const { doc } = readOlom(await (await fetch('/src/ui/examples/sn2.olom')).text());
      const box = [0, -2, 8, 2];
      const ids = [...doc.atoms.values()].filter((a) => a.x >= box[0] && a.x <= box[2] && a.y >= box[1] && a.y <= box[3]).map((a) => a.id);
      const kept = new Set(ids);
      const bonds = [...doc.bonds.values()].filter((b) => kept.has(b.a) && kept.has(b.b)).map((b) => b.id);
      const curves = [...doc.curves.values()].filter((c) => kept.has(c.from.atom ?? doc.bonds.get(c.from.bond)?.a)).map((c) => c.id);
      const scene = buildScene(doc, olomol.settings);
      // (the arrow from the hydroxide: its tip, where the finger lifts)
      const first = [...scene.curves.values()].find((g) => g.curve.from.atom != null && kept.has(g.curve.from.atom));
      return { svg: svgOf(doc, olomol.settings, { ids: [...ids, ...bonds, ...curves], scale: 40 }), tip: first.tip.map((v) => v * 40) };
    });
    // (a tablet held across, 10 : 7, an even dark bezel, its camera on the top edge, a button on top; on its screen
    // olomol: the top bar, the rail with the curved arrow lit, the drawing)
    const B = 9; // bezel
    const [sx, sy, sw, sh] = [B + 1, B + 1, w - 2 * B - 2, h - 2 * B - 2];
    const rail = [0, 1, 2, 3].map((k) => `<rect x="${sx + 4}" y="${sy + 18 + k * 15}" width="10" height="10" rx="2.5" fill="${k === 2 ? ACCENT : '#d6dbe7'}"${k === 2 ? ' fill-opacity="0.85"' : ''}/>`).join('');
    const top = [0, 1, 2].map((k) => `<rect x="${sx + 6 + k * 13}" y="${sy + 4}" width="9" height="6" rx="2" fill="#d6dbe7"/>`).join('')
      + `<rect x="${sx + sw - 30}" y="${sy + 4}" width="24" height="6" rx="3" fill="#d6dbe7"/>`;
    const step = fitted(svg, 't', sx + 22, sy + 18, sw - 30, sh - 24);
    return picture(w, h, `<rect x="${w - 52}" y="0" width="22" height="3" rx="1.5" fill="#3a3f4b"/>
<rect x="1" y="1.5" width="${w - 2}" height="${h - 3}" rx="17" fill="#23262e" stroke="#4a4f5c" filter="url(#shadow)"/>
<circle cx="${w / 2}" cy="${B / 2 + 1.5}" r="1.5" fill="#4a5060"/>
<rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" rx="6" fill="#fff"/>
<path d="M${sx} ${sy + 14.5}H${sx + sw}M${sx + 18.5} ${sy + 14.5}V${sy + sh}" stroke="${EDGE}"/>${top}${rail}
${step.svg}${finger(...step.at(...tip))}`);
  },
  // the touch layout's bar over a selected molecule (vanillin): Select more lit, Duplicate, Copy, Delete, Flip,
  // Redraw, ⋯; the app's own icons, no words
  async selectionBar() {
    const [w, h] = [300, 166];
    const ICONS = ['add', 'duplicate', 'copy', 'delete', 'flip', 'redraw', 'more'];
    // (the bar's icons as the app draws them: the touch layout put on, a molecule selected, then off again)
    await page.evaluate(() => localStorage.setItem('olomol-touch', 'on'));
    await page.reload();
    await page.waitForFunction(() => window.olomolTest);
    await page.evaluate(() => window.olomolTest.paste('COc1cc(C=O)ccc1O'));
    await page.evaluate(() => { olomol.setTool({ name: 'select' }); olomol.select([...olomol.doc.atoms.keys(), ...olomol.doc.bonds.keys()]); olomol.emit(); });
    await page.getByTestId('selection-bar').waitFor();
    const icons = [];
    for (const [k, name] of ICONS.entries()) icons.push(await icon(`[data-testid=selection-${name}]`, 0, 0, 20, k === 0 ? ACCENT : TEXT));
    await page.evaluate(() => localStorage.removeItem('olomol-touch'));
    await page.reload();
    await page.waitForFunction(() => window.olomolTest);
    // (selected: each atom and bond in the selection's blue, paler, behind the drawing)
    const svg = await page.evaluate(async () => {
      const { smilesToMolfile } = await import('/src/io/rdkit.js');
      const { readMolfile } = await import('/src/io/molfile.js');
      const { svgOf } = await import('/src/io/files.js');
      const { doc } = readMolfile(await smilesToMolfile('COc1cc(C=O)ccc1O'));
      for (const o of [...doc.atoms.values(), ...doc.bonds.values()]) o.highlight = '#c9d8ff';
      return svgOf(doc, olomol.settings, { scale: 40 });
    });
    const [bw, bh, b] = [ICONS.length * 34 + 8, 42, 34];
    const bx = (w - bw) / 2;
    const buttons = icons.map((svg, k) => `${k === 0 ? `<rect x="${bx + 4 + k * b}" y="8" width="${b - 2}" height="${b - 2}" rx="8" fill="${SOFT}"/>` : ''}${svg.replace('x="0" y="0"', `x="${bx + 10 + k * b}" y="14"`)}`).join('');
    return picture(w, h, `<rect x="${bx}" y="4" width="${bw}" height="${bh}" rx="12" fill="#fff" stroke="${EDGE}" filter="url(#shadow)"/>${buttons}
${fit(svg, 'v', 30, 52, w - 60, h - 54)}`);
  },
  // two fingers spreading over a molecule (caffeine): the view zooms
  async pinch() {
    const [w, h] = [220, 166];
    const caffeine = fit(await molecule('Cn1cnc2c1c(=O)n(C)c(=O)n2C'), 'c', 30, 14, w - 60, h - 28);
    // (each finger near a corner of the drawing, an arrow out from it)
    const spread = (x, y, dx, dy) => `${finger(x, y)}<path d="M${x + dx * 14} ${y + dy * 14}l${dx * 11} ${dy * 11}m${-dx * 7} 0h${dx * 7}v${-dy * 7}" stroke="${ACCENT}" stroke-opacity="0.6" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    return picture(w, h, `${caffeine}${spread(52, h - 40, -1, 1)}${spread(w - 52, 40, 1, -1)}`);
  },
  // a peptide typed by its one-letter sequence (Met-enkephalin) and drawn as textbooks draw one, in the search
  // bar's look
  async peptide() {
    const [w, h] = [340, 166];
    const svg = await page.evaluate(async () => {
      const { peptideOf, peptideMolfile } = await import('/src/chem/peptide.js');
      const { readMolfile } = await import('/src/io/molfile.js');
      const { svgOf } = await import('/src/io/files.js');
      return svgOf(readMolfile(await peptideMolfile(peptideOf('YGGFM'))).doc, olomol.settings, { scale: 40 });
    });
    return picture(w, h, `${card(0.5, 0.5, w - 1, 112, 10)}${fit(svg, 'p', 12, 8, w - 24, 98)}
<rect x="0.5" y="${h - 44}" width="${w - 1}" height="40" rx="10" fill="#fff" stroke="${ACCENT}" stroke-width="1.6" filter="url(#shadow)"/>
${await icon('[data-testid=from-name]', 12, h - 34, 20, MUTED)}
<text x="42" y="${h - 18.5}" font-size="16" fill="${TEXT}" ${FONT}>YGGFM</text>
<rect x="${42 + (await textWidth('YGGFM', 16)) + 2}" y="${h - 35}" width="1.6" height="22" fill="${ACCENT}"/>
${cross(w - 20, h - 24, ACCENT)}`);
  },
};
// a fingertip on the screen, as screen recordings show touches
const finger = (x, y, r = 15) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${ACCENT}" fill-opacity="0.13" stroke="${ACCENT}" stroke-opacity="0.45" stroke-width="1.5"/>`;
// fit, and where a point of the picture lands
const fitted = (svg, k, x, y, w, h) => {
  const p = parse(svg, k);
  const s = Math.min(w / p.vw, h / p.vh);
  const [x0, y0] = [x + (w - p.vw * s) / 2, y + (h - p.vh * s) / 2];
  return { svg: fit(svg, k, x, y, w, h), at: (px, py) => [x0 + (px - p.vx) * s, y0 + (py - p.vy) * s] };
};
const textWidth = (text, size) => page.evaluate(([text, size]) => {
  const c = document.createElement('canvas').getContext('2d');
  c.font = `${size}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  return c.measureText(text).width;
}, [text, size]);

// an SVG's size and inside, its ids made its own
const parse = (svg, k) => {
  const head = svg.match(/<svg\b[^>]*>/)[0];
  const attr = (n) => head.match(new RegExp(`\\s${n}="([^"]*)"`))?.[1];
  const [vx, vy, vw, vh] = (attr('viewBox') ?? `0 0 ${attr('width')} ${attr('height')}`).split(/[\s,]+/).map(Number);
  const inner = svg.slice(svg.indexOf(head) + head.length, svg.lastIndexOf('</svg>'))
    .replace(/\bid="([^"]+)"/g, `id="p${k}-$1"`).replace(/url\(#([^)]+)\)/g, `url(#p${k}-$1)`).replace(/href="#([^"]+)"/g, `href="#p${k}-$1"`);
  return { vx, vy, vw, vh, inner };
};

for (const [version, items] of Object.entries(RELEASES)) {
  if (only.length && !only.includes(version)) continue;
  const pictures = [];
  for (const [k, item] of items.entries()) {
    const svg = item.ui ? await UI[item.ui]() : item.sticks ? await sticks(item.sticks) : item.fischer ? await fischer(item.fischer, item.spine) : item.model ? await withModel(item.model, item) : item.merging ? await merging(item.merging) : item.patterns ? await patterned(item.patterns) : await part(...item);
    pictures.push(parse(svg, k));
  }
  // one scale for all: the tallest fits, and so does the row
  const room = W - 2 * PAD;
  const k = Math.min(1, (H - 34) / Math.max(...pictures.map((p) => p.vh)), (room - GAP * (pictures.length - 1)) / pictures.reduce((s, p) => s + p.vw, 0));
  const width = pictures.reduce((s, p) => s + p.vw * k, 0) + GAP * (pictures.length - 1);
  let x = PAD + (room - width) / 2;
  const placed = pictures.map((p) => {
    const at = `<svg x="${x.toFixed(1)}" y="${((H - p.vh * k) / 2).toFixed(1)}" width="${(p.vw * k).toFixed(1)}" height="${(p.vh * k).toFixed(1)}" viewBox="${p.vx} ${p.vy} ${p.vw} ${p.vh}">${p.inner}</svg>`;
    x += p.vw * k + GAP;
    return at;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><linearGradient id="band" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#eef2fc"/><stop offset="0.5" stop-color="#fafbfe"/><stop offset="1" stop-color="#eef2fc"/></linearGradient></defs>
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="14" fill="url(#band)" stroke="#dfe4ef"/>
${placed.join('\n')}
</svg>
`;
  writeFileSync(`${out}/banner-${version}.svg`, svg);
  console.log(`banner-${version}.svg: ${pictures.length} pictures at ${(k * 100).toFixed(0)} %, ${(svg.length / 1024).toFixed(0)} kB`);
}
await browser.close();
