// The touch layout's bar beside the selection (pointer.js: COARSE): what is done most with what is selected, where
// the finger already is, as OneNote, Freeform and GoodNotes put theirs; the rest in ⋯, the long-press menu. Above
// the selection (above its rotation handle), below it where there is no room; gone while it is dragged, while a
// text is typed and while a menu or a window is open. Each button does what its menu item does, nothing of its own.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { boundsOf } from '../editor/editor.js';
import { selectionBox } from '../editor/tools/select.js';
import { moleculeAt } from '../chem/chains.js';
import { t } from '../i18n/i18n.js';
import { allowed } from '../features.js';
import { duplicateSelection } from './actions.js';
import { commands } from './commands.jsx';
import { icons } from './icons.jsx';

const GAP = 14; // px between the selection (or its handle) and the bar
const MARGIN = 8; // px from the bars round the canvas
// A bar come up under the finger that just touched the screen (a tap selected what is under it: the bar where there
// was room, there) lets taps through to the drawing this long, ms, after that touch: the second tap of a double tap
// lands on the drawing, not on a button the first one brought up under the finger. A bar elsewhere takes taps at once
// (Select more: an atom tapped, then Delete straight after).
const ARMING = 500;
// where and when a pointer last went down, not on the bar itself
let lastDown = null;
globalThis.document?.addEventListener('pointerdown', (e) => {
  if (e.target?.closest?.('.selection-bar')) return;
  lastDown = { x: e.clientX, y: e.clientY, at: performance.now() };
}, true);

// Where the bar may go: the window less the bars round the canvas as they are laid out (an embedded olomol in a frame
// a few hundred px high has others, or none, and its top bar may wrap): below the top bar and what is beside it, above
// the bottom bar and the hint line over it, right of the tools. { top, bottom, left, right } in px.
function room() {
  const box = (selector) => document.querySelector(selector)?.getBoundingClientRect() ?? null;
  const shown = (r) => r && r.width > 0 && r.height > 0;
  const tops = ['.topbar', '.topright'].map(box).filter(shown);
  const dock = box('.dock');
  const hint = box('.tool-hint');
  const rail = box('.rail');
  const bottom = Math.min(window.innerHeight, ...[dock, hint].filter(shown).map((r) => r.top));
  return {
    top: Math.max(0, ...tops.map((r) => r.bottom)) + MARGIN,
    bottom: bottom - MARGIN,
    left: (shown(rail) ? rail.right : 0) + MARGIN,
    right: window.innerWidth - MARGIN,
    // (what floats over the canvas inside that: an embedded olomol's ? and the panel's button; not to be covered)
    over: ['.embed-help-button', '.inspector-fold'].map(box).filter(shown),
  };
}

export function SelectionBar({ editor, ui, onMore }) {
  const bar = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [, wake] = useState(0); // (a render once the bar takes taps again, ARMING)
  const armedAt = useRef(0);
  useEffect(() => {
    const wait = armedAt.current - performance.now();
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => wake((k) => k + 1), wait + 10);
    return () => clearTimeout(timer);
  });
  const box = selectionBox(editor);
  const canvas = document.querySelector('[data-testid=canvas]')?.getBoundingClientRect();
  useLayoutEffect(() => {
    const el = bar.current;
    if (el && (el.offsetWidth !== size.width || el.offsetHeight !== size.height)) setSize({ width: el.offsetWidth, height: el.offsetHeight });
  });
  if (!box || !canvas) return null;
  const { scale, tx, ty } = editor.view;
  const screen = (x, y) => [canvas.left + x * scale + tx, canvas.top + y * scale + ty];
  // where it goes: above the selection (above its rotation handle) or below it, or above or below its whole
  // molecules; where none has room (a small frame, a selection filling the screen), a corner of the canvas. Of
  // those, the one covering fewest atoms, the selected ones most of all (a finger then taps the bar, not the atom
  // under it); the first of equals, the nearest the selection
  // (a frame too narrow for the bar beside the tools: over them, as a last resort)
  const roomy = room();
  const free = size.width <= roomy.right - roomy.left ? roomy : { ...roomy, left: MARGIN };
  const atomsOnScreen = [...editor.scene.atoms].map(([id, a]) => [...screen(...a.pos), editor.selection.has(id)]);
  const across = (left, right) => Math.max(free.left, Math.min((left + right) / 2 - size.width / 2, free.right - size.width));
  const fits = ([x, y]) => y >= free.top && y + size.height <= free.bottom && x >= free.left - 0.5 && x + size.width <= free.right + 0.5
    && !free.over.some((r) => x < r.right + MARGIN && x + size.width > r.left - MARGIN && y < r.bottom + MARGIN && y + size.height > r.top - MARGIN);
  const place = (b, handle) => {
    const [left, top] = screen(b.x1, b.y1 - (handle ? 0.9 : 0));
    const [right, bottom] = screen(b.x2, b.y2);
    return [[across(left, right), top - GAP - size.height], [across(left, right), bottom + GAP]].filter(fits);
  };
  const whole = boundsOf(editor.doc, new Set(editor.selectedAtoms().flatMap((id) => moleculeAt(editor.doc, id))), editor.scene);
  const corners = [[free.left, free.top], [free.right - size.width, free.top], [free.left, free.bottom - size.height], [free.right - size.width, free.bottom - size.height]];
  const spots = [...place(box, editor.movingIds().length > 1), ...(whole ? place({ x1: whole[0] + 0.7, x2: whole[1] - 0.7, y1: whole[2] + 0.7, y2: whole[3] - 0.7 }, true) : []),
    ...corners.filter(fits)];
  const covered = ([x, y]) => atomsOnScreen.filter(([ax, ay]) => ax > x - 12 && ax < x + size.width + 12 && ay > y - 12 && ay < y + size.height + 12)
    .reduce((sum, [, , selected]) => sum + (selected ? 4 : 1), 0);
  // (no room anywhere, a frame a few hundred px high: over the bars as well, still where it covers least, never
  // simply on the selection, where the next tap of a double tap would land on one of its buttons)
  const anywhere = () => {
    const [w, h] = [window.innerWidth, window.innerHeight];
    const clamp = ([x, y]) => [Math.max(MARGIN, Math.min(x, w - size.width - MARGIN)), Math.max(MARGIN, Math.min(y, h - size.height - MARGIN))];
    const [left, top] = screen(box.x1, box.y1);
    const [right, bottom] = screen(box.x2, box.y2);
    return [[across(left, right), top - GAP - size.height], [across(left, right), bottom + GAP],
      [MARGIN, MARGIN], [w - size.width, MARGIN], [MARGIN, h - size.height], [w - size.width, h - size.height]].map(clamp);
  };
  const [x, y] = (spots.length ? spots : anywhere()).reduce((best, spot) => (covered(spot) < covered(best) ? spot : best));
  const underFinger = lastDown && performance.now() - lastDown.at < ARMING
    && lastDown.x > x - MARGIN && lastDown.x < x + size.width + MARGIN && lastDown.y > y - MARGIN && lastDown.y < y + size.height + MARGIN;
  if (underFinger) armedAt.current = Math.max(armedAt.current, lastDown.at + ARMING);
  const arming = performance.now() < armedAt.current;
  const all = commands(editor, ui);
  const command = (en) => all.find((c) => c.id === `action:${en}`);
  const atoms = editor.selectedAtoms().length > 0;
  const buttons = [
    ['duplicate', t('Duplicate'), icons.duplicate, () => duplicateSelection(editor)],
    ['copy', t('Copy'), icons.copy, () => document.execCommand('copy')], // (App.jsx's copy listener: the selection, KET for olomol)
    ['delete', t('Delete'), icons.trash, () => editor.deleteSelection()],
    allowed('align-flip') && command('Flip left–right') && ['flip', t('Flip left–right'), icons.flipH, command('Flip left–right').run, true],
    atoms && command('Redraw') && ['redraw', t('Redraw'), icons.layout, command('Redraw').run, true],
  ].filter(Boolean);
  // (Select more: taps add to the selection, as Shift+click, a finger having no Shift; on till tapped again or nothing
  // is selected, App.jsx; the select tool's only: other tools' Shift variants stay out of reach, audit 4b)
  const more = editor.tool.name === 'select';
  return (
    // (taps through it to the drawing while arming: ARMING)
    <div ref={bar} className="glass selection-bar" style={{ left: x, top: y, pointerEvents: arming ? 'none' : undefined }} data-arming={arming || undefined} role="toolbar" aria-label={t('Selection')} data-testid="selection-bar"
      onPointerDown={(e) => e.stopPropagation()}>
      {more && (
        <button type="button" className={`btn${editor.selectMore ? ' toggled' : ''}`} title={t('Select more')} aria-label={t('Select more')} aria-pressed={Boolean(editor.selectMore)}
          data-testid="selection-add" onClick={() => editor.toggleSelectMore()}>{icons.plusCharge}<span className="label">{t('Select more')}</span></button>
      )}
      {buttons.map(([key, label, icon, run, iconOnly]) => (
        <button key={key} type="button" className="btn" title={label} aria-label={label} data-testid={`selection-${key}`} onClick={run}>
          {icon}{!iconOnly && <span className="label">{label}</span>}
        </button>
      ))}
      <button type="button" className="btn" title={t('More')} aria-label={t('More')} data-testid="selection-more"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onMore({ x: r.right, y: r.bottom + 10 });
        }}>{icons.more}</button>
    </div>
  );
}
