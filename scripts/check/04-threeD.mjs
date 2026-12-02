// The browser check: Turn in 3D: views, wedges kept or warned about, complexes, Fischer projections, the stick model, C60.
// Run alone: npm run check -- --only threeD [url]

import { readFileSync } from 'node:fs';
import {
  check, clear, dragBetween, drawnSmiles, layoutDone, page, paste, state,
} from './harness.mjs';
// (its parts, in the order run:)
//   turning a molecule in 3D by hand: what the panel shows goes onto the canvas, the molecule kept
//   the 3D layout: [Fe(CN)6]4- drawn flat with dative bonds becomes an octahedron
//   Turn in 3D: a sulfoxide gets its wedge; a view that would change the molecule warns, and can be used
//   Fischer projections turn in 3D without a false warning
//   a 3D model on the canvas: put there from Turn in 3D, shown another way from the panel, out of date when its
//   molecule changes, Update; in a picture, in an .olom file, turned again in Turn in 3D
//   a 3D model with the rest of the drawing: grouped (Ctrl+G), aligned, flipped, turned with the handle, in the
//   Objects panel; the group in a picture and an .olom file
//   the stick model in Turn in 3D: the model as it is (hydrogens too), turned as the drawing, never put onto the canvas
//   the stick model with labels: Ph3P=O with its Ph as labels, drawn out (P, O, 18 C, 15 H) or each one ball named Ph
//   C60: RDKit gives up in seconds and OpenChemLib builds it
//   Help's SN2 transition state in Turn in 3D: built by UFF, every hydrogen in its stick model; its drawing turns
//   as seen (a partial bond foreshortened), not redrawn as the textbook's each time
export default async function run() {
  // --- turning a molecule in 3D by hand: what the panel shows goes onto the canvas, the molecule kept ---
  for (const [name, smiles] of [['menthol', 'CC(C)[C@@H]1CC[C@@H](C)C[C@H]1O'], ['adamantane', 'C1C2CC3CC1CC(C2)C3']]) {
    await clear();
    await paste(smiles);
    const drawnBefore = await drawnSmiles();
    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    const stageBox = await page.getByTestId('turn3d-stage').boundingBox();
    const shown = async () => page.getByTestId('turn3d-stage').evaluate((svg) => svg.innerHTML.length);
    const first = await shown();
    await page.mouse.move(stageBox.x + stageBox.width / 2, stageBox.y + stageBox.height / 2);
    await page.mouse.down();
    for (let k = 1; k <= 12; k++) await page.mouse.move(stageBox.x + stageBox.width / 2 + k * 6, stageBox.y + stageBox.height / 2 + k * 3);
    await page.mouse.up();
    await page.waitForTimeout(150);
    const panel = await page.getByTestId('turn3d-stage').evaluate((svg) => svg.querySelector('g').innerHTML);
    // a view along a stereocentre's C–H can't say its R/S with wedges: turned a little further, as the panel asks
    for (let k = 0; k < 12 && await page.getByTestId('turn3d-warning').count(); k++) await page.getByTestId('turn3d-stage').press('ArrowLeft');
    const usable = !(await page.getByTestId('turn3d-warning').count());
    if (usable) await page.getByTestId('turn3d-use').click();
    await page.waitForTimeout(200);
    const onCanvas = await state(() => ({
      z: [...olomol.doc.bonds.values()].filter((b) => typeof b.z === 'number').length,
      bonds: olomol.doc.bonds.size,
      broken: [...olomol.scene.bonds.values()].filter((b) => b.shapes.lines.length > 1 && b.bond.order === 1 && !b.bond.stereo).length,
    }));
    const fine = first > 0 && panel !== '' && usable && (await drawnSmiles()) === drawnBefore && onCanvas.z === onCanvas.bonds;
    check(fine && (name !== 'adamantane' || onCanvas.broken > 0),
      `turn in 3D, ${name}: drawn as it turns, the view used keeps the molecule (${await drawnSmiles()}), every bond with its depth${name === 'adamantane' ? `, ${onCanvas.broken} broken where it passes behind another` : ''}`);
    await page.keyboard.press('Control+z');
  }

  // --- the 3D layout: [Fe(CN)6]4- drawn flat with dative bonds becomes an octahedron ---
  await clear();
  await state(() => {
    const { addAtom, addBond } = window.olomolTest;
    olomol.change((doc) => {
      const fe = addAtom(doc, 0, 0, 'Fe', { charge: 0 });
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        const c = addAtom(doc, 1.2 * Math.cos(a), 1.2 * Math.sin(a), 'C', { charge: -1 });
        const n = addAtom(doc, 2.2 * Math.cos(a), 2.2 * Math.sin(a), 'N');
        addBond(doc, c.id, n.id, 3);
        addBond(doc, c.id, fe.id, 1, { kind: 'dative' });
      }
    });
    olomol.selectAll();
    olomol.setDebug(true);
  });
  await page.getByTestId('relayout').click();
  // (every drawing in: cards still coming move the others; its own card, not "another view")
  await layoutDone();
  const threeDCard = page.locator('[data-testid="layout-card"]').filter({ has: page.locator('.caption', { hasText: /^3D, projected( = |$)/ }) }).first();
  await threeDCard.click({ timeout: 10_000 }).catch(() => {});
  const octahedron = await state(() => {
    const atoms = [...olomol.doc.atoms.values()];
    const fe = atoms.find((a) => a.el === 'Fe');
    const ns = atoms.filter((a) => a.el === 'N');
    const apart = ns.every((p, i) => ns.slice(i + 1).every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 0.5));
    // two N straight above and below the Fe: the axis of the octahedron
    const axial = ns.filter((n) => Math.abs(n.x - fe.x) < 0.2).length;
    return { apart, axial };
  });
  check(octahedron.apart && octahedron.axial === 2, `Re-layout, 3D: [Fe(CN)6]4- drawn as an octahedron, axial ligands up and down (${JSON.stringify(octahedron)})`);
  await page.screenshot({ path: 'test-output/octahedron.png' });
  await state(() => olomol.setDebug(false));

  // --- Turn in 3D: a sulfoxide gets its wedge; a view that would change the molecule warns, and can be used ---
  {
    await clear();
    await paste('C[S@](=O)CC');
    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    const before = await drawnSmiles();
    let good = 0;
    for (let k = 0; k < 24; k++) {
      await page.getByTestId('turn3d-stage').press('ArrowLeft');
      if (k % 3 === 2) await page.getByTestId('turn3d-stage').press('ArrowUp');
      good += (await page.getByTestId('turn3d-warning').count()) ? 0 : 1;
    }
    for (let k = 0; k < 12 && await page.getByTestId('turn3d-warning').count(); k++) await page.getByTestId('turn3d-stage').press('ArrowLeft');
    await page.getByTestId('turn3d-use').click();
    await page.waitForTimeout(200);
    check(good >= 12 && (await drawnSmiles()) === before, `a sulfoxide in Turn in 3D: most views say its R/S (${good} of 24), and it stays itself`);
    await clear();
    await paste('Cl[Pt]1(Cl)N[C@@H]2CCCC[C@H]2N1');
    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(200);
    const warned = await page.getByTestId('turn3d-warning').count();
    const label = await page.getByTestId('turn3d-use').textContent();
    const enabled = await page.getByTestId('turn3d-use').isEnabled();
    await page.getByTestId('turn3d-use').click();
    await page.waitForTimeout(200);
    const said = await state(() => olomol.notice?.text ?? '');
    check(warned === 0 && enabled && label === 'Use this view Space' && said.includes('New drawing applied'), `a complex keeps its ligands' R/S in Turn in 3D (warnings ${warned}, "${label}", then "${said}")`);
  }

  // --- Fischer projections turn in 3D without a false warning ---
  {
    await clear();
    await state(() => olomol.setTool({ name: 'select' }));
    await page.keyboard.press('Shift+T');
    await page.getByTestId('template-search').fill('D-Glucose, Fischer');
    await page.getByTestId('template').first().click();
    await page.mouse.click(640, 400);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    let bad = 0;
    for (let k = 0; k < 16; k++) {
      await page.getByTestId('turn3d-stage').press('ArrowLeft');
      if (k % 4 === 3) await page.getByTestId('turn3d-stage').press('ArrowUp');
      bad += (await page.getByTestId('turn3d-warning').count()) ? 1 : 0;
    }
    await page.keyboard.press('Escape');
    check(bad <= 8, `D-glucose in Fischer projection in Turn in 3D: few false warnings (${bad} of 16 views)`);
  }

  // --- the stick model in Turn in 3D: the model as it is (hydrogens too), turned as the drawing, never put onto the canvas ---
  {
    await clear();
    await paste('BrC1CCCCC1');
    const before = await drawnSmiles();
    const coordinates = await state(() => JSON.stringify([...olomol.doc.atoms.values()].map((a) => [a.x, a.y])));
    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    await page.getByTestId('turn3d-stage').press('ArrowUp');
    await page.getByTestId('turn3d-sticks').click();
    await page.waitForTimeout(200);
    // bromocyclohexane: 7 heavy atoms and 11 hydrogens, as balls; 18 bonds, as two halves each
    const balls = await page.getByTestId('turn3d-stage').locator('circle[fill^="url(#ball"]').count();
    // H: the eleven hydrogens the model added small and near their carbons (every ball still there), its button on;
    // again: none of them (the seven heavy atoms); again: as they were
    const radii = () => page.getByTestId('turn3d-stage').locator('circle[fill^="url(#ball"]').evaluateAll((cs) => cs.map((c) => Number(c.getAttribute('r'))).sort((p, q) => p - q));
    const fullSize = await radii();
    await page.getByTestId('turn3d-stage').press('h');
    const smallSize = await radii();
    const pressed = await page.getByTestId('turn3d-small-h').getAttribute('aria-pressed');
    await page.getByTestId('turn3d-stage').press('h');
    const none = (await radii()).length;
    await page.getByTestId('turn3d-stage').press('h');
    const again = await radii();
    const shrunk = smallSize.filter((r) => r < 0.6 * fullSize[0]).length;
    check(smallSize.length === fullSize.length && shrunk === 11 && pressed === 'true' && none === 7 && JSON.stringify(again) === JSON.stringify(fullSize),
      `the stick model's small hydrogens (H): ${shrunk} of 11 added hydrogens small, every ball still there (${smallSize.length}), the button on (${pressed}); H again: none (${none} balls of 7); again: as they were (${JSON.stringify(again) === JSON.stringify(fullSize)})`);
    // (with it, no "Use this view": "Save picture" instead, a PNG named after the drawing)
    const disabled = (await page.getByTestId('turn3d-use').count()) === 0 && (await page.getByTestId('turn3d-save').count()) === 1;
    const saved = page.waitForEvent('download');
    await page.getByTestId('turn3d-save').click();
    await page.getByTestId('save-name').click();
    const picture = await saved;
    const pictureName = picture.suggestedFilename();
    const pictureSize = readFileSync(await picture.path()).length;
    await page.getByTestId('turn3d-stage').press('ArrowLeft');
    await page.getByTestId('turn3d-sticks').click();
    await page.waitForTimeout(200);
    const usable = await page.getByTestId('turn3d-use').isEnabled();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const kept = (await state(() => JSON.stringify([...olomol.doc.atoms.values()].map((a) => [a.x, a.y])))) === coordinates;
    check(balls === 18 && disabled && usable && kept && (await drawnSmiles()) === before && /-3d\.png$/.test(pictureName) && pictureSize > 2000,
      `the stick model in Turn in 3D: every atom (${balls} of 18), "Use this view" off with it (${disabled}) and on again without (${usable}), saved as ${pictureName} (${pictureSize} bytes), Esc keeps the drawing (${kept})`);
  }

  // --- the stick model with labels: Ph3P=O with its Ph as labels, drawn out (P, O, 18 C, 15 H) or each one ball named Ph ---
  {
    await clear();
    await state(() => olomol.change((doc) => {
      const T = window.olomolTest;
      const p = T.addAtom(doc, 0, 0, 'P');
      T.addBond(doc, p.id, T.addAtom(doc, 0, -1, 'O').id, 2);
      for (const [x, y] of [[-0.9, 0.5], [0.9, 0.5], [0, 1]]) T.addBond(doc, p.id, T.addAtom(doc, x, y, '*', { alias: 'Ph' }).id);
    }));
    await state(() => {
      try { sessionStorage.removeItem('olomol-3d-look'); } catch { /* none */ }
      olomol.selectAll();
    });
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    await page.getByTestId('turn3d-stage').press('s');
    await page.waitForTimeout(200);
    const out = await page.getByTestId('turn3d-stage').locator('circle[fill^="url(#ball"]').count();
    const legend = await page.getByTestId('turn3d-legend').textContent().catch(() => '');
    await page.getByTestId('turn3d-as-balls').click();
    await page.waitForTimeout(200);
    const short = await page.getByTestId('turn3d-stage').locator('circle[fill^="url(#ball"]').count();
    const named = await page.getByTestId('turn3d-stage').locator('text').allTextContents();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    await page.getByTestId('turn3d-stage').press('s');
    await page.waitForTimeout(200);
    const still = await page.getByTestId('turn3d-stage').locator('circle[fill^="url(#ball"]').count();
    await page.keyboard.press('Escape');
    check(out === 35 && legend.includes('Ph') && short === 5 && named.join() === 'Ph,Ph,Ph' && still === 5,
      `the stick model with labels: Ph3P=O drawn out (${out} balls of 35, legend "${legend}"), as shorthands (${short} of 5: ${named.join(', ')}), and so again in the next window (${still})`);

    // a metal complex with labels: ZnTPP with its phenyls written Ph, built by UFF drawn out (before: each Ph a
    // methyl, its stand-in); G for shorthands and back
    await clear();
    await paste('c1ccc(cc1)C2=C3C=CC4=N3[Zn]56N7C(=C(C8=CC=C(N85)C(=C9C=CC2=N96)c%10ccccc%10)c%11ccccc%11)C=CC7=C4c%12ccccc%12');
    const phenyls = await state(() => {
      const near = (id) => [...olomol.doc.bonds.values()].filter((b) => b.a === id || b.b === id).map((b) => (b.a === id ? b.b : b.a));
      // (the CH carbons with two carbons round them, five to a ring, and the ring's sixth)
      const ch = [...olomol.doc.atoms.values()].filter((a) => a.el === 'C' && near(a.id).length === 2 && near(a.id).every((n) => olomol.doc.atoms.get(n).el === 'C'));
      const rings = [];
      const left = new Set(ch.map((a) => a.id));
      for (const a of ch) {
        if (!left.has(a.id)) continue;
        const ring = [a.id];
        for (let k = 0; k < ring.length; k++) for (const n of near(ring[k])) if (left.has(n) && !ring.includes(n)) ring.push(n);
        if (ring.length !== 5) continue;
        const ipso = near(ring[0]).concat(...ring.map(near)).find((n) => !ring.includes(n) && ring.filter((r) => near(r).includes(n)).length === 2);
        ring.forEach((id) => left.delete(id));
        rings.push([...ring, ipso]);
      }
      return rings;
    });
    for (const ring of phenyls) await state((ids) => window.olomolTest.abbreviate(ids), ring);
    await state(() => {
      try { sessionStorage.removeItem('olomol-3d-look'); } catch { /* none */ }
      olomol.selectAll();
    });
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    // where the window, its stage and the Stick model button are: the same whatever S and G show
    const places = new Set();
    const place = async () => places.add(await state(() => ['.turn3d', '[data-testid=turn3d-stage]', '[data-testid=turn3d-sticks]']
      .map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(','); }).join(' | ')));
    await place();
    await page.getByTestId('turn3d-stage').press('s');
    await page.waitForTimeout(300);
    await place();
    const zntpp = await page.getByTestId('turn3d-stage').locator('circle[fill^="url(#ball"]').count();
    await page.getByTestId('turn3d-stage').press('g');
    await page.waitForTimeout(300);
    await place();
    const zntppShort = await page.getByTestId('turn3d-stage').locator('text').allTextContents();
    await page.getByTestId('turn3d-stage').press('g');
    await page.waitForTimeout(300);
    await place();
    const zntppAgain = await page.getByTestId('turn3d-stage').locator('circle[fill^="url(#ball"]').count();
    await page.getByTestId('turn3d-sticks').click();
    await page.waitForTimeout(300);
    await place();
    await page.keyboard.press('Escape');
    check(phenyls.length === 4 && zntpp === 77 && zntppShort.join() === 'Ph,Ph,Ph,Ph' && zntppAgain === 77,
      `the stick model of a metal complex with labels: ZnTPP's four Ph drawn out (${zntpp} balls of 77), G: shorthands (${zntppShort.join(', ')}), G: drawn out again (${zntppAgain})`);
    check(places.size === 1, `Turn in 3D doesn't move as S, G and a click switch it: the window, the stage and the Stick model button where they were (${[...places].join(' / ')})`);
  }

  // --- C60: RDKit gives up in seconds and OpenChemLib builds it ---
  {
    await clear();
    await paste('c12c3c4c5c2c2c6c7c1c1c8c3c3c9c4c4c%10c5c5c2c2c6c6c%11c7c1c1c7c8c3c3c8c9c4c4c9c%10c5c5c2c2c6c6c%11c1c1c7c3c3c8c4c4c9c5c2c2c6c1c3c42');
    await state(() => olomol.selectAll());
    const started = Date.now();
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 40_000 }).catch(() => {});
    const took = Date.now() - started;
    const built = await page.getByTestId('turn3d-stage').count();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Close' }).first().click({ timeout: 1000 }).catch(() => {});
    check(built === 1 && took < 30_000, `C60 in Turn in 3D: a model after ${Math.round(took / 1000)} s`);
  }

  // --- Help's SN2 transition state in Turn in 3D: built by UFF, every hydrogen in its stick model; its drawing turns
  // as seen (a partial bond foreshortened), not redrawn as the textbook's each time ---
  {
    await clear();
    await paste(readFileSync(new URL('../../src/ui/examples/sn2.olom', import.meta.url), 'utf8'));
    const partial = await state(async () => {
      const { fragments } = await import('/src/model/graph.js');
      const bond = [...olomol.doc.bonds.values()].find((b) => b.kind === 'partial');
      olomol.select(fragments(olomol.doc).find((m) => m.includes(bond.a)));
      return bond.id;
    });
    await page.getByTestId('turn3d').click();
    const stage = page.getByTestId('turn3d-stage');
    await stage.waitFor({ timeout: 60_000 });
    // (the partial bond's drawn length, in the panel's copy, as it turns)
    const length = () => state((id) => {
      const svg = document.querySelector(`[data-testid=turn3d-stage] [data-id="${id}"]`);
      const lines = [...(svg?.querySelectorAll('line') ?? [])].map((l) => [+l.getAttribute('x1'), +l.getAttribute('y1'), +l.getAttribute('x2'), +l.getAttribute('y2')]);
      if (!lines.length) return 0;
      const xs = lines.flatMap(([x1, , x2]) => [x1, x2]);
      const ys = lines.flatMap(([, y1, , y2]) => [y1, y2]);
      return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    }, partial);
    const lengths = [await length()];
    for (let k = 0; k < 8; k++) {
      for (let j = 0; j < 3; j++) await stage.press('ArrowUp');
      lengths.push(await length());
    }
    await page.getByTestId('turn3d-sticks').click();
    await page.waitForTimeout(200);
    const balls = await stage.locator('circle[fill^="url(#ball"]').count();
    await page.keyboard.press('Escape');
    const spread = Math.max(...lengths) / Math.max(1e-6, Math.min(...lengths));
    check(balls === 16 && spread > 1.25, // (the textbook's each time: 1.15 long whichever way, a spread of 1)
      `Help's SN2 transition state in Turn in 3D: its stick model with every hydrogen (${balls} of 16 atoms); a partial bond foreshortened as it turns (${lengths.map((v) => v.toFixed(0)).join(', ')} px)`);
    // turned, and the view used: on the canvas as textbooks draw it, Nu···C···LG straight across
    await page.getByTestId('turn3d').click();
    await stage.waitFor({ timeout: 60_000 });
    for (let j = 0; j < 7; j++) await stage.press('ArrowUp');
    await page.waitForTimeout(300);
    await page.getByTestId('turn3d-use').click();
    await page.waitForTimeout(300);
    const across = await state(() => {
      const partials = [...olomol.doc.bonds.values()].filter((b) => b.kind === 'partial');
      const centre = [partials[0].a, partials[0].b].find((id) => [partials[1].a, partials[1].b].includes(id));
      const ends = partials.map((b) => olomol.doc.atoms.get(b.a === centre ? b.b : b.a));
      const c = olomol.doc.atoms.get(centre);
      const angle = (a) => Math.atan2(a.y - c.y, a.x - c.x);
      const between = Math.abs(((angle(ends[0]) - angle(ends[1])) * 180) / Math.PI);
      return { angle: Math.min(between, 360 - between), lengths: ends.map((a) => Math.hypot(a.x - c.x, a.y - c.y)) };
    });
    // (as seen it would be neither: after this turn about 173°, 1.08 and 1.52 long)
    check(across.angle > 178 && across.lengths.every((l) => Math.abs(l - 1.15) < 0.03), `Help's SN2 transition state turned and its view used: on the canvas straight across, as textbooks draw it (${across.angle.toFixed(0)}°, partial bonds ${across.lengths.map((l) => l.toFixed(2)).join(', ')} long)`);
  }

  // --- a 3D model on the canvas: from Turn in 3D's stick model, beside its molecule; the panel shows it another way
  // (space-filling, its box wider); its molecule changed: a dashed frame, Update builds it again; in a picture and an
  // .olom file; turned in Turn in 3D (Apply keeps the turn) ---
  {
    await clear();
    await state(() => { try { sessionStorage.removeItem('olomol-3d-look'); } catch { /* none */ } });
    await paste('C[C@@H](C(=O)O)N');
    await state(() => olomol.clearSelection());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    await page.getByTestId('turn3d-sticks').click();
    await page.getByTestId('turn3d-put').click();
    await page.waitForTimeout(300);
    const put = await state(() => {
      const [item] = olomol.doc.models.values();
      const atoms = [...olomol.doc.atoms.values()];
      const right = Math.max(...atoms.map((a) => a.x));
      const box = olomol.scene.models.get(item.id).box;
      return { n: olomol.doc.models.size, selected: olomol.selected('models').length, beside: box.x1 > right, elements: item.model.elements.length };
    });
    const section = await page.getByTestId('model-section').count();
    const width = () => state(() => { const b = [...olomol.scene.models.values()][0].box; return b.x2 - b.x1; });
    const before = await width();
    const where = () => state(() => { const [m] = olomol.doc.models.values(); return `${m.x.toFixed(4)},${m.y.toFixed(4)}`; });
    const placeBefore = await where();
    await page.getByTestId('model-section').getByText('Space-filling').click();
    const wider = await width();
    const stays = (await where()) === placeBefore;
    // turned by the panel's left–right slider: smoothly, one undo step (Ctrl+Z after letting go puts it back)
    const turnOf = () => state(() => JSON.stringify([...olomol.doc.models.values()][0].rotation));
    const unturned = await turnOf();
    const slider = await page.getByTestId('model-turn-y').boundingBox();
    await page.mouse.move(slider.x + slider.width / 2, slider.y + slider.height / 2);
    await page.mouse.down();
    for (let k = 1; k <= 8; k++) await page.mouse.move(slider.x + slider.width / 2 + k * 5, slider.y + slider.height / 2);
    await page.mouse.up();
    const slid = (await turnOf()) !== unturned;
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(150);
    const slidBack = (await turnOf()) === unturned;
    await state(() => { const n = [...olomol.doc.atoms.values()].find((a) => a.el === 'N'); olomol.change(() => { n.el = 'O'; }); });
    const frame = await page.locator('[data-testid=stale-model]').count();
    await state(() => olomol.select([...olomol.doc.models.keys()]));
    await page.getByTestId('model-update').click();
    await page.waitForFunction(() => !document.querySelector('[data-testid=stale-model]'), null, { timeout: 60_000 }).catch(() => {});
    const after = await page.locator('[data-testid=stale-model]').count();
    const kept = await state(async () => {
      const svg = await window.olomolTest.svg();
      const { readOlom, writeOlom } = await import('/src/io/olom.js');
      const [a] = olomol.doc.models.values();
      const [b] = readOlom(writeOlom(olomol.doc)).doc.models.values();
      // (a picture of the model alone, as Shift+Ctrl+C copies it: its molecule's highlight on it all the same)
      const { svgOf } = await import('/src/io/files.js');
      const atom = olomol.doc.atoms.get(a.atoms[0]);
      atom.highlight = '#12ab34';
      const alone = svgOf(olomol.doc, olomol.settings, { ids: [a.id] });
      delete atom.highlight;
      return { svg: svg === null ? null : svg.includes('radialGradient'), file: JSON.stringify(a.model) === JSON.stringify(b.model) && b.look.style === 'spacefill', alone: alone.includes('12ab34') };
    });
    // turned in Turn in 3D, the model selected: Apply keeps the turn
    const turnedBefore = await state(() => JSON.stringify([...olomol.doc.models.values()][0].rotation));
    // (an atom highlighted in the drawing: there on the model in Turn in 3D too)
    await state(() => {
      const c = [...olomol.doc.atoms.values()].find((a) => a.el === 'C');
      olomol.change(() => { c.highlight = '#ffd8a8'; });
      olomol.select([...olomol.doc.models.keys()]);
    });
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    const lit = await page.getByTestId('turn3d-stage').evaluate((svg) => svg.innerHTML.includes('#ffd8a8'));
    await page.getByTestId('turn3d-stage').press('ArrowLeft');
    await page.getByTestId('turn3d-apply').click();
    await page.waitForTimeout(200);
    const turned = (await state(() => JSON.stringify([...olomol.doc.models.values()][0].rotation))) !== turnedBefore;
    check(put.n === 1 && put.selected === 1 && put.beside && put.elements === 13 && section === 1 && wider > before + 0.5 && stays && slid && slidBack && frame === 1 && after === 0
      && kept.svg && kept.file && kept.alone && turned && lit,
      `a 3D model on the canvas: put beside alanine (${put.beside}, ${put.elements} atoms of 13), the panel's section (${section}); space-filling wider (${before.toFixed(2)} → ${wider.toFixed(2)}) where it was (${stays}); turned by its slider (${slid}), one Ctrl+Z back (${slidBack}); N made O: out of date (${frame} frame), Update (${after} left); in a picture (${kept.svg}), copied alone with its highlight (${kept.alone}) and an .olom file (${kept.file}); turned in Turn in 3D (${turned}), its highlight there (${lit})`);
  }

  // --- a 3D model with the rest of the drawing: grouped with its molecule (Ctrl+G; Ctrl+click on it picks the
  // group), in the Objects panel with its molecule's formula; lined up (Align left edges: by its balls as drawn);
  // flipped left to right as its molecule is (turned half round in space, about the page's upright: not mirrored);
  // turned with the handle (about the line of sight, as much); the group in a picture and an .olom file ---
  {
    await clear();
    await state(() => { try { sessionStorage.removeItem('olomol-3d-look'); } catch { /* none */ } });
    await paste('CC(O)C(=O)O');
    await state(() => olomol.clearSelection());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    await page.getByTestId('turn3d-sticks').click();
    await page.getByTestId('turn3d-put').click();
    await page.waitForTimeout(300);
    const modelId = await state(() => [...olomol.doc.models.keys()][0]);
    // Align left edges, the molecule and its model: the model's box (its balls) on the molecule's left edge
    const lined = await state(async () => {
      const { align } = await import('/src/arrange/align.js');
      olomol.selectAll();
      align(olomol, 'left');
      const boxes = window.olomolTest.itemBoxes();
      const { modelBox } = await import('/src/render/model3d.js');
      const box = modelBox([...olomol.doc.models.values()][0]);
      return { n: boxes.length, lefts: boxes.map((b) => b.minX), model: box.x1 };
    });
    await page.keyboard.press('Control+z');
    // the Objects panel: a row for the model, with its molecule's formula (before they are grouped: a group's
    // rows folded)
    await state(() => olomol.setSettings({ objectsPanel: true }));
    const row = await page.getByTestId('objects').innerText().catch(() => '');
    await state(() => olomol.setSettings({ objectsPanel: false }));
    // grouped: Ctrl+G with all selected; the group holds the model; picking the group selects it with the molecule
    await state(() => olomol.selectAll());
    await page.keyboard.press('Control+g');
    const grouped = await state(async (id) => {
      const { idsOfGroup } = await import('/src/editor/tools/select.js');
      const [group] = olomol.doc.groups?.values() ?? [];
      return { groups: olomol.doc.groups?.size ?? 0, holds: Boolean(group?.members.includes(id)), picks: Boolean(group && idsOfGroup(olomol, group.id).includes(id)) };
    }, modelId);
    // the group in a picture (an SVG group round the model) and an .olom file (read back: the model in it)
    const filed = await state(async (id) => {
      const { svgOf } = await import('/src/io/files.js');
      const { readOlom, writeOlom } = await import('/src/io/olom.js');
      const picture = svgOf(olomol.doc, olomol.settings, {});
      const inGroup = /<g id="group-\d+"[^>]*>(?:(?!<g id="group-).)*data-id="(\d+)"><g transform/.exec(picture)?.[1] === String(id);
      const back = readOlom(writeOlom(olomol.doc)).doc;
      const [group] = back.groups?.values() ?? [];
      const [model] = back.models.values();
      return { inGroup, file: Boolean(group && model && group.members.includes(model.id)) };
    }, modelId);
    // flipped left to right: mirrored in place about the middle, turned half round about the upright (its x and z
    // turned round, its y as it was), not mirrored (its rotation's determinant still 1)
    const flipped = await state(async (id) => {
      const { flip } = await import('/src/arrange/align.js');
      const model = olomol.doc.models.get(id);
      const before = model.rotation ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      const [x0] = [model.x];
      olomol.selectAll();
      flip(olomol, true);
      const after = olomol.doc.models.get(id).rotation;
      const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      const same = (a, b) => Math.abs(a - b) < 1e-9;
      return {
        half: before[0].every((v, j) => same(after[0][j], -v)) && before[1].every((v, j) => same(after[1][j], v)) && before[2].every((v, j) => same(after[2][j], -v)),
        det: det(after), moved: Math.abs(olomol.doc.models.get(id).x - x0) > 0.5,
        // (its molecule flipped too, its wedges swapped: the same molecule, the model up to date)
        current: !(await import('/src/render/model3d.js')).outOfDate(olomol.doc, olomol.doc.models.get(id)),
      };
    }, modelId);
    // turned with the handle by 90°: the model's rotation turned about the line of sight by as much
    await state(() => olomol.selectAll());
    const handle = await state(async () => {
      const { rotationHandle } = await import('/src/editor/tools.js');
      const h = rotationHandle(olomol);
      const [cx, cy] = h.centre;
      const [px, py] = h.point;
      return { from: h.point, to: [cx - (py - cy), cy + (px - cx)] };
    });
    const spunBefore = await state((id) => olomol.doc.models.get(id).rotation, modelId);
    await dragBetween(handle.from, handle.to);
    const spun = await state(({ id, before }) => {
      const after = olomol.doc.models.get(id).rotation;
      // a quarter turn clockwise on the page: what pointed right (x) points down (−y up), what pointed up points right
      const ok = (row, want) => row.every((v, j) => Math.abs(v - want[j]) < 1e-6);
      return ok(after[0], before[1]) && ok(after[1], before[0].map((v) => -v)) && ok(after[2], before[2]);
    }, { id: modelId, before: spunBefore });
    check(Math.abs(lined.model - Math.min(...lined.lefts)) < 1e-6 && lined.lefts.every((x) => Math.abs(x - lined.lefts[0]) < 1e-6) && lined.n === 2
      && grouped.groups === 1 && grouped.holds && grouped.picks && /3D model/.test(row) && /C₃H₆O₃/.test(row) && filed.inGroup && filed.file
      && flipped.half && Math.abs(flipped.det - 1) < 1e-9 && flipped.moved && flipped.current && spun,
      `a 3D model with the drawing: Align left edges (${lined.n} things, left edges ${lined.lefts.map((x) => x.toFixed(2)).join(', ')}, the model's balls at ${lined.model.toFixed(2)}); grouped with its molecule (${grouped.holds}), the group picks it (${grouped.picks}); in the Objects panel (${JSON.stringify(row.replace(/\s+/g, ' ').slice(0, 80))}); the group in a picture (${filed.inGroup}) and an .olom file (${filed.file}); flipped: turned half round (${flipped.half}, determinant ${flipped.det.toFixed(3)}), moved across (${flipped.moved}), still up to date (${flipped.current}); turned 90° with the handle (${spun})`);
  }
  // --- a drawing from Turn in 3D keeps its shape: Turn in 3D opens on it as drawn (its view used at once: the same
  // drawing), the panel's Turn in 3D… opens on it; a complex drawn from 3D reopened round its metal; a 3D model hides its drawing ---
  {
    await clear();
    await paste('CC(C)Cc1ccc(cc1)[C@@H](C)C(=O)O');
    const before = await drawnSmiles();
    const pos = () => state(() => [...olomol.doc.atoms.values()].map((a) => [a.x, a.y]));
    const apart = (p, q) => Math.max(...p.map((a, k) => Math.hypot(a[0] - q[k][0], a[1] - q[k][1])));
    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    for (let k = 0; k < 4; k++) await page.getByTestId('turn3d-stage').press('ArrowLeft');
    await page.getByTestId('turn3d-stage').press('ArrowUp');
    await page.getByTestId('turn3d-use').click();
    await page.waitForTimeout(300);
    const kept = await state(() => [...olomol.doc.atoms.values()].every((a) => typeof a.z === 'number'));
    const drawn = await pos();
    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    // (its stick model at once: the shape with its hydrogens placed on it, the same each time)
    const sticksAtOnce = await page.getByTestId('turn3d-sticks').count();
    await page.getByTestId('turn3d-sticks').click();
    const picture = await page.getByTestId('turn3d-stage').innerHTML();
    await page.getByTestId('turn3d-sticks').click();
    await page.waitForTimeout(200);
    await page.getByTestId('turn3d-use').click();
    await page.waitForTimeout(300);
    const reopened = apart(drawn, await pos());
    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
    await page.getByTestId('turn3d-sticks').click();
    const again = (await page.getByTestId('turn3d-stage').innerHTML()) === picture;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check(kept && reopened < 0.01 && sticksAtOnce === 1 && again, `a drawing from Turn in 3D keeps its shape (${kept}); Turn in 3D opens on it as drawn (its view used at once: atoms ${reopened.toFixed(3)} from where they were), its stick model there at once (${sticksAtOnce}) and the same each time (${again})`);

    // the molecule's panel: Turn in 3D… (the same as the top bar's), opening on it as drawn
    await state(() => olomol.selectAll());
    const panelButton = await page.getByTestId('molecule-turn3d').count();
    await page.getByTestId('molecule-turn3d').click();
    const openedFromPanel = await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 }).then(() => true, () => false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check(panelButton === 1 && openedFromPanel, `a drawing from 3D: its panel's Turn in 3D… (${panelButton}) opens Turn in 3D (${openedFromPanel})`);
    // a complex drawn from its 3D view (cisplatin, plain bonds to Pt): reopened on its shape, round its Pt; its 3D
    // model (and an XYZ file of it) UFF's, Pt–N and Pt–Cl their own length, not the drawing's longer ones
    {
      const drawingBefore = await state(() => JSON.stringify({ atoms: [...olomol.doc.atoms.entries()], bonds: [...olomol.doc.bonds.entries()] }));
      await clear();
      await paste('N[Pt](N)(Cl)Cl');
      await state(() => olomol.selectAll());
      await page.getByTestId('turn3d').click();
      await page.getByTestId('turn3d-stage').waitFor({ timeout: 60_000 });
      await page.waitForTimeout(500);
      await page.getByTestId('turn3d-use').click();
      await page.waitForTimeout(500);
      const complexKept = await state(async () => {
        const { moleculeView } = await import('/src/layout/viewModel.js');
        const { writeAs } = await import('/src/io/files.js');
        const members = [...olomol.doc.atoms.keys()];
        const view = await moleculeView({ doc: olomol.doc, settings: olomol.settings, selectedAtoms: () => members }, { molecules: [members], partial: false }, () => false, { wait: true });
        const atoms = (await writeAs(olomol.doc, 'xyz')).trim().split('\n').slice(2).map((l) => { const [el, x, y, z] = l.trim().split(/\s+/); return { el, p: [+x, +y, +z] }; });
        const pt = atoms.find((a) => a.el === 'Pt');
        const lengths = atoms.filter((a) => a.el === 'N' || a.el === 'Cl').map((a) => Math.hypot(...a.p.map((v, k) => v - pt.p[k])));
        return { kept: Boolean(view.kept), metal: view.model.metal === null ? null : view.model.metal >= 0, lengths: lengths.map((d) => +d.toFixed(2)) };
      });
      check(complexKept.kept && complexKept.metal && complexKept.lengths.every((d) => d > 1.9 && d < 2.45),
        `cisplatin drawn from 3D: reopened on its shape (${complexKept.kept}), round its Pt (${complexKept.metal}); its XYZ file UFF's (Pt–N, Pt–Cl ${complexKept.lengths.join(', ')} Å)`);
      await state((d) => { const parsed = JSON.parse(d); olomol.setDoc({ atoms: new Map(parsed.atoms), bonds: new Map(parsed.bonds), arrows: new Map(), pluses: new Map(), texts: new Map(), curves: new Map(), nextId: 1 + Math.max(...parsed.atoms.map(([id]) => id), ...parsed.bonds.map(([id]) => id)) }); }, drawingBefore);
    }

    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-sticks').waitFor({ timeout: 60_000 });
    await page.getByTestId('turn3d-sticks').click();
    await page.getByTestId('turn3d-put').click();
    await page.waitForTimeout(300);
    await page.getByTestId('model-hide-drawing').click();
    await page.waitForTimeout(200);
    const hidden = await state(() => ({ drawn: olomol.scene.atoms.size, atoms: olomol.doc.atoms.size, models: olomol.scene.models.size }));
    const svg = await state(() => document.querySelectorAll('.canvas .drawing text').length);
    // (Fit, and so presenting, frames what is shown: the model, not the hidden drawing beside it)
    const fitted = await state(() => {
      const el = document.querySelector('[data-testid="canvas"]').getBoundingClientRect();
      olomol.fit(el.width, el.height);
      const box = olomol.scene.models.get([...olomol.doc.models.keys()][0]).box;
      const { scale, tx, ty } = olomol.view;
      return Math.hypot(((box.x1 + box.x2) / 2) * scale + tx - el.width / 2, ((box.y1 + box.y2) / 2) * scale + ty - el.height / 2);
    });
    await page.getByTestId('model-hide-drawing').click();
    await page.waitForTimeout(200);
    const shown = await state(() => olomol.scene.atoms.size);
    check(hidden.drawn === 0 && hidden.atoms === 15 && hidden.models === 1 && svg === 0 && shown === 15 && fitted < 2,
      `a 3D model hides its drawing (atoms drawn ${hidden.drawn} of ${hidden.atoms}, labels ${svg}, the model ${hidden.models}), Fit frames the model alone (${fitted.toFixed(1)} px off the middle), shows it again (${shown})`);
  }
  // --- hydrogen bonds in 3D and in Redraw; several molecules in Turn in 3D; files in 3D; presenting shows no outlines ---
  {
    // a molfile of `smiles` with hydrogen bonds (bond type 10) between these atoms (1-based)
    const withHBonds = async (smiles, pairs) => {
      await clear();
      await paste(smiles);
      const mol = await state(() => window.olomolTest.molfile());
      const lines = mol.split('\n');
      const counts = lines.findIndex((l) => /V2000/.test(l));
      const [na, nb] = [Number(lines[counts].slice(0, 3)), Number(lines[counts].slice(3, 6))];
      lines[counts] = String(na).padStart(3) + String(nb + pairs.length).padStart(3) + lines[counts].slice(6);
      lines.splice(counts + 1 + na + nb, 0, ...pairs.map(([a, b]) => `${String(a).padStart(3)}${String(b).padStart(3)} 10  0`));
      await clear();
      await paste(lines.join('\n'));
    };
    const putModelOfAll = async () => {
      await state(() => olomol.selectAll());
      await page.getByTestId('turn3d').click();
      await page.getByTestId('turn3d-sticks').waitFor({ timeout: 120_000 });
      await page.getByTestId('turn3d-sticks').click();
      await page.getByTestId('turn3d-put').click();
      await page.waitForTimeout(300);
    };
    // the newest model's hydrogen bonds: H···A in Å (C–H bonds the ruler, 1.09 Å) and D–H···A; and how flat its two
    // molecules lie together (the angle between their planes), `first` the first molecule's atoms
    const geometry = (first) => state((first) => {
      const m = [...olomol.doc.models.values()].at(-1);
      const P = m.model.points, E = m.model.elements;
      const far = (i, j) => Math.hypot(...P[i].map((v, q) => v - P[j][q]));
      const ch = m.model.bonds.filter(([a, b, , k]) => !k && ((E[a] === 'C' && E[b] === 'H') || (E[a] === 'H' && E[b] === 'C'))).map(([a, b]) => far(a, b)).sort((p, q) => p - q);
      const unit = ch[Math.floor(ch.length / 2)] / 1.09;
      const bonds = m.model.bonds.filter(([, , , k]) => k === 'hbond').map(([a, b]) => {
        const [h, x] = E[a] === 'H' ? [a, b] : [b, a];
        const d = m.model.bonds.filter(([p, q, , k]) => !k && (p === h || q === h)).map(([p, q]) => (p === h ? q : p))[0];
        const u = P[d].map((v, q) => v - P[h][q]), w = P[x].map((v, q) => v - P[h][q]);
        return { length: far(h, x) / unit, angle: Math.acos((u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / Math.hypot(...u) / Math.hypot(...w)) * 180 / Math.PI };
      });
      const normal = (idx) => {
        const c = [0, 1, 2].map((q) => idx.reduce((s, i) => s + P[i][q], 0) / idx.length);
        let n = [0, 0, 0];
        for (let a = 0; a < idx.length; a++) for (let b = a + 1; b < idx.length; b++) {
          const u = P[idx[a]].map((v, q) => v - c[q]), v = P[idx[b]].map((w, q) => w - c[q]);
          let x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          if (x[0] * n[0] + x[1] * n[1] + x[2] * n[2] < 0) x = x.map((v2) => -v2);
          n = n.map((v2, q) => v2 + x[q]);
        }
        return n.map((v2) => v2 / Math.hypot(...n));
      };
      const total = m.atoms.length;
      const [pa, pb] = [normal([...Array(first).keys()]), normal([...Array(total - first).keys()].map((k) => k + first))];
      return { bonds, planes: Math.acos(Math.min(1, Math.abs(pa[0] * pb[0] + pa[1] * pb[1] + pa[2] * pb[2]))) * 180 / Math.PI, stale: olomol.scene.models.get(m.id).stale };
    }, first);

    // within one molecule, drawn heavy to heavy: salicylaldehyde's O–H···O=C made
    await withHBonds('Oc1ccccc1C=O', [[1, 9]]);
    await putModelOfAll();
    const salicyl = await geometry(9);
    const [intra] = salicyl.bonds;
    check(intra && intra.length > 1.7 && intra.length < 2.1 && intra.angle > 130,
      `a hydrogen bond within a molecule (salicylaldehyde): the conformer that makes it, H···O ${intra?.length.toFixed(2)} Å, O–H···O ${intra?.angle.toFixed(0)}°`);

    // between molecules: a G–C base pair (guanine O6···N4, N1···N3, N2···O2 of cytosine), flat, its bonds straight
    await withHBonds('Nc1nc2[nH]cnc2c(=O)[nH]1.Nc1cc[nH]c(=O)n1', [[10, 12], [11, 19], [1, 18]]);
    const gcSmiles = await drawnSmiles();
    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 120_000 });
    await page.getByTestId('turn3d-use').click();
    await page.waitForTimeout(300);
    const used = (await drawnSmiles()) === gcSmiles;
    // (the pair's panel: Turn in 3D… there for both)
    await state(() => olomol.selectAll());
    const pairButton = await page.getByTestId('molecule-turn3d').count();
    check(pairButton === 1, `a hydrogen-bonded pair drawn from 3D: its panel's Turn in 3D… (${pairButton})`);
    await putModelOfAll();
    const gc = await geometry(11);
    check(used && gc.bonds.length === 3 && gc.planes < 5 && gc.bonds.every((b) => b.length > 1.7 && b.length < 2.05 && b.angle > 160),
      `two molecules in Turn in 3D (a G–C pair): its view used, the same molecules (${used}); docked flat (planes ${gc.planes.toFixed(1)}° apart), H···A ${gc.bonds.map((b) => b.length.toFixed(2)).join(', ')} Å, D–H···A ${gc.bonds.map((b) => b.angle.toFixed(0)).join(', ')}°`);

    // its model updated after a change: built again where it was (not "changed while built")
    await state(() => { const c = [...olomol.doc.atoms.values()].find((a) => a.el === 'C' && [...olomol.doc.bonds.values()].filter((b) => (b.a === a.id || b.b === a.id) && !b.kind).length === 2 && [...olomol.doc.bonds.values()].some((b) => (b.a === a.id || b.b === a.id) && b.order === 2)); olomol.select([c.id]); });
    await page.getByTestId('draw-h').click();
    await page.waitForTimeout(800);
    await state(() => olomol.select([[...olomol.doc.models.keys()].at(-1)]));
    await page.getByTestId('model-update').click();
    await page.waitForFunction(() => !olomol.scene.models.get([...olomol.doc.models.keys()].at(-1)).stale, null, { timeout: 120_000 }).catch(() => {});
    const updated = await geometry(12);
    check(!updated.stale && updated.bonds.length === 3 && updated.bonds.every((b) => b.length > 1.6 && b.length < 2.1),
      `a model of two molecules updated after a change: up to date (${!updated.stale}), its hydrogen bonds kept (${updated.bonds.map((b) => b.length.toFixed(2)).join(', ')} Å)`);

    // Redraw: the two put together along their hydrogen bonds, each about a bond and a half
    await withHBonds('Nc1nc2[nH]cnc2c(=O)[nH]1.Nc1cc[nH]c(=O)n1', [[10, 12], [11, 19], [1, 18]]);
    const redrawn = await state(async () => {
      const { prepare, relayoutTargets, runEngines, withCandidate } = await import('/src/layout/relayout.js');
      const job = await prepare(olomol, relayoutTargets(olomol));
      const view = await runEngines(olomol, job, () => {}, () => false);
      const doc = withCandidate(olomol.doc, job, view.candidates[0]);
      return [...doc.bonds.values()].filter((b) => b.kind === 'hbond').map((b) => Math.hypot(doc.atoms.get(b.a).x - doc.atoms.get(b.b).x, doc.atoms.get(b.a).y - doc.atoms.get(b.b).y));
    });
    check(redrawn.length === 3 && redrawn.every((d) => d > 1.2 && d < 2.2), `Redraw of a G–C pair: put together along its hydrogen bonds (${redrawn.map((d) => d.toFixed(2)).join(', ')} bonds long)`);

    // Redraw of a hydrogen bond within a molecule: salicylaldehyde's O–H turned to its C=O (the pseudo-ring)
    await clear();
    await paste('Oc1ccccc1C=O');
    await state(() => { const o = [...olomol.doc.atoms.values()].find((x) => x.el === 'O' && [...olomol.doc.bonds.values()].filter((b) => b.a === x.id || b.b === x.id).every((b) => b.order === 1)); olomol.select([o.id]); });
    await page.getByTestId('draw-h').click();
    await page.waitForFunction(() => [...olomol.doc.atoms.values()].some((x) => x.el === 'H'), null, { timeout: 30_000 });
    await state(() => olomol.change((doc) => {
      const h = [...doc.atoms.values()].find((x) => x.el === 'H');
      const o = [...doc.atoms.values()].find((x) => x.el === 'O' && [...doc.bonds.values()].some((b) => (b.a === x.id || b.b === x.id) && b.order === 2));
      const id = doc.nextId++;
      doc.bonds.set(id, { id, a: h.id, b: o.id, order: 1, stereo: '', kind: 'hbond', color: null });
    }));
    const pseudoRing = await state(async () => {
      const { prepare, relayoutTargets, runEngines, withCandidate } = await import('/src/layout/relayout.js');
      olomol.selectAll();
      const job = await prepare(olomol, relayoutTargets(olomol));
      const view = await runEngines(olomol, job, () => {}, () => false);
      return view.candidates.map((c) => { const doc = withCandidate(olomol.doc, job, c); const b = [...doc.bonds.values()].find((x) => x.kind === 'hbond'); return Math.hypot(doc.atoms.get(b.a).x - doc.atoms.get(b.b).x, doc.atoms.get(b.a).y - doc.atoms.get(b.b).y); });
    });
    check(pseudoRing.length && pseudoRing.every((d) => d < 1.5), `Redraw of a hydrogen bond within a molecule (salicylaldehyde): its H and C=O turned to each other (H···O ${pseudoRing.map((d) => d.toFixed(2)).join(', ')} bonds)`);

    // a carbonyl accepts at its lone pairs: acetone–water, C=O···H about 120°, in the carbonyl's plane; the pair drawn far
    // from the page's middle still shown in Turn in 3D's drawing pane
    await withHBonds('CC(C)=O.O', [[5, 4]]);
    await state(() => olomol.change((doc) => { for (const atom of doc.atoms.values()) { atom.x += 40; atom.y += 25; } }));
    await state(() => olomol.selectAll());
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-stage').waitFor({ timeout: 120_000 });
    await page.waitForTimeout(200);
    const inView = await state(() => { const xs = [...document.querySelector('[data-testid="turn3d-stage"]').innerHTML.matchAll(/x1="(-?[0-9.]+)"/g)].map((m) => Math.abs(Number(m[1]))); return xs.length > 0 && Math.max(...xs) < 600; });
    await page.getByTestId('turn3d-sticks').click();
    await page.getByTestId('turn3d-put').click();
    await page.waitForTimeout(300);
    const carbonyl = await state(() => {
      const m = [...olomol.doc.models.values()].at(-1);
      const P = m.model.points, E = m.model.elements;
      const hb = m.model.bonds.find(([, , , k]) => k === 'hbond');
      const [h, o] = E[hb[0]] === 'H' ? [hb[0], hb[1]] : [hb[1], hb[0]];
      const c = m.model.bonds.filter(([a, b, order, k]) => !k && order === 2 && (a === o || b === o)).map(([a, b]) => (a === o ? b : a))[0];
      const u = P[c].map((v, q) => v - P[o][q]), w = P[h].map((v, q) => v - P[o][q]);
      return Math.acos((u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / Math.hypot(...u) / Math.hypot(...w)) * 180 / Math.PI;
    });
    check(inView && carbonyl > 110 && carbonyl < 160, `acetone–water: the drawing pane shows them though drawn far off (${inView}); C=O···H ${carbonyl.toFixed(0)}° (at a lone pair, not along C=O)`);

    // three waters in a ring: each gives one hydrogen bond and takes one, O···O about 2.8 Å, O–H···O bent to about 150°
    await withHBonds('O.O.O', [[1, 2], [2, 3], [3, 1]]);
    await putModelOfAll();
    const ring = await state(() => {
      const m = [...olomol.doc.models.values()].at(-1);
      const P = m.model.points, E = m.model.elements;
      const covalent = m.model.bonds.filter(([, , , k]) => !k);
      const unit = covalent.reduce((s, [a, b]) => s + Math.hypot(...P[a].map((v, q) => v - P[b][q])), 0) / covalent.length / 0.96;
      const giver = (h) => covalent.filter(([a, b]) => a === h || b === h).map(([a, b]) => (a === h ? b : a))[0];
      return m.model.bonds.filter(([, , , k]) => k === 'hbond').map(([a, b]) => {
        const [h, o] = E[a] === 'H' ? [a, b] : [b, a];
        const d = giver(h);
        const u = P[d].map((v, q) => v - P[h][q]), w = P[o].map((v, q) => v - P[h][q]);
        return { d, o, oo: Math.hypot(...P[d].map((v, q) => v - P[o][q])) / unit, angle: Math.acos((u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / Math.hypot(...u) / Math.hypot(...w)) * 180 / Math.PI };
      });
    });
    const givers = new Set(ring.map((r) => r.d));
    check(ring.length === 3 && givers.size === 3 && ring.every((r) => r.oo > 2.6 && r.oo < 3.0 && r.angle > 135 && r.angle < 175),
      `three waters in a ring: each gives one hydrogen bond (${givers.size} givers), O···O ${ring.map((r) => r.oo.toFixed(2)).join(', ')} Å, O–H···O ${ring.map((r) => r.angle.toFixed(0)).join(', ')}°`);

    // four waters in a ring: the force field's ring, each hydrogen bond's stick from the hydrogen that gives it (none
    // across the ring: H···O under 2.2 Å)
    await withHBonds('O.O.O.O', [[1, 2], [2, 3], [3, 4], [4, 1]]);
    await putModelOfAll();
    const square = await state(() => {
      const m = [...olomol.doc.models.values()].at(-1);
      const P = m.model.points, E = m.model.elements;
      const covalent = m.model.bonds.filter(([, , , k]) => !k);
      const unit = covalent.reduce((s, [a, b]) => s + Math.hypot(...P[a].map((v, q) => v - P[b][q])), 0) / covalent.length / 0.96;
      return m.model.bonds.filter(([, , , k]) => k === 'hbond').map(([a, b]) => ({ fromH: E[a] === 'H' || E[b] === 'H', length: Math.hypot(...P[a].map((v, q) => v - P[b][q])) / unit }));
    });
    check(square.length === 4 && square.every((b) => b.fromH && b.length < 2.2), `four waters in a ring: every hydrogen bond's stick from its hydrogen (${square.map((b) => `${b.fromH ? 'H' : 'O'}···O ${b.length.toFixed(2)}`).join(', ')} Å)`);

    // an XYZ file: drawn, and a 3D model of its own coordinates beside it
    await clear();
    await paste('CC(C)Cc1ccc(cc1)[C@@H](C)C(=O)O');
    const ibuprofen = await drawnSmiles();
    const xyz = await state(() => window.olomolTest.writeAs('xyz'));
    await clear();
    await paste(xyz);
    const opened = await state(() => { const m = [...olomol.doc.models.values()][0]; return { atoms: olomol.doc.atoms.size, model: m?.model.elements.length, stale: m ? olomol.scene.models.get(m.id).stale : null }; });
    check(opened.atoms === 15 && opened.model === 33 && opened.stale === false && (await drawnSmiles()) === ibuprofen,
      `an XYZ file opened: drawn (${opened.atoms} atoms, the same molecule) and a 3D model of its coordinates (${opened.model} atoms, its hydrogens too) beside it`);

    // presenting: nothing of the editor over the drawing (no selection, no frames)
    await state(() => olomol.selectAll());
    await page.getByTestId('show').click();
    await page.waitForFunction(() => document.body.classList.contains('showing'), null, { timeout: 3000 }).catch(() => {});
    const overlays = await state(() => document.querySelectorAll('.canvas .selection, .canvas .halos, .canvas .frame, .canvas [class*="stale"]').length);
    // a 3D model dragged while presenting turns, for the presentation only: the drawing (and its undo) as it was;
    // the bar's button turns it back, and leaving does too
    const modelId = await state(() => [...olomol.doc.models.keys()][0]);
    const before = await state((id) => ({ rotation: JSON.stringify(olomol.doc.models.get(id).rotation), undo: olomol.undoStack.length, version: olomol.docVersion }), modelId);
    const dragModel = async () => {
      const at = await state((id) => { const b = olomol.scene.models.get(id).box; const { scale, tx, ty } = olomol.view; const r = document.querySelector('[data-testid="canvas"]').getBoundingClientRect(); return [r.left + ((b.x1 + b.x2) / 2) * scale + tx, r.top + ((b.y1 + b.y2) / 2) * scale + ty]; }, modelId);
      await page.mouse.move(at[0], at[1]);
      await page.mouse.down();
      await page.mouse.move(at[0] + 80, at[1] + 30, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(150);
    };
    await dragModel();
    const shownTurned = await state((id) => JSON.stringify(olomol.scene.models.get(id).item.rotation), modelId);
    const docAfter = await state((id) => ({ rotation: JSON.stringify(olomol.doc.models.get(id).rotation), undo: olomol.undoStack.length, version: olomol.docVersion }), modelId);
    const resetThere = await page.getByTestId('show-as-drawn').count();
    if (resetThere) await page.getByTestId('show-as-drawn').click();
    await page.waitForTimeout(150);
    const afterReset = await state((id) => JSON.stringify(olomol.scene.models.get(id).item.rotation), modelId);
    await dragModel();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const afterShow = await state((id) => ({ shown: JSON.stringify(olomol.scene.models.get(id).item.rotation), rotation: JSON.stringify(olomol.doc.models.get(id).rotation), undo: olomol.undoStack.length }), modelId);
    check(overlays === 0, `presenting: no selection or frames drawn over the drawing (${overlays})`);
    check(shownTurned !== before.rotation && docAfter.rotation === before.rotation && docAfter.undo === before.undo && docAfter.version === before.version && resetThere === 1 && afterReset === before.rotation
      && afterShow.shown === before.rotation && afterShow.rotation === before.rotation && afterShow.undo === before.undo,
      `presenting: a 3D model dragged turns (${shownTurned !== before.rotation}), the drawing unchanged (rotation, undo, version: ${docAfter.rotation === before.rotation}, ${docAfter.undo === before.undo}, ${docAfter.version === before.version}); the bar's button (${resetThere}) and leaving turn it back (${afterReset === before.rotation}, ${afterShow.shown === before.rotation})`);
  }

  // --- a halogen fluoride, which RDKit refuses (Cl with three bonds): its 3D model by VSEPR, T-shaped ---
  {
    await clear();
    await paste('FCl(F)F');
    const tee = await state(async () => {
      const { prepare, model3D } = await import('/src/layout/relayout.js');
      const job = await prepare(olomol, { molecules: [[...olomol.doc.atoms.keys()]], partial: false });
      const m = job.molecules[0];
      const built = await model3D(job, m);
      if (built.reason) return built.reason;
      const c = m.elements.indexOf('Cl');
      const around = m.pairs.filter(([a, b]) => a === c || b === c).map(([a, b]) => (a === c ? b : a));
      const v = around.map((k) => built.points[k].map((x, n) => x - built.points[c][n]));
      const angle = (p, q) => Math.round((Math.acos(p.reduce((s, x, n) => s + x * q[n], 0) / Math.hypot(...p) / Math.hypot(...q)) * 180) / Math.PI);
      return [angle(v[0], v[1]), angle(v[0], v[2]), angle(v[1], v[2])].sort((p, q) => p - q).join(' ');
    });
    const [small, , large] = String(tee).split(' ').map(Number);
    check(small > 80 && small < 100 && large > 165, `ClF3, which RDKit refuses: its 3D model T-shaped (${tee})`);
  }

  // --- Ctrl+A: a 3D model and its molecule go together (the model selected: with its molecule; the molecule: with
  // its model), then on as before ---
  {
    await clear();
    await paste('CCO');
    await paste('CC');
    await state(() => olomol.select([...olomol.doc.atoms.keys()].slice(0, 3)));
    await page.getByTestId('turn3d').click();
    await page.getByTestId('turn3d-sticks').waitFor({ timeout: 60_000 });
    if (!(await page.getByTestId('turn3d-put').count())) await page.getByTestId('turn3d-sticks').click();
    await page.getByTestId('turn3d-put').click();
    await page.waitForTimeout(300);
    await page.mouse.move(700, 850);
    const picked = () => state(() => { const s = [...olomol.selection]; return `${s.filter((id) => olomol.doc.atoms.has(id)).length}+${s.filter((id) => olomol.doc.models.has(id)).length}`; });
    const steps = [await picked()];
    await page.keyboard.press('Control+a');
    steps.push(await picked());
    await state(() => olomol.select([...olomol.doc.atoms.keys()].slice(0, 3)));
    steps.push(await picked());
    await page.keyboard.press('Control+a');
    steps.push(await picked());
    await page.keyboard.press('Control+a');
    steps.push(await picked());
    check(steps.join(' ') === '0+1 3+1 3+0 3+1 5+1', `Ctrl+A: a 3D model with its molecule, a molecule with its model, then on (atoms+models: ${steps.join(', ')})`);
  }
}
