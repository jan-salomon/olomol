// Help examples drawn by the app itself in a browser (src/ui/examples/*.olom): the ones that need its 3D engine,
// its peptide builder, its sawhorse tool or Align → Network, which the node script (empty-examples.mjs) doesn't
// run. Against a dev server: node scripts/help-examples.mjs [url] [only,these] [folder for SVG previews]
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:5173/';
const only = process.argv[3] ? process.argv[3].split(',') : null;
const previews = process.argv[4];
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto(url);
await page.waitForFunction(() => window.olomol && window.olomolTest);
const inPage = (fn, arg) => page.evaluate(fn, arg);
// a drawing given as an olom file's contents, put in as the drawing
// the molecules of a drawing as an olom file has it (each a set of atom ids)
function moleculesOf(file) {
  const of = new Map(file.atoms.map((a) => [a.id, new Set([a.id])]));
  for (const { atoms: [a, b] } of file.bonds) {
    const [p, q] = [of.get(a), of.get(b)];
    if (p === q) continue;
    for (const id of q) {
      p.add(id);
      of.set(id, p);
    }
  }
  return [...new Set(of.values())];
}
// a file with only these atoms, their bonds, the texts on them and those on arrows (a caption put here before gone)
function keepOnly(file, ids) {
  return { ...file, atoms: file.atoms.filter((a) => ids.has(a.id)), bonds: file.bonds.filter((b) => b.atoms.every((id) => ids.has(id))),
    texts: (file.texts ?? []).filter((x) => x.onArrow || (x.onMolecule && ids.has(x.onMolecule.atom))) };
}
const kept = async (name) => JSON.parse((await import('node:fs')).readFileSync(new URL(`../src/ui/examples/${name}.olom`, import.meta.url), 'utf8'));
const load = (file) => inPage(async (text) => {
  const { readOlom } = await import('/src/io/olom.js');
  olomol.setDoc(readOlom(text).doc);
}, JSON.stringify(file));

const AFTER = 26; // (where the scheme Align → Network lays out starts: its middle stays)
// (in the page) a text put with its middle at (x, y): its box measured as drawn
const CENTRED = `window.centredText = async (x, y, words) => {
  const { addText } = await import('/src/model/doc.js');
  const ed = olomol;
  const text = addText(ed.doc, x, y, words);
  ed.touched();
  ed.select([text.id]);
  const [box] = olomolTest.itemBoxes();
  text.x += x - (box.minX + box.maxX) / 2;
  text.y += y - (box.minY + box.maxY) / 2;
  ed.selection.clear();
  ed.touched();
};`;
await page.evaluate(CENTRED);

// --- carbonic anhydrase: the scheme as drawn in a hurry, a row and a long arrow back, and the same scheme after
// Align → Network ---
function carbonicAnhydrase() {
  let id = 1;
  const file = { format: 'olom', version: '1.4', atoms: [], bonds: [], reactionArrows: [], texts: [] };
  // (His)3Zn2+ with what is on it, its zinc at (x, y): `on` the oxygen's props, `more` the rest (bicarbonate)
  const zinc = (x, y, on, more = false, extra = {}) => {
    const zn = id++;
    file.atoms.push({ id: zn, element: 'Zn', charge: 2, x, y, ...extra });
    for (const angle of [120, 180, 240]) {
      const his = id++;
      const r = (angle * Math.PI) / 180;
      file.atoms.push({ id: his, group: 'His', x: x + Math.cos(r) * 1.1, y: y + Math.sin(r) * 1.1, ...extra });
      file.bonds.push({ id: id++, atoms: [his, zn] });
    }
    const o = id++;
    file.atoms.push({ id: o, element: 'O', x: x + 1.1, y, ...on, ...extra });
    file.bonds.push({ id: id++, atoms: [o, zn], kind: 'dative' });
    if (more) {
      const [c, o2, o3] = [id++, id++, id++];
      file.atoms.push({ id: c, element: 'C', x: x + 1.6, y: y + 0.866, ...extra }, { id: o2, element: 'O', x: x + 1.1, y: y + 1.732, ...extra },
        { id: o3, element: 'O', hydrogens: 1, x: x + 2.6, y: y + 0.866, ...extra });
      file.bonds.push({ id: id++, atoms: [o, c] }, { id: id++, atoms: [c, o2], order: 2 }, { id: id++, atoms: [c, o3] });
    }
    return zn;
  };
  const text = (arrow, slot, words) => file.texts.push({ id: id++, x: 0, y: 0, text: words, onArrow: { arrow, slot } });
  // (a rough triangle, as drawn in a hurry, clockwise: the water complex bottom right, the hydroxide bottom left, the
  // bicarbonate at the top; what goes in or out outside it)
  const scheme = (dx) => {
    zinc(dx + 13, -0.4, { hydrogens: 2 });
    zinc(dx, 0, { hydrogens: 1, charge: -1 });
    zinc(dx + 6.6, 6.8, { charge: -1 }, true);
    const arrows = [[dx + 10.5, -0.5, dx + 2.7, -0.3], [dx + 1.0, 1.7, dx + 5.2, 5.4], [dx + 9.8, 5.6, dx + 13.4, 1.7]].map(([x1, y1, x2, y2]) => {
      const arrow = { id: id++, from: [x1, y1], to: [x2, y2], sideArcs: [] };
      file.reactionArrows.push(arrow);
      return arrow;
    });
    const [a1, a2, a3] = arrows;
    a1.sideArcs.push({ id: id++, side: 'below', way: 'out', reach: 1.3 });
    text(a1.id, 'below-out', 'H^{+}');
    a2.sideArcs.push({ id: id++, side: 'above', way: 'in', reach: 1.3 });
    // (CO2 a molecule on the arrow)
    const [c, o1, o2] = [id++, id++, id++];
    file.atoms.push({ id: o1, element: 'O', x: dx - 1, y: 5, onArrow: { arrow: a2.id, slot: 'above-in' } },
      { id: c, element: 'C', x: dx, y: 5, onArrow: { arrow: a2.id, slot: 'above-in' } },
      { id: o2, element: 'O', x: dx + 1, y: 5, onArrow: { arrow: a2.id, slot: 'above-in' } });
    file.bonds.push({ id: id++, atoms: [o1, c], order: 2 }, { id: id++, atoms: [c, o2], order: 2 });
    a3.sideArcs.push({ id: id++, side: 'above', way: 'in', reach: 1.3 }, { id: id++, side: 'above', way: 'out', reach: 1.3 });
    text(a3.id, 'above-in', 'H_{2}O');
    text(a3.id, 'above-out', 'HCO_{3}^{−}');
  };
  scheme(0);
  const firstAfter = id;
  scheme(AFTER);
  return { file, firstAfter };
}

async function cycleExample() {
  const { file, firstAfter } = carbonicAnhydrase();
  await load(file);
  return inPage(async (first) => {
    const { arrangeCycle } = await import('/src/arrange/cycle.js');
    const ed = olomol;
    ed.select([...ed.doc.atoms.keys(), ...ed.doc.arrows.keys()].filter((k) => k >= first));
    arrangeCycle(ed);
    // (laid out, beside the scheme as drawn, a little apart)
    const xs = (pick) => [...ed.doc.atoms.values()].filter(pick).map((a) => a.x);
    ed.moveSelection(Math.max(...xs((a) => a.id < first)) + 7.5 - Math.min(...xs((a) => a.id >= first)), 0);
    ed.selection.clear();
    // a caption over each: the scheme as drawn, and laid out
    const tops = (pick) => {
      const atoms = [...ed.doc.atoms.values()].filter(pick);
      return [(Math.min(...atoms.map((a) => a.x)) + Math.max(...atoms.map((a) => a.x))) / 2, Math.min(...atoms.map((a) => a.y))];
    };
    const [bx, by] = tops((a) => a.id < first && !a.onArrow);
    const [ax, ay] = tops((a) => a.id >= first);
    const top = Math.min(by, ay) - 2.2; // (y down)
    await centredText(bx, top, 'the scheme as drawn');
    await centredText(ax, top, 'Align → Network');
    ed.touched();
    return olomolTest.ket();
  }, firstAfter);
}

// --- adrenaline and its 3D model, twice: plain, then marked as its parts are named (its ring filled, hatched; its
// catechol OH groups and N-methylamine highlighted, atoms and bonds, so that their hydrogens are with them in the
// model; its β-OH in the paint tool's green), a legend of texts beside it in the same colours. Each model turned as
// its molecule is drawn, then a little about the upright and the across axes (TURN, degrees) ---
const ORANGE = '#ffd59e';
const PINK = '#ffbde4';
async function modelColours() {
  await inPage(() => olomol.setDoc({ atoms: new Map(), bonds: new Map(), arrows: new Map(), pluses: new Map(), texts: new Map(), curves: new Map(), nextId: 1 }));
  await inPage(async () => {
    await olomolTest.paste('CNC[C@H](O)c1ccc(O)c(O)c1');
    olomol.clearSelection();
  });
  await inPage(() => olomol.fit(window.innerWidth, window.innerHeight));
  await page.getByTestId('turn3d').click();
  await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
  await page.getByTestId('turn3d-sticks').click();
  await page.getByTestId('turn3d-put').click();
  await page.waitForTimeout(500);
  return inPage(async ({ ORANGE, RING, PINK, GREEN, FIT, TURN }) => {
    const { addFill, addText, copyObjects } = await import('/src/model/doc.js');
    const { bestRotation } = await import('/src/layout/threeD.js');
    const { modelBox } = await import('/src/render/model3d.js');
    const ed = olomol;
    const { doc } = ed;
    const [item] = doc.models.values();
    // turned as drawn: its atoms' points onto the drawing's (the model's y up, the drawing's down), then tilted 25°
    const atoms = item.atoms.map((id) => doc.atoms.get(id));
    const centred = (points) => {
      const m = [0, 1, 2].map((k) => points.reduce((sum, q) => sum + q[k], 0) / points.length);
      return points.map((q) => q.map((v, k) => v - m[k]));
    };
    const fit = bestRotation(centred(item.model.points.slice(0, atoms.length)), centred(atoms.map((a) => [a.x, -a.y, 0])));
    const [ay, ax] = TURN.map((d) => (d * Math.PI) / 180);
    const tilt = [[1, 0, 0], [0, Math.cos(ax), -Math.sin(ax)], [0, Math.sin(ax), Math.cos(ax)]];
    const spin = [[Math.cos(ay), 0, Math.sin(ay)], [0, 1, 0], [-Math.sin(ay), 0, Math.cos(ay)]];
    const times = (p, q) => p.map((row) => [0, 1, 2].map((j) => row.reduce((sum, v, k) => sum + v * q[k][j], 0)));
    if (FIT) item.rotation = times(tilt, times(spin, fit));
    // (beside its molecule again, as Put on canvas puts it)
    const right = Math.max(...atoms.map((x) => x.x));
    const middle = (Math.min(...atoms.map((x) => x.y)) + Math.max(...atoms.map((x) => x.y))) / 2;
    let box = modelBox(item);
    Object.assign(item, { x: item.x + right + 1.5 - box.x1, y: item.y + middle - (box.y1 + box.y2) / 2 });
    box = modelBox(item);
    ed.touched();
    // the second row: the molecule and its model copied under it
    const top = Math.min(box.y1, ...atoms.map((x) => x.y - 0.5));
    const bottom = Math.max(box.y2, ...atoms.map((x) => x.y + 0.5));
    const dy = bottom - top + 0.6;
    const fresh = copyObjects(doc, [...doc.atoms.keys(), ...doc.bonds.keys(), item.id], 0, dy);
    const ids = new Set(fresh);
    const mine = [...doc.atoms.values()].filter((x) => ids.has(x.id));
    const bonds = [...doc.bonds.values()].filter((b) => ids.has(b.a) && ids.has(b.b));
    const near = (id) => bonds.filter((b) => b.a === id || b.b === id).map((b) => (b.a === id ? b.b : b.a));
    const element = (id) => doc.atoms.get(id).el;
    const mark = (members, look) => {
      for (const id of members) Object.assign(doc.atoms.get(id), look);
      for (const b of bonds) if (members.includes(b.a) && members.includes(b.b)) Object.assign(b, look);
    };
    // the benzene ring: filled, hatched
    const inRing = (id) => {
      const walk = (path) => {
        if (path.length === 6) return near(path.at(-1)).includes(path[0]) ? path : null;
        for (const next of near(path.at(-1))) if (!path.includes(next)) { const found = walk([...path, next]); if (found) return found; }
        return null;
      };
      return walk([id]);
    };
    const ring = mine.map((x) => inRing(x.id)).find(Boolean);
    addFill(doc, ring, RING);
    // the catechol's two OH and the N-methylamine (its N and CH3) highlighted, the β-OH coloured
    const outside = (x) => !ring.includes(x.id);
    const catechol = mine.filter((x) => x.el === 'O' && near(x.id).length === 1 && ring.includes(near(x.id)[0]));
    mark(catechol.map((x) => x.id), { highlight: PINK });
    const nitrogen = mine.find((x) => x.el === 'N');
    const methyl = near(nitrogen.id).find((c) => near(c).length === 1);
    mark([nitrogen.id, methyl], { highlight: ORANGE });
    const hydroxyl = mine.find((x) => x.el === 'O' && outside(x) && !ring.includes(near(x.id)[0]));
    mark([hydroxyl.id], { color: GREEN });
    for (const b of bonds) if ([b.a, b.b].includes(hydroxyl.id)) b.color = GREEN;
    // the legend, beside the lower model
    const lower = modelBox(doc.models.get(fresh.find((id) => doc.models.has(id))));
    const x = lower.x2 + 1.2;
    const y0 = (lower.y1 + lower.y2) / 2 - 1.2;
    [['benzene ring', { highlight: RING }], ['catechol OH groups', { highlight: PINK }], ['N-methylamine', { highlight: ORANGE }],
      ['β-OH', { color: GREEN }]].forEach(([words, look], k) => addText(doc, x, y0 + k * 0.9, words, look));
    ed.selection.clear();
    ed.touched();
    return olomolTest.ket();
  }, { ORANGE, RING: 'hatch:#64a8ea', PINK, GREEN: '#008800', FIT: process.env.FIT !== '0', TURN: (process.env.TURN ?? '20,-20').split(',').map(Number) });
}

// --- Boc-Phe-OMe as it was, and beside it the same drawn out (Draw out; Abbreviate takes it back) ---
async function abbreviationsExample() {
  // (the abbreviated molecule and its text only: the leftmost, as made by hand, a copy drawn out made again here)
  const file = await kept('abbreviations');
  const x = new Map(file.atoms.map((a) => [a.id, a.x]));
  const [left] = moleculesOf(file).sort((p, q) => Math.min(...[...p].map((id) => x.get(id))) - Math.min(...[...q].map((id) => x.get(id))));
  await load(keepOnly(file, left));
  return inPage(async () => {
    const { copyObjects } = await import('/src/model/doc.js');
    const { drawOutAbbreviations } = await import('/src/editor/abbreviate.js');
    const ed = olomol;
    const { doc } = ed;
    const atoms = [...doc.atoms.values()];
    const width = Math.max(...atoms.map((a) => a.x)) - Math.min(...atoms.map((a) => a.x));
    const fresh = copyObjects(doc, [...doc.atoms.keys(), ...doc.bonds.keys()], width + 9.5, 0);
    // (the copy without the text typed under the original: Boc-Phe-OMe is the name it was given, not one olomol
    // works out for the drawn-out molecule)
    for (const id of fresh) if (doc.texts.get(id)?.anchor != null) doc.texts.delete(id);
    const groups = fresh.filter((id) => doc.atoms.get(id)?.alias);
    await drawOutAbbreviations(ed, groups);
    const all = [...doc.atoms.values()];
    const [left, right] = [Math.max(...atoms.map((a) => a.x)), Math.min(...all.filter((a) => !atoms.includes(a)).map((a) => a.x))];
    await centredText((left + right) / 2, (Math.min(...atoms.map((a) => a.y)) + Math.max(...atoms.map((a) => a.y))) / 2, 'Draw out ⇄ Abbreviate');
    ed.selection.clear();
    ed.touched();
    return olomolTest.ket();
  });
}

// --- the conformations (empty-examples.mjs) laid out again: butane in a row, each Newman projection with its sawhorse
// beside it, an equals sign between (the same conformer drawn another way): sawhorse = anti ⇌ gauche = sawhorse; the
// chairs of methylcyclohexane in a row under it. The sawhorses by the sawhorse tool on a copy of each Newman
// projection's middle, the gauche one's back carbon then turned a third in its panel (the tool draws it anti) ---
const screen = ([x, y]) => inPage(([x, y]) => [x * olomol.view.scale + olomol.view.tx, y * olomol.view.scale + olomol.view.ty], [x, y]);
async function conformationsExample() {
  // (as empty-examples.mjs made them: a sawhorse and an equals sign put here before taken away)
  const file = await kept('conformations');
  const sawhorse = new Set(file.bonds.filter((b) => b.sawhorse).flatMap((b) => b.atoms));
  const only = keepOnly(file, new Set(moleculesOf(file).filter((m) => ![...m].some((id) => sawhorse.has(id))).flatMap((m) => [...m])));
  // (an equals sign: 'equals' in the file, 'same' in the drawing; a run on this script's own output takes its two away)
  only.reactionArrows = (only.reactionArrows ?? []).filter((a) => !['same', 'equals'].includes(a.kind ?? a.type));
  await load(only);
  // copies of the two Newman projections, out of the way; their middles
  const middles = await inPage(async () => {
    const { isEndOn } = await import('/src/chem/newman.js');
    const { copyObjects } = await import('/src/model/doc.js');
    const { fragments } = await import('/src/model/graph.js');
    const ed = olomol;
    const { doc } = ed;
    const endOn = [...doc.bonds.values()].filter((b) => isEndOn(doc, b)).sort((p, q) => doc.atoms.get(p.a).x - doc.atoms.get(q.a).x);
    const out = endOn.map((bond) => {
      const members = fragments(doc).find((m) => m.includes(bond.a));
      const ids = [...members, ...[...doc.bonds.values()].filter((b) => members.includes(b.a)).map((b) => b.id)];
      const fresh = copyObjects(doc, ids, 0, 6);
      const copy = fresh.map((id) => doc.bonds.get(id)).find((b) => b && isEndOn(doc, b));
      const a = doc.atoms.get(copy.a);
      return [a.x, a.y];
    });
    ed.touched();
    ed.fit(window.innerWidth, window.innerHeight);
    return out;
  });
  const sawhorses = () => inPage(() => [...olomol.doc.bonds.values()].filter((b) => b.sawhorse).length);
  for (const at of middles) {
    if (!(await page.getByTestId('sawhorse').isVisible().catch(() => false))) await page.getByTestId('projections').click({ button: 'right' });
    await page.getByTestId('sawhorse').click();
    const [x, y] = await screen(at);
    const before = await sawhorses();
    await page.mouse.move(x - 10, y - 10);
    await page.mouse.click(x, y);
    // (the sawhorse drawn and settled: not a fixed wait)
    await page.waitForFunction((n) => !olomol.animation && [...olomol.doc.bonds.values()].filter((b) => b.sawhorse).length > n, before, { timeout: 30_000 });
  }
  // the gauche one (the right one): its back carbon turned a third, from its panel
  await inPage(async () => {
    const { sawhorseOf } = await import('/src/chem/toSawhorse.js');
    const { fragments } = await import('/src/model/graph.js');
    const ed = olomol;
    ed.setTool({ name: 'select' });
    const { doc } = ed;
    const saws = [...doc.bonds.values()].filter((b) => sawhorseOf(doc, b)).sort((p, q) => doc.atoms.get(p.a).x - doc.atoms.get(q.a).x);
    const members = fragments(doc).find((m) => m.includes(saws.at(-1).a));
    ed.select([...members, ...[...doc.bonds.values()].filter((b) => members.includes(b.a)).map((b) => b.id)]);
  });
  const turnedBefore = await inPage(() => JSON.stringify([...olomol.doc.bonds.values()].filter((b) => b.sawhorse).map((b) => b.sawhorse.turn)));
  await page.getByTestId('sawhorse-left').click();
  await page.waitForFunction((was) => !olomol.animation && JSON.stringify([...olomol.doc.bonds.values()].filter((b) => b.sawhorse).map((b) => b.sawhorse.turn)) !== was, turnedBefore, { timeout: 30_000 });
  return inPage(async () => {
    const { isEndOn } = await import('/src/chem/newman.js');
    const { sawhorseOf } = await import('/src/chem/toSawhorse.js');
    const { fragments } = await import('/src/model/graph.js');
    const { addArrow } = await import('/src/model/doc.js');
    const ed = olomol;
    const { doc } = ed;
    ed.selection.clear();
    const molecules = fragments(doc).map((m) => m.map((id) => doc.atoms.get(id)));
    const byX = (list) => list.sort((p, q) => Math.min(...p.map((a) => a.x)) - Math.min(...q.map((a) => a.x)));
    const has = (m, test) => [...doc.bonds.values()].some((b) => m.some((a) => a.id === b.a) && test(b));
    const newmans = byX(molecules.filter((m) => has(m, (b) => isEndOn(doc, b))));
    const saws = byX(molecules.filter((m) => has(m, (b) => sawhorseOf(doc, b))));
    const chairs = byX(molecules.filter((m) => !newmans.includes(m) && !saws.includes(m) && m.length > 3));
    // (butane's arrow above the chairs', in empty-examples.mjs's drawing and in this script's own: by height, not by
    // x, where the chairs' arrow, in the middle of the row under, can come first)
    const arrows = [...doc.arrows.values()].sort((p, q) => Math.min(p.y1, p.y2) - Math.min(q.y1, q.y2) || Math.min(p.x1, p.x2) - Math.min(q.x1, q.x2));
    const [between, chairArrow] = arrows;
    // (a molecule's box, with room for its labels)
    const box = (m) => ({ x1: Math.min(...m.map((a) => a.x)) - 0.6, x2: Math.max(...m.map((a) => a.x)) + 0.6, y1: Math.min(...m.map((a) => a.y)), y2: Math.max(...m.map((a) => a.y)) });
    const put = (m, x, y) => {
      const b = box(m);
      for (const a of m) [a.x, a.y] = [a.x + x - b.x1, a.y + y - (b.y1 + b.y2) / 2];
      return box(m).x2;
    };
    const arrowAt = (arrow, x, y, length) => Object.assign(arrow, { x1: x, y1: y, x2: x + length, y2: y });
    const GAP = 0.5;
    // butane: sawhorse = Newman (anti) ⇌ Newman = sawhorse (gauche)
    let x = 0;
    x = put(saws[0], x, 0) + GAP;
    addArrow(doc, x, 0, x + 1.2, 0, 'same');
    x = put(newmans[0], x + 1.2 + GAP, 0) + GAP;
    arrowAt(between, x, 0, 2.6);
    x = put(newmans[1], x + 2.6 + GAP, 0) + GAP;
    addArrow(doc, x, 0, x + 1.2, 0, 'same');
    const end = put(saws[1], x + 1.2 + GAP, 0);
    // the chairs: a row under it, in the middle
    const width = (m) => box(m).x2 - box(m).x1;
    const row = width(chairs[0]) + GAP + 2.6 + GAP + width(chairs[1]);
    let y = 4.6;
    x = (end - row) / 2;
    x = put(chairs[0], x, y) + GAP;
    arrowAt(chairArrow, x, y, 2.6);
    put(chairs[1], x + 2.6 + GAP, y);
    ed.touched();
    return olomolTest.ket();
  });
}

// --- texts: the Chapman cycle of stratospheric ozone written in texts (formulas, charges and radicals, Greek letters,
// colour), the light and the third body on the arrows, a note in bold and italic ---
async function textsExample() {
  await inPage(() => olomol.setDoc({ atoms: new Map(), bonds: new Map(), arrows: new Map(), pluses: new Map(), texts: new Map(), curves: new Map(), nextId: 1 }));
  return inPage(async () => {
    const { addArrow, addPlus, addText } = await import('/src/model/doc.js');
    const ed = olomol;
    const { doc } = ed;
    const LIGHT = '#7a00b0'; // purple: hν
    const RADICAL = '#d40000'; // red: O•
    const HEAT = '#0044cc'; // blue: ΔH°
    // a text put at x on the line y (its baseline), measured as drawn: where it ends
    const write = (x, y, words, extra = {}) => {
      const text = addText(doc, x, y, words, extra);
      ed.touched();
      ed.select([text.id]);
      const [box] = olomolTest.itemBoxes();
      ed.selection.clear();
      return box.maxX;
    };
    // one line of a reaction: texts, '+' and arrows ({ above, below, colours }) one after another
    const line = (y, parts) => {
      const before = new Set([...doc.texts.keys(), ...doc.pluses.keys(), ...doc.arrows.keys()]);
      let x = 0;
      for (const part of parts) {
        if (part === '+') {
          addPlus(doc, x + 0.45, y - 0.25);
          x += 0.9;
        } else if (typeof part === 'object' && part.arrow) {
          const arrow = addArrow(doc, x + 0.3, y - 0.25, x + 3.1, y - 0.25, 'forward');
          if (part.above) addText(doc, 0, 0, part.above[0], { arrow: arrow.id, color: part.above[1] ?? null });
          if (part.below) addText(doc, 0, 0, part.below[0], { arrow: arrow.id, slot: 'below', color: part.below[1] ?? null });
          x += 3.4;
        } else if (typeof part === 'object') {
          x = write(x + (part.gap ?? 0), y, part.text, { color: part.color ?? null }) + 0.1;
        } else {
          x = write(x, y, part) + 0.1;
        }
      }
      return [...doc.texts.keys(), ...doc.pluses.keys(), ...doc.arrows.keys()].filter((id) => !before.has(id));
    };
    const radical = { text: 'O^{•}', color: RADICAL };
    const lines = [];
    lines.push(line(0, ['O_{2}', { arrow: true, above: ['~{h}ν', LIGHT], below: ['λ < 242 nm'] }, { text: '2 O^{•}', color: RADICAL }]));
    lines.push(line(2.4, [radical, '+', 'O_{2}', { arrow: true, above: ['M'] }, 'O_{3}', { gap: 1.2, text: 'ΔH° = −106 kJ/mol', color: HEAT }]));
    lines.push(line(4.8, ['O_{3}', { arrow: true, above: ['~{h}ν', LIGHT], below: ['λ < 320 nm'] }, 'O_{2}', '+', radical]));
    // (the arrows one under another: each line moved on as far as its arrow is short of the furthest one)
    const arrowOf = (ids) => doc.arrows.get(ids.find((id) => doc.arrows.has(id)));
    const furthest = Math.max(...lines.map((ids) => arrowOf(ids).x1));
    for (const ids of lines) {
      const dx = furthest - arrowOf(ids).x1;
      for (const id of ids) {
        const thing = doc.texts.get(id) ?? doc.pluses.get(id) ?? doc.arrows.get(id);
        if (thing.x1 !== undefined) Object.assign(thing, { x1: thing.x1 + dx, x2: thing.x2 + dx });
        else thing.x += dx;
      }
    }
    const note = doc.texts.get(addText(doc, 0, 6.8, '*{Chapman cycle:} ~{ozone takes up the Sun’s UV-B and UV-C in the stratosphere}').id);
    ed.touched();
    // (the equations centred over the note)
    // (each measured on its own: texts selected together are measured as one block)
    const middle = (ids) => {
      const boxes = ids.map((id) => {
        ed.select([id]);
        const [box] = olomolTest.itemBoxes();
        ed.selection.clear();
        return box;
      });
      return (Math.min(...boxes.map((box) => box.minX)) + Math.max(...boxes.map((box) => box.maxX))) / 2;
    };
    const all = lines.flat();
    const dx = middle([note.id]) - middle(all);
    for (const id of all) {
      const thing = doc.texts.get(id) ?? doc.pluses.get(id) ?? doc.arrows.get(id);
      if (thing.x1 !== undefined) Object.assign(thing, { x1: thing.x1 + dx, x2: thing.x2 + dx });
      else thing.x += dx;
    }
    ed.touched();
    return olomolTest.ket();
  });
}

// --- a peptide from its sequence: Met-enkephalin by its three-letter codes (Enter), and by its one-letter ones as
// it is at pH 7 (the row after) ---
async function peptideExample() {
  await inPage(() => olomol.setDoc({ atoms: new Map(), bonds: new Map(), arrows: new Map(), pluses: new Map(), texts: new Map(), curves: new Map(), nextId: 1 }));
  const field = page.getByTestId('from-name-field');
  const draw = async (text, at, ph7) => {
    await page.mouse.move(700, 120);
    await field.focus();
    await field.fill(text);
    await page.waitForTimeout(800);
    if (ph7) await page.getByTestId('draw-peptide-ph7').click();
    else await page.keyboard.press('Enter');
    await page.waitForFunction(() => olomol.tool.name === 'place', null, { timeout: 20_000 });
    await page.mouse.click(...at);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  };
  await draw('Tyr-Gly-Gly-Phe-Met', [700, 250], false);
  await draw('YGGFM', [700, 600], true);
  return inPage(async () => {
    const { fragments } = await import('/src/model/graph.js');
    const ed = olomol;
    const { doc } = ed;
    // the second one under the first, their left ends lined up, a caption under each
    const [first, second] = fragments(doc).filter((m) => m.length > 5).map((m) => m.map((id) => doc.atoms.get(id))).sort((p, q) => p[0].y - q[0].y);
    const box = (atoms) => ({ x1: Math.min(...atoms.map((a) => a.x)), x2: Math.max(...atoms.map((a) => a.x)), y1: Math.min(...atoms.map((a) => a.y)), y2: Math.max(...atoms.map((a) => a.y)) });
    const [b1, b2] = [box(first), box(second)];
    for (const a of second) {
      a.x += b1.x1 - b2.x1;
      a.y += b1.y2 + 3.2 - b2.y1;
    }
    ed.touched();
    const [c1, c2] = [box(first), box(second)];
    await centredText((c1.x1 + c1.x2) / 2, c1.y2 + 1.3, 'Tyr-Gly-Gly-Phe-Met');
    await centredText((c2.x1 + c2.x2) / 2, c2.y2 + 1.3, 'YGGFM · pH 7');
    ed.setTool({ name: 'select' });
    ed.selection.clear();
    ed.touched();
    return olomolTest.ket();
  });
}

const EXAMPLES = { texts: textsExample, peptide: peptideExample, 'carbonic-anhydrase': cycleExample, 'model-colours': modelColours, abbreviations: abbreviationsExample, conformations: conformationsExample };
for (const [name, make] of Object.entries(EXAMPLES)) {
  if (only && !only.includes(name)) continue;
  const text = await make();
  writeFileSync(new URL(`../src/ui/examples/${name}.olom`, import.meta.url), text);
  if (previews) writeFileSync(`${previews}/${name}.svg`, await inPage(() => olomolTest.svg()));
  console.log(name);
}
await browser.close();
