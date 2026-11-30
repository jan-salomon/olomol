// The browser check: names of molecules (Octet Draw's namer, each name read back by OPSIN in a worker).
// Run alone: npm run check -- --only naming [url]

import { atomXY, check, clear, exportFile, page, paste, screen, state } from './harness.mjs';
// (its parts, in the order run:)
//   Name in the context menu: the name in a message, with Copy and Put under the molecule
//   the name under the molecule follows it: a carbon more, a new name
//   no name for a while (a radical): the name hidden, said; Undo brings molecule and name back
//   typed over: plain text, said, with Undo
//   Name all: a name under each molecule that has none yet, none twice
//   the panel: one molecule's SMILES under its formula, its name there once Name is clicked, put under it from there
//   IUPAC numbering of a fused ring system: as its name numbers it (naphthalen-1-ol: 1 to 8a)
//   a name typed in the search bar: read by OPSIN here, a picture as it is typed, Enter draws it (nothing sent)
//   a long name under a molecule: in lines about as wide as the molecule
//   a molecule grouped with a note and its name: Align reaction scheme puts its name on the row's line, with the others
//   IUPAC numbering of CBD: its side chain and side ring numbered too, primed in the order its name cites them
//   … and so in its exported SVG
//   IUPAC numbering of testosterone: no number on a CH3 label beside it
//   ↑ in the empty search bar: what was typed before
//   Ctrl+A on a molecule's name: the molecule first, not everything
const liveTexts = () => state(() => [...olomol.doc.texts.values()].filter((x) => x.liveName).map((x) => ({ id: x.id, text: x.text, anchor: x.anchor })));
const noticeText = () => page.locator('.notice .notice-text').textContent({ timeout: 3000 }).catch(() => '');

// a place on the canvas with nothing under it, in the window
const emptySpot = () => state(() => {
  const canvas = document.querySelector('.canvas').getBoundingClientRect();
  for (let fy = 0.2; fy < 0.9; fy += 0.05) {
    for (let fx = 0.3; fx < 0.8; fx += 0.05) {
      const [sx, sy] = [canvas.x + fx * canvas.width, canvas.y + fy * canvas.height];
      const point = [(sx - canvas.x - olomol.view.tx) / olomol.view.scale, (sy - canvas.y - olomol.view.ty) / olomol.view.scale];
      if (!olomol.hitAt(point) && document.elementFromPoint(sx, sy)?.closest('.canvas')) return [sx, sy];
    }
  }
  return null;
});

export default async function run() {
  await clear();
  await paste('CCO');
  // (right-click an atom: its molecule selected, the menu for it)
  const first = await state(() => [...olomol.doc.atoms.keys()][0]);
  const [x, y] = await screen(await atomXY(first));
  await page.mouse.click(x, y, { button: 'right' });
  await page.getByTestId('context-name').click();
  // (the first name downloads the namer and OPSIN)
  await page.locator('.notice.name').waitFor({ timeout: 60_000 }).catch(() => {});
  const said = await noticeText();
  check(said === 'ethanol', `Name: the name in a message ("${said}")`);
  const buttons = await page.locator('.notice .btn').allTextContents();
  check(buttons.join() === 'Copy,Put under the molecule', `Name: Copy and Put under the molecule offered (${buttons.join(', ')})`);
  await page.locator('.notice .btn', { hasText: 'Put under the molecule' }).click();
  let live = await liveTexts();
  check(live.length === 1 && live[0].text === 'ethanol', `Put under the molecule: a live name under it (${JSON.stringify(live)})`);
  const marked = await page.getByTestId('live-name').count();
  check(marked === 1, `the live name marked on the canvas (${marked})`);

  // a carbon more: named again
  await state(() => olomol.change((doc) => {
    const c = [...doc.atoms.values()].find((a) => a.el === 'C' && [...doc.bonds.values()].filter((b) => b.a === a.id || b.b === a.id).length === 1);
    const id = doc.nextId++;
    doc.atoms.set(id, { id, el: 'C', x: c.x - 0.87, y: c.y - 0.5, charge: 0, isotope: null, radical: 0, hCount: null, lonePairs: null, color: null, alias: null });
    const bond = doc.nextId++;
    doc.bonds.set(bond, { id: bond, a: c.id, b: id, order: 1, stereo: null, color: null });
  }));
  await page.waitForFunction(() => [...olomol.doc.texts.values()].some((x) => x.liveName && x.text === 'propan-1-ol'), null, { timeout: 15_000 }).catch(() => {});
  live = await liveTexts();
  check(live[0]?.text === 'propan-1-ol', `the molecule changed: its name too (${live[0]?.text})`);

  // a radical: no name for now, hidden and said; Undo: back
  await state(() => olomol.change((doc) => {
    [...doc.atoms.values()].find((a) => a.el === 'O').radical = 2;
  }));
  await page.waitForFunction(() => ![...olomol.doc.texts.values()].some((x) => x.liveName), null, { timeout: 15_000 }).catch(() => {});
  const hidden = await liveTexts();
  const why = await noticeText();
  check(hidden.length === 0 && /no name/i.test(why), `no name for now: hidden, and said ("${why}")`);
  await state(() => olomol.undo());
  await page.waitForFunction(() => [...olomol.doc.texts.values()].some((x) => x.liveName && x.text === 'propan-1-ol'), null, { timeout: 15_000 }).catch(() => {});
  live = await liveTexts();
  check(live.length === 1 && live[0].text === 'propan-1-ol', `Undo: the molecule and its name back (${JSON.stringify(live)})`);

  // typed over: plain text from then on, said, with Undo
  const where = await state((id) => {
    const { box } = olomol.scene.texts.get(id);
    return [(box.x1 + box.x2) / 2, (box.y1 + box.y2) / 2];
  }, live[0].id);
  const canvas = await page.locator('.canvas').boundingBox();
  const at = await state(([px, py]) => [px * olomol.view.scale + olomol.view.tx, py * olomol.view.scale + olomol.view.ty], where);
  await page.mouse.dblclick(canvas.x + at[0], canvas.y + at[1]);
  await page.getByTestId('text-editor').waitFor({ timeout: 5000 }).catch(() => {});
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('my alcohol');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const typed = await state((id) => olomol.doc.texts.get(id), live[0].id);
  const plainSaid = await noticeText();
  check(typed?.text === 'my alcohol' && !typed.liveName && /plain text/.test(plainSaid), `typed over: plain text, said so (${JSON.stringify(typed)}, "${plainSaid}")`);
  const undoOffered = await page.locator('.notice .btn', { hasText: 'Undo' }).count();
  check(undoOffered === 1, 'typed over: Undo offered');

  // Name all: under each molecule without a live name; none twice
  await clear();
  await paste('CCO');
  await paste('CC(=O)O');
  await state(() => olomol.clearSelection());
  const empty = await emptySpot();
  await page.mouse.click(empty[0], empty[1], { button: 'right' });
  await page.getByTestId('context-name-all').click();
  await page.waitForFunction(() => [...olomol.doc.texts.values()].filter((x) => x.liveName).length === 2, null, { timeout: 30_000 }).catch(() => {});
  const all = (await liveTexts()).map((x) => x.text).sort();
  check(all.join() === 'acetic acid,ethanol', `Name all: a name under each molecule (${all.join(', ')})`);
  await page.mouse.click(empty[0], empty[1], { button: 'right' });
  await page.getByTestId('context-name-all').click();
  await page.waitForTimeout(500);
  const again = await liveTexts();
  check(again.length === 2, `Name all again: no name twice (${again.length})`);

  // the panel: one molecule selected, its name and SMILES under the formula; put under it from there
  await clear();
  await paste('OC(=O)c1ccccc1');
  await state(() => olomol.selectAll());
  // (not named until asked: Name in the panel)
  const before = await page.getByTestId('molecule-name').count();
  await page.getByTestId('name-molecule').click();
  await page.getByTestId('molecule-name').filter({ hasText: 'benzoic acid' }).waitFor({ timeout: 30_000 }).catch(() => {});
  const shown = await page.getByTestId('molecule-names').innerText().catch(() => '');
  check(before === 0 && /benzoic acid/.test(shown) && /SMILES\s*O=C\(O\)c1ccccc1/.test(shown), `the panel: Name, then the name and SMILES under the formula (${before}, ${JSON.stringify(shown)})`);
  await page.getByTestId('put-name-under').click();
  const under = await liveTexts();
  const gone = await page.getByTestId('put-name-under').count();
  check(under.length === 1 && under[0].text === 'benzoic acid' && gone === 0, `the panel: put under the molecule, the button gone then (${JSON.stringify(under)}, ${gone})`);

  // IUPAC numbering of a fused system: as its checked name numbers it
  await clear();
  await paste('Oc1cccc2ccccc12');
  await state(() => olomol.selectAll());
  await page.getByTestId('atom-numbers').check();
  await page.waitForFunction(() => [...olomol.scene.atoms.values()].filter((a) => a.number).length >= 10, null, { timeout: 30_000 }).catch(() => {});
  const numbers = await state(() => [...olomol.scene.atoms.values()].filter((a) => a.number).map((a) => `${a.atom.el}${a.number.text}`).sort().join(' '));
  check(numbers === 'C1 C2 C3 C4 C4a C5 C6 C7 C8 C8a', `IUPAC numbering of naphthalen-1-ol: as its name (${numbers})`);
  const reason = await page.getByTestId('numbering-why').innerText().catch(() => '');
  check(/IUPAC name/.test(reason), `… and said so (${JSON.stringify(reason)})`);

  // a name typed in the search bar: OPSIN's structure as a picture, Enter draws it; PubChem not asked
  await clear();
  const sent = [];
  page.on('request', (request) => request.url().includes('pubchem') && sent.push(request.url()));
  await page.getByTestId('from-name-field').click();
  await page.getByTestId('from-name-field').fill('2-methylpropan-1-ol');
  await page.getByTestId('smiles-preview').waitFor({ timeout: 30_000 }).catch(() => {});
  const offered = await page.locator('[data-testid=search-results] .search-row .label').allTextContents();
  const pictured = await page.getByTestId('smiles-preview').count();
  check(pictured === 1 && offered[0] === 'Draw 2-methylpropan-1-ol', `a name typed: its picture, and Draw it first (${offered.slice(0, 3).join(' / ')})`);
  await page.keyboard.press('Enter');
  // (put down where clicked, as a pasted structure)
  await page.waitForFunction(() => olomol.tool.name === 'place' || olomol.doc.atoms.size > 0, null, { timeout: 10_000 }).catch(() => {});
  if (await state(() => olomol.tool.name === 'place')) await page.mouse.click(700, 450);
  await page.waitForFunction(() => olomol.doc.atoms.size > 0, null, { timeout: 10_000 }).catch(() => {});
  const drawnNow = await state(() => [olomol.doc.atoms.size, olomol.title]);
  check(drawnNow[0] === 5 && sent.length === 0, `Enter: drawn from the name here, nothing sent to PubChem (${JSON.stringify(drawnNow)}, ${sent.length} requests)`);

  // a long name under a molecule: broken into lines
  await clear();
  await paste('C[C@]12CC[C@H]3[C@@H](CCC4=CC(=O)CC[C@@]34C)[C@@H]1CC[C@@H]2O');
  await state(() => olomol.clearSelection());
  const spot = await emptySpot();
  await page.mouse.click(spot[0], spot[1], { button: 'right' });
  await page.getByTestId('context-name-all').click();
  await page.waitForFunction(() => [...olomol.doc.texts.values()].some((x) => x.liveName), null, { timeout: 30_000 }).catch(() => {});
  const lines = await state(() => {
    const text = [...olomol.doc.texts.values()].find((x) => x.liveName);
    const box = olomol.scene.texts.get(text.id).box;
    const atoms = [...olomol.doc.atoms.values()].map((a) => a.x);
    return { lines: text.text.split('\n').length, width: box.x2 - box.x1, molecule: Math.max(...atoms) - Math.min(...atoms) };
  });
  check(lines.lines > 2 && lines.width < lines.molecule + 3, `a long name: in lines about as wide as its molecule (${JSON.stringify(lines)})`);

  // a molecule grouped with a note over it and its own name (a scheme with "acidic proton" over one step): Align reaction scheme
  // puts the names on one line, the grouped one's too (its name counted as part of the group, the others went under it)
  await clear();
  await paste('CC(=O)CCC(=O)C');
  await paste('CCCC=O');
  await paste('CCO');
  await state(() => olomol.change((doc) => {
    for (const k of [0, 1]) {
      const id = doc.nextId++;
      doc.arrows.set(id, { id, x1: 0, y1: k * 3, x2: 2, y2: k * 3, kind: 'forward', color: null });
    }
  }));
  await state(() => olomol.clearSelection());
  const free = await emptySpot();
  await page.mouse.click(free[0], free[1], { button: 'right' });
  await page.getByTestId('context-name-all').click();
  await page.waitForFunction(() => [...olomol.doc.texts.values()].filter((x) => x.liveName).length === 3, null, { timeout: 30_000 }).catch(() => {});
  // the first molecule, a note over it and its name: one group
  await state(() => {
    const first = [...olomol.doc.texts.values()].find((x) => x.liveName && x.text === 'hexane-2,5-dione');
    const ids = [];
    for (const [a] of olomol.doc.atoms) ids.push(a);
    const molecule = [...olomol.scene.frags].find((members) => members.includes(first.anchor));
    olomol.change((doc) => {
      const id = doc.nextId++;
      const atom = doc.atoms.get(molecule[0]);
      doc.texts.set(id, { id, x: atom.x, y: atom.y - 2.5, text: 'acidic proton', color: null });
      olomol.noteId = id;
    });
    const bonds = [...olomol.doc.bonds.values()].filter((b) => molecule.includes(b.a)).map((b) => b.id);
    olomol.select([...molecule, ...bonds, olomol.noteId, first.id]);
  });
  await page.keyboard.press('ControlOrMeta+g');
  await state(() => olomol.selectAll());
  await page.getByTestId('from-name-field').click();
  await page.getByTestId('from-name-field').fill('Align reaction scheme');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const tops = await state(() => [...olomol.doc.texts.values()].filter((x) => x.liveName).map((x) => [x.text, +olomol.scene.texts.get(x.id).box.y1.toFixed(2)]));
  const grouped = await state(() => olomol.doc.groups?.size ?? 0);
  check(grouped === 1 && tops.length === 3 && Math.max(...tops.map(([, y]) => y)) - Math.min(...tops.map(([, y]) => y)) < 0.05, `a molecule grouped with a note and its name: all names on one line after Align reaction scheme (${JSON.stringify(tops)})`);

  // IUPAC numbering of CBD: the resorcinol ring 1 to 6, the menthene ring 1′ to 6′, the pentyl 1″ to 5″
  await clear();
  await paste('CCCCCc1cc(O)c(c(O)c1)[C@@H]1C=C(C)CC[C@H]1C(C)=C');
  await state(() => olomol.selectAll());
  await page.getByTestId('atom-numbers').check();
  await page.waitForFunction(() => [...olomol.scene.atoms.values()].some((a) => a.number?.text.includes('″')), null, { timeout: 30_000 }).catch(() => {});
  const cbd = await state(() => [...olomol.scene.atoms.values()].filter((a) => a.number).map((a) => a.number.text));
  const want = ['1', '2', '3', '4', '5', '6', '1′', '2′', '3′', '4′', '5′', '6′', '1″', '2″', '3″', '4″', '5″', '1‴', '2‴', '3‴'];
  check(want.every((n) => cbd.includes(n)) && cbd.length === want.length, `CBD numbered with its side ring and chains (${cbd.join(' ')})`);
  const cbdWhy = await page.getByTestId('numbering-why').innerText().catch(() => '');
  check(/Side chains and rings/.test(cbdWhy), `… and said how (${JSON.stringify(cbdWhy)})`);
  // (the exported picture numbered as the canvas: the name's numbers worked out for it too)
  const exported = (await exportFile('SVG')).toString();
  const inSvg = want.filter((n) => exported.includes(`>${n}<`));
  check(inSvg.length === want.length, `CBD's exported SVG numbered as the canvas (${inSvg.length} of ${want.length}: ${want.filter((n) => !inSvg.includes(n)).join(' ')})`);

  // testosterone numbered: C1's number beside the C10 methyl's CH3, not on it (numbers placed once all labels are)
  await clear();
  await paste('C[C@]12CC[C@H]3[C@@H](CCC4=CC(=O)CC[C@]34C)[C@@H]1CC[C@@H]2O');
  await state(() => olomol.selectAll());
  await page.getByTestId('atom-numbers').check();
  await page.waitForFunction(() => [...olomol.scene.atoms.values()].some((a) => a.number?.text === '17'), null, { timeout: 30_000 }).catch(() => {});
  const onLabels = await state(() => {
    const atoms = [...olomol.scene.atoms.values()];
    const cross = (a, b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
    return atoms.filter((info) => info.number).flatMap((info) => atoms.filter((other) => (other.label?.boxes ?? [])
      .some((b) => cross(info.number.box, { x1: other.pos[0] + b.x1, y1: other.pos[1] + b.y1, x2: other.pos[0] + b.x2, y2: other.pos[1] + b.y2 }))).map(() => info.number.text));
  });
  const steroid = await state(() => [...olomol.scene.atoms.values()].filter((a) => a.number).length);
  check(steroid === 17 && onLabels.length === 0, `testosterone numbered, no number on a label (${steroid} numbers; on labels: ${onLabels.join(' ') || 'none'})`);

  // ↑ in the empty search bar: what was typed before, the last first; ↓ back to empty
  await clear();
  await page.getByTestId('from-name-field').click();
  await page.getByTestId('from-name-field').fill('CCN');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => olomol.tool.name === 'place' || olomol.doc.atoms.size > 0, null, { timeout: 10_000 }).catch(() => {});
  if (await state(() => olomol.tool.name === 'place')) await page.mouse.click(700, 450);
  await page.getByTestId('from-name-field').click();
  await page.keyboard.press('ArrowUp');
  const recalled = await page.getByTestId('from-name-field').inputValue();
  await page.keyboard.press('ArrowUp');
  const older = await page.getByTestId('from-name-field').inputValue();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const cleared = await page.getByTestId('from-name-field').inputValue();
  check(recalled === 'CCN' && older !== 'CCN' && cleared === '', `↑ in the search bar: the last search (${recalled}), then the one before (${older}); ↓ back to empty ("${cleared}")`);
  await page.keyboard.press('Escape');

  // Ctrl+A on a name: its molecule first
  await clear();
  await paste('CCO');
  await paste('CC(=O)O');
  await state(() => {
    const [first] = olomol.scene.frags;
    olomol.change((doc) => {
      const id = doc.nextId++;
      doc.texts.set(id, { id, x: 0, y: 0, text: 'ethanol', color: null, anchor: first[0], slot: 'below' });
      olomol.nameId = id;
    });
    olomol.select([olomol.nameId]);
  });
  await page.locator('.canvas').hover();
  await page.keyboard.press('ControlOrMeta+a');
  const taken = await state(() => [olomol.selection.size, olomol.selection.has(olomol.nameId), olomol.doc.atoms.size + olomol.doc.bonds.size + olomol.doc.texts.size]);
  check(taken[1] && taken[0] === 3 + 2 + 1, `Ctrl+A on a name: its molecule with it, not everything (${JSON.stringify(taken)})`);
}
