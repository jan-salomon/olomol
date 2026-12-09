// The browser check: touch (src/ui/pointer.js, SelectionBar.jsx, Canvas.jsx's gestures), on an emulated tablet and in
// embedded editors of a few hundred px: the touch layout on, the hints in taps, a tap and a double tap selecting, the
// selection's bar beside the selection (not on it, not on the bars), its buttons, Select more with a button tapped
// straight after, a double tap where the bar comes up under the finger (the second tap to the drawing), the touch
// layout chosen in an embedded olomol's help and kept. Pinch, a long press and the two-finger tap need touches the
// browser is sent one by one (Chrome's DevTools protocol): Chrome only.
// Run alone: npm run check -- --only touch [url]; in Safari's engine: PW_BROWSER=webkit npm run check -- --only touch [url]
import { browser, check, inFirefox, inWebKit, log, login, url } from './harness.mjs';

const ASPIRIN = 'CC(=O)Oc1ccccc1C(=O)O';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pages = [];

// a page of its own on a touch screen: the app (path '') or the embedded editor (embed.html), the drawing given
async function touchPage(viewport, path, smiles) {
  const context = await browser.newContext({ viewport, hasTouch: true, ...(inFirefox ? {} : { isMobile: true }), ...login });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  const where = new URL(path, url);
  where.searchParams.set('test', '');
  where.hash = `smiles=${encodeURIComponent(smiles)}`;
  await page.goto(where.href);
  await page.waitForFunction(() => window.olomol && olomol.doc.atoms.size > 0, null, { timeout: 30_000 });
  await page.evaluate(() => {
    olomol.fit(innerWidth, innerHeight);
    olomol.setTool({ name: 'select' });
  });
  // (the tool's name shown a moment, Bars.jsx: gone, however long that takes on a busy machine)
  await wait(1600);
  await page.waitForFunction(() => !document.querySelector('[data-testid=tool-callout]'), null, { timeout: 15_000 }).catch(() => {});
  const p = { page, context, errors, name: `${path || 'app'} ${viewport.width}×${viewport.height}` };
  pages.push(p);
  return p;
}
const state = (page, fn, arg) => page.evaluate(fn, arg);
// the atoms on the screen, [id, x, y], the one nearest the middle of the window first
const atomsOnScreen = (page) => state(page, () => {
  const r = document.querySelector('[data-testid=canvas]').getBoundingClientRect();
  const all = [...olomol.doc.atoms.values()].map((a) => [a.id, r.left + a.x * olomol.view.scale + olomol.view.tx, r.top + a.y * olomol.view.scale + olomol.view.ty]);
  return all.sort((p, q) => Math.hypot(p[1] - innerWidth / 2, p[2] - innerHeight / 2) - Math.hypot(q[1] - innerWidth / 2, q[2] - innerHeight / 2));
});
const tap = async (page, x, y) => {
  await page.touchscreen.tap(x, y);
  await wait(40);
};
const doubleTap = async (page, x, y) => {
  await tap(page, x, y);
  await wait(90);
  await tap(page, x, y);
  await wait(600);
};
const selected = (page) => state(page, () => [...olomol.selection].filter((id) => olomol.doc.atoms.has(id)).length);
const sizes = (page) => state(page, () => [olomol.doc.atoms.size, olomol.doc.bonds.size]);
const rect = (page, selector) => state(page, (selector) => document.querySelector(selector)?.getBoundingClientRect()?.toJSON() ?? null, selector);
const overlap = (a, b) => Boolean(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
// the selected atoms' box on the screen
const selectionRect = (page) => state(page, () => {
  const r = document.querySelector('[data-testid=canvas]').getBoundingClientRect();
  const points = [...olomol.selection].filter((id) => olomol.doc.atoms.has(id)).map((id) => olomol.doc.atoms.get(id))
    .map((a) => [r.left + a.x * olomol.view.scale + olomol.view.tx, r.top + a.y * olomol.view.scale + olomol.view.ty]);
  if (!points.length) return null;
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
});
async function tapButton(page, testId) {
  const box = await page.getByTestId(testId).boundingBox();
  await tap(page, box.x + box.width / 2, box.y + box.height / 2);
}
const deselect = (page) => state(page, () => {
  olomol.select([]);
  olomol.emit();
});

export default async function run() {
  log(`(${inWebKit ? 'WebKit' : inFirefox ? 'Firefox' : 'Chrome'}, touch emulated)`);

  // --- a tablet, the app ---
  {
    const { page } = await touchPage({ width: 1280, height: 800 }, '', ASPIRIN);
    check(await state(page, () => document.documentElement.classList.contains('touch')), 'tablet: the touch layout is on by itself');
    check(/^Tap /.test(await page.locator('.tool-hint').textContent()), `tablet: the hint is in taps (${(await page.locator('.tool-hint').textContent()).slice(0, 40)}…)`);
    const [[atom, x, y], [other, ox, oy], [third, tx, ty]] = await atomsOnScreen(page);
    const before = await sizes(page);

    await tap(page, x, y);
    await wait(400);
    const bar = await rect(page, '[data-testid=selection-bar]');
    check((await selected(page)) === 1 && Boolean(bar), 'a tap selects the atom, and the selection\'s bar comes up');
    const room = { top: (await rect(page, '.topbar')).bottom, bottom: (await rect(page, '.dock')).top };
    check(bar && !overlap(bar, await selectionRect(page)) && bar.top >= room.top && bar.bottom <= room.bottom && bar.left >= 0 && bar.right <= 1280,
      'the bar beside the selection, between the bars, in the window');

    await deselect(page);
    await doubleTap(page, x, y);
    check((await selected(page)) === before[0] && JSON.stringify(await sizes(page)) === JSON.stringify(before), 'a double tap selects the whole molecule, and changes nothing');
    const whole = await rect(page, '[data-testid=selection-bar]');
    check(whole && !overlap(whole, await selectionRect(page)), 'its bar not on the molecule');

    // a button of the bar: Delete
    await wait(600);
    await tapButton(page, 'selection-delete');
    await wait(300);
    check((await sizes(page))[0] === 0, 'the bar\'s Delete deletes the selection');
    await state(page, () => olomol.undo());
    await wait(300);

    // Select more, two atoms tapped, Delete straight after
    await deselect(page);
    await tap(page, x, y);
    await wait(600);
    await tapButton(page, 'selection-add');
    await wait(150);
    await tap(page, ox, oy);
    await wait(120);
    await tap(page, tx, ty);
    await wait(120);
    const three = await state(page, (ids) => ids.every((id) => olomol.selection.has(id)), [atom, other, third]);
    check(three && (await selected(page)) === 3, `Select more: taps add to the selection (${await selected(page)} atoms selected)`);
    await tapButton(page, 'selection-delete');
    await wait(300);
    check((await sizes(page))[0] === before[0] - 3, `and Delete tapped straight after works (${before[0] - (await sizes(page))[0]} atoms deleted)`);
    await state(page, () => olomol.undo());
    await wait(300);

    // Chrome only: touches sent one by one
    if (!inWebKit && !inFirefox) {
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([px, py], id) => ({ x: px, y: py, id })) });
      await deselect(page);
      const scale = await state(page, () => olomol.view.scale);
      await touch('touchStart', [[600, 400], [700, 400]]);
      for (let k = 1; k <= 10; k++) {
        await wait(16);
        await touch('touchMove', [[600 - k * 10, 400], [700 + k * 10, 400]]);
      }
      await touch('touchEnd', []);
      await wait(300);
      check((await state(page, () => olomol.view.scale)) > scale * 1.3, 'two fingers spread: the drawing zooms in');
      check(JSON.stringify(await sizes(page)) === JSON.stringify(before), 'and nothing is drawn');
      const [, lx, ly] = (await atomsOnScreen(page))[0];
      await touch('touchStart', [[lx, ly]]);
      await wait(800);
      const menu = await page.locator('.context-menu, [data-testid=context-menu]').count();
      await touch('touchEnd', []);
      await wait(200);
      check(menu > 0, 'a finger held still opens the context menu');
      await page.keyboard.press('Escape');
      await deselect(page);
      // two fingers tapped twice: undo
      // (an undo step to take back: a tap with the charge tool)
      const [[chargedId, cx, cy]] = await atomsOnScreen(page);
      await state(page, () => olomol.setTool({ name: 'charge', delta: 1 }));
      await tap(page, cx, cy);
      await wait(200);
      const charged = await state(page, (id) => olomol.doc.atoms.get(id).charge ?? 0, chargedId);
      for (let k = 0; k < 2; k++) {
        await touch('touchStart', [[300, 600], [380, 600]]);
        await wait(60);
        await touch('touchEnd', []);
        await wait(150);
      }
      await wait(300);
      check(charged === 1 && (await state(page, (id) => olomol.doc.atoms.get(id).charge ?? 0, chargedId)) === 0, 'two fingers tapped twice undo (a charge put on, taken back)');
    } else log('(pinch, long press and the two-finger tap: Chrome only)');
  }

  // --- embedded, a frame 800×420: the bar where there is room, off the ? ---
  {
    const { page } = await touchPage({ width: 800, height: 420 }, 'embed.html', ASPIRIN);
    const before = await sizes(page);
    const [[, x, y]] = await atomsOnScreen(page);
    await doubleTap(page, x, y);
    const bar = await rect(page, '[data-testid=selection-bar]');
    check((await selected(page)) === before[0] && Boolean(bar), 'embedded 800×420: a double tap selects the molecule, the bar comes up');
    check(bar && bar.left >= 0 && bar.right <= 800 && bar.top >= 0 && bar.bottom <= 420 && !overlap(bar, await rect(page, '[data-testid=embed-help-button]')),
      'its bar in the frame, not on the ?');
    check(bar && !overlap(bar, await rect(page, '.topbar')) && !overlap(bar, await rect(page, '.dock')), 'nor on the top or the bottom bar');

    // the touch layout chosen in the help, and kept
    await deselect(page);
    await tapButton(page, 'embed-help-button');
    await wait(400);
    await tap(page, ...(await page.locator('.touch-choice button', { hasText: 'Off' }).boundingBox().then((b) => [b.x + b.width / 2, b.y + b.height / 2])));
    await wait(200);
    check(!(await state(page, () => document.documentElement.classList.contains('touch'))), 'the help\'s Touch layout: Off puts the mouse layout on');
    await page.reload();
    await page.waitForFunction(() => window.olomol && olomol.doc.atoms.size > 0, null, { timeout: 30_000 });
    check(!(await state(page, () => document.documentElement.classList.contains('touch'))), 'and it is kept after a reload');
    await state(page, () => localStorage.removeItem('olomol-touch'));
  }

  // --- embedded, a frame 360×300: no room, the bar comes up under the finger; double taps still select ---
  {
    const { page } = await touchPage({ width: 360, height: 300 }, 'embed.html', ASPIRIN);
    const before = await sizes(page);
    const atoms = (await atomsOnScreen(page)).filter(([, x, y]) => x > 70 && x < 330 && y > 70 && y < 230);
    let fine = 0;
    for (const [, x, y] of atoms.slice(0, 6)) {
      await deselect(page);
      await wait(100);
      await doubleTap(page, x, y);
      if ((await selected(page)) === before[0] && JSON.stringify(await sizes(page)) === JSON.stringify(before)) fine += 1;
      else await state(page, () => olomol.undo());
    }
    check(atoms.length >= 3 && fine === Math.min(6, atoms.length), `embedded 360×300: double taps select the molecule, none presses the bar (${fine} of ${Math.min(6, atoms.length)})`);
    await wait(600);
    await tapButton(page, 'selection-delete');
    await wait(300);
    check((await sizes(page))[0] === 0, 'and its Delete, tapped a moment later, works');
  }

  for (const { context, errors, name } of pages) {
    check(!errors.length, `${name}: no errors in the browser console (${errors.length}${errors.length ? `: ${[...new Set(errors)].slice(0, 3).join(' | ').slice(0, 300)}` : ''})`);
    await context.close();
  }
  pages.length = 0;
}
