// Drop-down menus under toolbar buttons: Export, Align, Settings, colours.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { align, alignReaction, GRID_GAP, rowsChoice, snakeReaction } from '../arrange/align.js';
import { arrangeCycle, arrangeIds, cycleSize, rearrangeCycle, resizeCycle, schemeIds, selectedCycle, settleCycle, stepCycle, turnCycle } from '../arrange/cycle.js';
import { FORMATS } from '../io/files.js';
import { lostIn } from '../io/lost.js';
import { language, LANGUAGES, pickLanguage, t } from '../i18n/i18n.js';
import { EMBEDDED } from '../features.js';
import { depthOf, styleOf } from '../render/style.js';
import { canShareFiles, copyLink, copyPicture, copySvgCode, exportAs, openFile, openRecent, printDrawing, reloadKeepingView, sharePicture } from './actions.js';
import { COARSE, setTouchMode, touchMode } from './pointer.js';
import { iconStyle, setIconStyle } from './iconStyle.js';
import { COLOR_GRIDS, hexOfHsl, hexOfRgb, hslOf, parseColor, recentColors, rememberColor, rgbOf } from './colors.js';
import { icons } from './icons.jsx';

// A floating panel under (or beside) an anchor element; closes on Esc or a
// click outside. One that would reach below the window goes above its
// anchor instead (or up as far as it must).
// `closable`: a × at its top on a touch screen (Settings, Export: tall, as wide as a phone, nothing beside them to tap).
export function Popover({ anchor, onClose, side = 'below', className = 'menu', children, onPointerEnter, onPointerLeave, closable = false }) {
  const ref = useRef(null);
  // (the latest onClose, without listening again at every render: the app's own Esc changes the tool, which
  // draws this again while the key is still on its way, and a listener taken off then never hears it)
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    // Esc closes the menu, and only that (first, before the app takes it for the tool or the selection)
    const key = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close.current();
    };
    const click = (e) => {
      if (ref.current?.contains(e.target) || anchor?.contains(e.target)) return;
      // a colour picker opened from this menu lies outside it, in the page
      if (e.target.closest?.('.color-picker') && !ref.current?.classList.contains('color-picker')) return;
      // (a finger or a pen: the tap that closes a menu does only that, as on a phone; the canvas leaves it, Canvas.jsx.
      // A mouse click goes on to what it is on, as before)
      if (e.pointerType && e.pointerType !== 'mouse') e.closedMenu = true;
      close.current();
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', click, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('pointerdown', click, true);
    };
  }, [anchor]);
  const rect = anchor?.getBoundingClientRect();
  const style = !rect ? {} : side === 'right'
    // beside; low in the window, ending level with the anchor's bottom
    ? { left: rect.right + 8, ...(rect.top + rect.height / 2 > window.innerHeight / 2 ? { bottom: Math.max(8, window.innerHeight - rect.bottom - 6) } : { top: Math.max(8, rect.top - 6) }) }
    : side === 'above'
      ? { left: Math.max(8, rect.left + rect.width / 2 - 150), bottom: window.innerHeight - rect.top + 8 }
      : side === 'above-right'
        // above, ending at the anchor's right edge (the help button in the corner)
        ? { right: Math.max(8, window.innerWidth - rect.right), bottom: window.innerHeight - rect.top + 10 }
      // below; on the right half of the window, ending at the anchor's right edge
      : rect.left + rect.width / 2 > window.innerWidth / 2
        ? { right: Math.max(8, window.innerWidth - rect.right), top: rect.bottom + 8 }
        : { left: Math.max(8, rect.left), top: rect.bottom + 8 };
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !rect) return;
    element.style.translate = '';
    element.style.maxHeight = '';
    // (its box as laid out, not as its opening animation has it at this moment: scaled a little smaller)
    const [left, top, width, height] = [element.offsetLeft, element.offsetTop, element.offsetWidth, element.offsetHeight];
    const box = { left, top, right: left + width, bottom: top + height, height };
    // sideways inside the window (a phone: a menu as wide as it, from a button near its edge)
    const dx = box.left < 8 ? 8 - box.left : box.right > window.innerWidth - 8 ? Math.max(8 - box.left, window.innerWidth - 8 - box.right) : 0;
    const over = box.bottom - (window.innerHeight - 8);
    const above = rect.top - 8 - box.height;
    // below its button, too tall for the room under it and over it: shorter, scrolled (menus, app.css), its button
    // left in sight (a tap on it closes the menu again), if what is left is room enough for a menu
    const room = window.innerHeight - 8 - box.top;
    const shorter = over > 0 && side === 'below' && above < 8 && room >= 200;
    if (shorter) element.style.maxHeight = `${room}px`;
    const dy = over <= 0 || shorter ? 0 : side === 'below' && above >= 8 ? above - box.top : -Math.min(over, box.top - 8);
    if (dx || dy) element.style.translate = `${dx}px ${dy}px`;
  });
  // Keys typed in a menu (digits in a field) must not reach the drawing's shortcuts; Esc closes it.
  const onKeyDown = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') onClose();
  };
  // In the page itself, not inside a toolbar (a menu stays above the panels).
  return createPortal(
    <div ref={ref} className={`glass ${className}`} style={style} onKeyDown={onKeyDown} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
      {closable && COARSE && <button type="button" className="btn menu-close" onClick={onClose} aria-label={t('Close')} data-testid="menu-close">{icons.close}</button>}
      {children}
    </div>, document.body);
}

// Open's menu, once there are recent files: they (opened or saved, newest first; a click opens one again,
// actions.js openRecent), then a file from this computer (the browser's dialog, as Ctrl+O), then the drawing's
// earlier versions (as a click on the Autosaved mark), once it has been kept
export function OpenMenu({ editor, anchor, fit, onClose, onVersions }) {
  const when = (at) => new Date(at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
  return (
    <Popover anchor={anchor} onClose={onClose}>
      <div className="title">{t('Recent files')}</div>
      {(editor.recent ?? []).map((entry, index) => (
        <button key={`${entry.name}-${entry.at}`} type="button" className="item" data-testid={`recent-${index}`} title={entry.handle ? entry.name : t('{file} (a copy olomol kept: this browser opens no files itself)', { file: entry.name })} onClick={() => {
          onClose();
          openRecent(editor, entry, fit);
        }}>{entry.name}<span className="hint">{when(entry.at)}</span></button>
      ))}
      <hr />
      <button type="button" className="item" data-testid="open-computer" onClick={() => {
        onClose();
        openFile(editor, fit);
      }}>{t('Open a file from this computer…')}<span className="hint">Ctrl+O</span></button>
      {editor.keeping && onVersions && (
        <>
          <hr />
          <button type="button" className="item" data-testid="open-versions" onClick={() => {
            onClose();
            onVersions();
          }}>{t('Earlier versions of this drawing…')}</button>
        </>
      )}
    </Popover>
  );
}

export function ExportMenu({ editor, anchor, onClose, onEmbed }) {
  // (see-through unless ticked, remembered with the settings)
  const background = Boolean(editor.settings.whiteBackground);
  const setBackground = (whiteBackground) => editor.setSettings({ whiteBackground });
  const [selectionOnly, setSelectionOnly] = useState(editor.selection.size > 0); // ticked when something is selected
  const run = (format) => {
    onClose();
    exportAs(editor, format, { background: background ? '#ffffff' : null, selectionOnly });
  };
  return (
    <Popover anchor={anchor} onClose={onClose} closable>
      <div className="title">{t('Picture')}</div>
      {/* each picture: to a file, or onto the clipboard (SVG: its code as text, for Inkscape; PNG: as Ctrl+Shift+C
          copies it, with an SVG picture beside it where the browser can) */}
      <div className="item pair">
        SVG<span className="hint">{t('vector, for Inkscape')}</span>
        <button type="button" className="btn" data-testid="export-svg" onClick={() => run('svg')}>{t('File')}</button>
        <button type="button" className="btn" data-testid="copy-svg" title={t('The SVG code, to paste into Inkscape')} onClick={() => {
          onClose();
          copySvgCode(editor, { background: background ? '#ffffff' : null, selectionOnly });
        }}>{t('Copy')}</button>
      </div>
      <div className="item pair">
        PNG<span className="hint">{t('4× resolution')}</span>
        <button type="button" className="btn" data-testid="export-png" onClick={() => run('png')}>{t('File')}</button>
        <button type="button" className="btn" data-testid="copy-picture" title={t('Copy as picture') + ' (' + t('Ctrl+Shift+C') + ')'} onClick={() => {
          onClose();
          copyPicture(editor, { background: background ? '#ffffff' : null });
        }}>{t('Copy')}</button>
        {/* (a phone, a tablet: to another app at once, not into Downloads) */}
        {COARSE && canShareFiles() && (
          <button type="button" className="btn" data-testid="share-picture" title={t('PNG, to another app')} onClick={() => {
            onClose();
            sharePicture(editor, { background: background ? '#ffffff' : null, selectionOnly });
          }}>{t('Share')}</button>
        )}
      </div>
      <button type="button" className="item" data-testid="print" onClick={() => {
        onClose();
        printDrawing(editor, { selectionOnly });
      }}>{t('PDF / Print…')}<span className="hint">{t('Save as PDF in the print window')}</span></button>
      <label className="item"><input type="checkbox" checked={background} onChange={(e) => setBackground(e.target.checked)} />{t('White background')}</label>
      <hr />
      <button type="button" className="item" data-testid="copy-link" onClick={() => {
        onClose();
        copyLink(editor);
      }}>{t('Copy link')}<span className="hint">{t('the drawing inside the link')}</span></button>
      {onEmbed && (
        <button type="button" className="item" data-testid="embed" onClick={() => {
          onClose();
          onEmbed();
        }}>{t('Embed in a page…')}<span className="hint">{t('olomol in your own page')}</span></button>
      )}
      <hr />
      <div className="title">{t('Structure file')}</div>
      {Object.entries(FORMATS).filter(([, { held }]) => !held).map(([format, { label, ext }]) => {
        // (what of this drawing the format can't hold, said before it is picked)
        const lost = lostIn(editor.doc, format, selectionOnly && editor.selection.size ? [...new Set([...editor.selection, ...editor.selectedAtoms()])] : null);
        return (
          <button key={format} type="button" className="item" data-testid={`export-${format}`} onClick={() => run(format)}>
            <span className="format">{label}{lost.length > 0 && <span className="lost">{t('without {what}', { what: lost.join(', ') })}</span>}</span>
            <span className="hint">.{ext}</span>
          </button>
        );
      })}
      <hr />
      <label className="item"><input type="checkbox" checked={selectionOnly} onChange={(e) => setSelectionOnly(e.target.checked)} />{t('Only the selection')}</label>
    </Popover>
  );
}

// 20×20 line icons for the align actions: boxes are the objects.
const box = (x, y, w, h) => <rect x={x} y={y} width={w} height={h} rx="1" />;
const dashed = { strokeDasharray: '2 1.5' };
const centresH = <>{box(2, 6, 3, 8)}{box(7.5, 6, 5, 8)}{box(15, 6, 3, 8)}<path d="M3.5 2.5v2M10 2.5v2M16.5 2.5v2M3.5 15.5v2M10 15.5v2M16.5 15.5v2" /></>;
const gapsH = <>{box(1.5, 5, 3, 10)}{box(7.5, 5, 5, 10)}{box(15.5, 5, 3, 10)}<path d="M5.3 10h1.4M13.3 10h1.4" /></>;
const ALIGN_ICONS = {
  left: <><path d="M3 2v16" />{box(5, 4, 11, 4)}{box(5, 12, 6, 4)}</>,
  centre: <><path d="M10 2v16" {...dashed} />{box(3.5, 4, 13, 4)}{box(6.5, 12, 7, 4)}</>,
  right: <><path d="M17 2v16" />{box(4, 4, 11, 4)}{box(9, 12, 6, 4)}</>,
  top: <><path d="M2 3h16" />{box(4, 5, 4, 11)}{box(12, 5, 4, 6)}</>,
  middle: <><path d="M2 10h16" {...dashed} />{box(4, 3.5, 4, 13)}{box(12, 6.5, 4, 7)}</>,
  bottom: <><path d="M2 17h16" />{box(4, 4, 4, 11)}{box(12, 9, 4, 6)}</>,
  'centres-x': centresH,
  'gaps-x': gapsH,
  'centres-y': <g transform="rotate(90 10 10)">{centresH}</g>,
  'gaps-y': <g transform="rotate(90 10 10)">{gapsH}</g>,
  grid: <>{box(3, 3, 5.5, 5.5)}{box(11.5, 3, 5.5, 5.5)}{box(3, 11.5, 5.5, 5.5)}{box(11.5, 11.5, 5.5, 5.5)}</>,
};
const ALIGN_ROWS = [
  [t('Align'), [['left', t('Align left edges')], ['centre', t('Align centres (horizontally)')], ['right', t('Align right edges')],
    ['top', t('Align top edges')], ['middle', t('Align middles (vertically)')], ['bottom', t('Align bottom edges')]]],
  [t('Space evenly'), [['centres-x', t('Horizontally: equal distances between centres')], ['gaps-x', t('Horizontally: equal gaps')],
    ['centres-y', t('Vertically: equal distances between centres')], ['gaps-y', t('Vertically: equal gaps')]]],
];

export const AlignIcon = ({ action }) => (
  <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
    {ALIGN_ICONS[action]}
  </svg>
);

// How wide a row of a scheme in rows may be (drawing units): the canvas as the window shows it, less the rail and the
// panel at its sides
export function rowWidth(editor) {
  const canvas = document.querySelector('[data-testid="canvas"]')?.getBoundingClientRect();
  return Math.max(8, ((canvas?.width ?? 1200) - 380) / editor.view.scale);
}

// A reaction cycle of the scheme, laid out round its circle (in the panel, Inspector: the scheme selected): turned
// round like a ferris wheel, each molecule upright (the slider; let go, it springs back to 0, as a 3D model's), its
// circle made larger (Size: from the smallest it can be, 100 %, to three times that), one step round either way, its
// way round (clockwise or not: laid out again). Each change one undo step.
const DEG = Math.PI / 180;
// A slider's slide one undo step: the checkpoint at its first change, not as it is pressed (a tap that moves nothing,
// Tab or Shift on it: no empty step, the redo kept), until it is let go (slideDone: up, cancelled, left). Held arrow
// keys one step too.
export function slideStep(editor, input) {
  if (input.dataset.sliding) return;
  editor.checkpoint();
  input.dataset.sliding = '1';
}
export function slideDone(input) {
  delete input.dataset.sliding;
}
export function CycleControls({ editor, found, ids }) {
  const [angle, setAngle] = useState(0);
  // (while the slider is dragged: the cycle as found when it started, and how far it has turned it)
  const drag = useRef(null);
  const now = () => selectedCycle(editor, schemeIds(editor) ?? ids) ?? found;
  // (while Size is dragged: the cycle as found when it started, its middle staying put)
  const sizing = useRef(null);
  const size = cycleSize(editor.scene, now());
  const largest = Math.max(3 * size.least, size.now);
  const letGo = () => {
    if (drag.current) settleCycle(editor, now());
    drag.current = null;
    setAngle(0);
  };
  return (
    <section data-testid="cycle-section">
      <h3>{t('Cycle')}</h3>
      <div className="turns cycle">
      <label className="row slider" title={t('Turn the cycle round its middle like a ferris wheel: each molecule goes round, upright')}>
        <span className="name">{t('Turn')}</span>
        <input type="range" min={-180} max={180} step={1} value={angle} data-testid="cycle-turn"
          onChange={(e) => {
            slideStep(editor, e.currentTarget);
            const value = Number(e.target.value);
            drag.current ??= { cycle: now(), at: 0 };
            turnCycle(editor, drag.current.cycle, (value - drag.current.at) * DEG);
            editor.touched();
            drag.current.at = value;
            setAngle(value);
          }}
          onKeyUp={(e) => { slideDone(e.currentTarget); letGo(); }} onPointerUp={(e) => { slideDone(e.currentTarget); letGo(); e.currentTarget.blur(); }}
          onPointerCancel={(e) => { slideDone(e.currentTarget); letGo(); }} onBlur={(e) => { slideDone(e.currentTarget); letGo(); }} />
        <span className="small value">{angle}°</span>
      </label>
      <label className="row slider" title={t('How large the circle is: 100 % as small as the molecules and arrows allow')}>
        <span className="name">{t('Size')}</span>
        <input type="range" min={size.least} max={largest} step={(largest - size.least) / 200} value={size.now} data-testid="cycle-size"
          onChange={(e) => {
            slideStep(editor, e.currentTarget);
            sizing.current ??= now();
            resizeCycle(editor, sizing.current, Number(e.target.value));
          }}
          onKeyUp={(e) => { slideDone(e.currentTarget); sizing.current = null; }} onPointerUp={(e) => { slideDone(e.currentTarget); sizing.current = null; e.currentTarget.blur(); }}
          onPointerCancel={(e) => { slideDone(e.currentTarget); sizing.current = null; }} onBlur={(e) => { slideDone(e.currentTarget); sizing.current = null; }} />
        <span className="small value">{Math.round((100 * size.now) / size.least)} %</span>
      </label>
      </div>
      <div className="row">
        <span className="name">{t('One step')}</span>
        <button type="button" className="btn" onClick={() => stepCycle(editor, false, now())} title={t('Each molecule one place round, anticlockwise')} data-testid="cycle-anticlockwise"><span style={{ display: 'inline-flex', transform: 'scaleX(-1)' }}>{icons.stepClockwise}</span></button>
        <button type="button" className="btn" onClick={() => stepCycle(editor, true, now())} title={t('Each molecule one place round, clockwise')} data-testid="cycle-clockwise">{icons.stepClockwise}</button>
      </div>
      {/* (laid out again running that way: two buttons, one row) */}
      <div className="row">
        <span className="name">{t('Runs')}</span>
        <button type="button" className="btn" onClick={() => rearrangeCycle(editor, now(), true)} title={t('clockwise')} aria-label={t('clockwise')} data-testid="cycle-runs-clockwise">{icons.cycleRuns}</button>
        <button type="button" className="btn" onClick={() => rearrangeCycle(editor, now(), false)} title={t('anticlockwise')} aria-label={t('anticlockwise')} data-testid="cycle-runs-anticlockwise"><span style={{ display: 'inline-flex', transform: 'scaleX(-1)' }}>{icons.cycleRuns}</span></button>
      </div>
    </section>
  );
}

// Stays open, so several actions can follow each other.
export function AlignMenu({ editor, anchor, onClose }) {
  const [columns, setColumns] = useState('');
  const [gap, setGap] = useState('');
  const [rows, setRows] = useState(rowsChoice.rows ? String(rowsChoice.rows) : ''); // (how many; empty: as the window needs)
  const [z, setZ] = useState(rowsChoice.z); // (snake, or every row left to right: Z)
  const run = (action) => align(editor, action, Number(columns) || 0, gap === '' || !(Number(gap) >= 0) ? GRID_GAP : Number(gap));
  // A reaction scheme: the selection's, or (nothing selected) every one on the page (schemeIds). Arranged by hand, as
  // drawn: its molecules as nodes to drag (the graph tool); or laid out first, then arranged by hand
  const scheme = () => {
    const ids = schemeIds(editor);
    if (!ids) editor.say(t('Draw a reaction scheme first: molecules with reaction arrows between them.'));
    return ids;
  };
  const byHand = (ids) => editor.setTool({ name: 'graph', ids: [...ids] });
  const layOut = (how) => {
    const ids = scheme();
    if (!ids) return;
    editor.select([...ids]);
    how();
    byHand(schemeIds(editor) ?? ids);
  };
  // (a number typed in the grid's fields: Enter arranges the grid, as the button beside them)
  const gridOnEnter = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    run('grid');
  };
  const inRows = (count = rows, zRows = z) => layOut(() => {
    rowsChoice.rows = Number(count) > 0 ? Math.round(Number(count)) : 0;
    rowsChoice.z = zRows;
    snakeReaction(editor, rowWidth(editor));
  });
  return (
    <Popover anchor={anchor} onClose={onClose}>
      <div className="title">{t('Reaction scheme')}</div>
      <button type="button" className="item" data-testid="hand-arrange"
        onClick={() => {
          const all = arrangeIds(editor);
          if (!all) {
            editor.say(t('Nothing to arrange: draw some molecules first.'));
            return;
          }
          byHand(all);
          onClose();
        }}
        title={t('Your drawing as it is, its molecules as nodes to drag, the reaction arrows between them following as drawn; each snaps level with another or under one, an arrow between two standing level or one under the other straight (Esc: done). Nothing selected: everything on the page')}>
        {icons.handGraph} {t('Arrange by hand')}<span className="hint">{t('as drawn')}</span>
      </button>
      <div className="title">{t('Lay out, then by hand')}</div>
      <button type="button" className="item" data-testid="align-row" onClick={() => layOut(() => alignReaction(editor))}>
        {icons.alignReaction} {t('One row')}
      </button>
      <div className="row" style={{ padding: 0 }}>
        <button type="button" className="item" style={{ flex: 1 }} onClick={() => inRows()} data-testid="align-snake"
          title={t('A long scheme in rows, as many as set (empty: as many as the window needs), broken where they come out most evenly wide; what branches off beside its step; nothing turned or redrawn')}>
          {icons.snakeReaction} {t('In rows')}
        </button>
        <input className="field" type="number" min="1" placeholder={t('auto')} value={rows} onChange={(e) => setRows(e.target.value)} data-testid="align-snake-rows" style={{ width: 62, marginRight: 8 }}
          title={t('How many rows (empty: as many as the window needs); Enter lays it out so')}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            inRows();
          }} />
      </div>
      <div className="row" style={{ padding: '0 10px 4px' }} title={t('Snake: the next row back the other way, the arrow between them turned down. Z: every row left to right, as text is read, the arrow where a row breaks at its end')}>
        <span className="small">{t('Rows run')}</span>
        <Choice value={z ? 'z' : 'snake'} options={[['snake', t('Snake ⤸')], ['z', t('Z, left to right')]]} onChange={(v) => { setZ(v === 'z'); rowsChoice.z = v === 'z'; }} />
      </div>
      <button type="button" className="item" onClick={() => layOut(() => arrangeCycle(editor))} data-testid="align-cycle"
        title={t('A reaction network from its arrows: each cycle round a circle of its own, its arrows bent along it, a shortcut as a lane inside, what goes in or out outside, a network without a cycle as a tree; molecules only moved, never turned')}>
        {icons.cycleReaction} {t('Network')}<span className="hint">{t('cycles round, branches beside')}</span>
      </button>
      <hr />
      {ALIGN_ROWS.map(([title, actions]) => (
        <div key={title}>
          <div className="title">{title}</div>
          <div className="row" style={{ padding: '0 6px' }}>
            {actions.map(([action, label]) => (
              <button key={action} type="button" className="btn" title={label} aria-label={label} onClick={() => run(action)}><AlignIcon action={action} /></button>
            ))}
          </div>
        </div>
      ))}
      <div className="title">{t('Grid')}</div>
      <div className="row" style={{ padding: '0 6px 4px' }}>
        <span className="small">{t('Columns')}</span>
        <input className="field" type="number" min="1" placeholder={t('auto')} value={columns} onChange={(e) => setColumns(e.target.value)} onKeyDown={gridOnEnter} data-testid="grid-columns" />
        <span className="small" title={t('Space between the cells, in bond lengths')}>{t('Gap')}</span>
        <input className="field" type="number" min="0" step="0.25" placeholder={String(GRID_GAP)} value={gap} onChange={(e) => setGap(e.target.value)}
          title={t('Space between the cells, in bond lengths')} data-testid="grid-gap" onKeyDown={gridOnEnter} />
        <button type="button" className="btn" title={t('Arrange in a grid')} aria-label={t('Arrange in a grid')} onClick={() => run('grid')}><AlignIcon action="grid" /></button>
      </div>
    </Popover>
  );
}

// (an option [key, what it shows, its name]: an icon shown, its name the tooltip and what a screen reader says)
export const Choice = ({ value, options, onChange }) => (
  <span className="seg">
    {options.map(([key, label, name]) => (
      <button key={key} type="button" className={value === key ? 'on' : ''} title={name} aria-label={name} onClick={() => onChange(key)}>{label}</button>
    ))}
  </span>
);

// Small flags for the language buttons (drawn here: flag emoji don't show on Windows).
const flag = (children) => <svg className="flag" viewBox="0 0 18 12" width="18" height="12" aria-hidden="true">{children}</svg>;
const FLAGS = {
  en: flag(<>
    <rect width="18" height="12" fill="#012169" />
    <path d="M0 0L18 12M18 0L0 12" stroke="#fff" strokeWidth="2.4" />
    <path d="M0 0L18 12M18 0L0 12" stroke="#c8102e" strokeWidth="0.9" />
    <path d="M9 0V12M0 6H18" stroke="#fff" strokeWidth="3.6" />
    <path d="M9 0V12M0 6H18" stroke="#c8102e" strokeWidth="2" />
  </>),
  cs: flag(<>
    <rect width="18" height="6" fill="#fff" />
    <rect y="6" width="18" height="6" fill="#d7141a" />
    <path d="M0 0L9 6L0 12Z" fill="#11457e" />
  </>),
  de: flag(<>
    <rect width="18" height="4" fill="#000" />
    <rect y="4" width="18" height="4" fill="#dd0000" />
    <rect y="8" width="18" height="4" fill="#ffce00" />
  </>),
};

export function SettingsMenu({ editor, anchor, onClose, theme, setTheme, onCustomStyle }) {
  const s = editor.settings;
  return (
    <Popover anchor={anchor} onClose={onClose} className="menu settings" closable>
      <div className="title">{t('Drawing')}</div>
      <div className="row" style={{ padding: '2px 10px' }} title={t("ACS: ChemDraw's ACS Document 1996 (bonds 14.4 pt, lines 0.6 pt, Arial 10 pt); RSC: what the RSC asks (12.2 pt, 0.5 pt, Arial 7 pt); pictures then come out at that size. Slides: thicker, for a projector. Custom: sizes and font of your own. For this drawing (kept in its file)")}>
        <span className="name">{t('Style')}</span>
        <span className="seg" data-testid="style-choice">
          {[['screen', t('Screen')], ['acs', 'ACS'], ['rsc', 'RSC'], ['slides', t('Slides')]].map(([style, name]) => (
            <button key={style} type="button" className={editor.drawingStyle().style === style ? 'on' : ''} data-testid={`style-${style}`} onClick={() => editor.setDrawingStyle(style)}>{name}</button>
          ))}
          <button type="button" className={editor.drawingStyle().style === 'custom' ? 'on' : ''} data-testid="style-custom" onClick={() => {
            onClose();
            onCustomStyle?.();
          }}>{t('Custom…')}</button>
        </span>
      </div>
      {/* (charges and lone pairs: within the style, under it, whatever its preset (no journal's says which); kept in
          the drawing's file as its sizes are; carbons aren't, a drawing often has both kinds) */}
      <div className="row sub" style={{ padding: '2px 10px' }} title={t('For this drawing (kept in its file)')}>
        <span className="name">{t('Charges')}</span>
        <Choice value={editor.drawingStyle().charges ?? 'plain'} options={[['plain', '+ −'], ['circled', '⊕ ⊖']]} onChange={(charges) => editor.setDrawingLook({ charges })} />
      </div>
      <div className="row sub" style={{ padding: '2px 10px' }} title={t('For this drawing (kept in its file)')}>
        <span className="name">{t('Lone pairs')}</span>
        <Choice value={editor.drawingStyle().lonePairs ?? 'dots'} options={[['dots', t('Dots ··')], ['bars', t('Bars (Lewis)')]]} onChange={(lonePairs) => editor.setDrawingLook({ lonePairs })} />
      </div>
      <label className="row sub slider" style={{ padding: '2px 10px' }} title={t('Molecules drawn from 3D (Turn in 3D) and 3D models: how much paler their back is, a depth cue; at the left end, even. A molecule can be set even on its own in its panel, its 3D model with it. For this drawing (kept in its file)')}>
        <span className="name">{t('Depth cue')}</span>
        <input type="range" min={0} max={0.9} step={0.05} value={depthOf(editor.drawingStyle().depth)} data-testid="depth-cue"
          onChange={(e) => {
            // (one undo step a slide: a checkpoint as it starts, the style set as it goes)
            slideStep(editor, e.currentTarget);
            editor.doc.style = styleOf({ ...editor.drawingStyle(), depth: Number(e.target.value) });
            editor.touched();
          }}
          onKeyUp={(e) => slideDone(e.currentTarget)} onPointerCancel={(e) => slideDone(e.currentTarget)} onBlur={(e) => slideDone(e.currentTarget)}
          onPointerUp={(e) => { slideDone(e.currentTarget); e.currentTarget.blur(); }} />
        <span className="small value">{depthOf(editor.drawingStyle().depth) === 0 ? t('off') : `${Math.round(depthOf(editor.drawingStyle().depth) * 100)} %`}</span>
      </label>
      {/* (this drawing's style for new drawings too: only when it isn't already) */}
      {/* (its look as drawn, the settings' where it says none: compared whole) */}
      {JSON.stringify(styleOf({ ...editor.drawingStyle(), ...editor.drawingLook() })) !== JSON.stringify(editor.defaultStyle()) && (
        <div className="row" style={{ padding: '0 10px 2px' }}>
          <span className="name" />
          <span className="seg">
            <button type="button" data-testid="style-default" title={t('New drawings, and files that say no style, will be drawn in this style')}
              onClick={() => editor.setDefaultStyle({ ...editor.drawingStyle(), ...editor.drawingLook() })}>{t('Use for new drawings')}</button>
          </span>
        </div>
      )}
      <div className="row" style={{ padding: '2px 10px' }}>
        <span className="name">{t('Atom colours')}</span>
        <Choice value={editor.drawingLook().atomColors} options={[['element', t('By element')], ['mono', t('Black')]]} onChange={(atomColors) => editor.setDrawingLook({ atomColors })} />
      </div>
      <div className="row" style={{ padding: '2px 10px' }} title={t('All C: every carbon written (CH₃, CH₂, CH), for those who don\'t yet read a corner as a carbon')}>
        <span className="name">{t('Carbons')}</span>
        <Choice value={{ ends: 'on', line: 'off', all: 'all' }[editor.drawingLook().carbons]} options={[['on', 'CH₃'], ['off', t('line')], ['all', t('All C')]]}
          onChange={(v) => editor.setDrawingLook({ carbons: { on: 'ends', off: 'line', all: 'all' }[v] })} />
      </div>
      <div className="row" style={{ padding: '2px 10px' }}>
        <span className="name">{t('Aromatic')}</span>
        <Choice value={editor.drawingLook().aromatic} options={[['circle', t('Circle')], ['dashed', t('Dashed')]]} onChange={(aromatic) => editor.setDrawingLook({ aromatic })} />
      </div>
      <div className="row" style={{ padding: '2px 10px' }} title={t('Coordination (dative) bonds in the page: arrows from the donor, or plain lines as complexes are often drawn; with depth they are wedges either way')}>
        <span className="name">{t('Coordination')}</span>
        <Choice value={editor.drawingLook().coordination} options={[['arrow', '→'], ['line', t('Line')]]} onChange={(coordination) => editor.setDrawingLook({ coordination })} />
      </div>
      <div className="row" style={{ padding: '2px 10px' }} title={t('The invisible links that make molecules one compound (One compound in the panel), on screen only')}>
        <span className="name">{t('Links')}</span>
        <Choice value={s.showLinks ? 'on' : 'off'} options={[['off', t('hidden')], ['on', t('shown')]]} onChange={(v) => editor.setSettings({ showLinks: v === 'on' })} />
      </div>
      <div className="row" style={{ padding: '2px 10px' }}>
        <span className="name">{t('New arrows')}</span>
        <Swatches value={s.arrowColor ?? null} onPick={(arrowColor) => editor.setSettings({ arrowColor })} />
      </div>
      <hr />
      <div className="title">{t('Window')}</div>
      <div className="row" style={{ padding: '2px 10px' }}>
        <span className="name">{t('Language')}</span>
        {/* the page loads again in the new language; the drawing and the view are kept */}
        <span className="seg languages">
          {LANGUAGES.map(([code, name]) => (
            <button key={code} type="button" className={language === code ? 'on' : ''} title={name} aria-label={name} data-testid={`language-${code}`}
              onClick={() => {
                if (code === language) return;
                pickLanguage(code);
                reloadKeepingView(editor);
              }}>
              {FLAGS[code]}{code.toUpperCase()}
            </button>
          ))}
        </span>
      </div>
      <div className="row" style={{ padding: '2px 10px' }}>
        <span className="name">{t('Theme')}</span>
        <Choice value={theme} options={[['auto', icons.themeAuto, t('Auto: as the system')], ['light', icons.sun, t('Light')], ['dark', icons.moon, t('Dark')]]} onChange={setTheme} />
      </div>
      <div className="row" style={{ padding: '2px 10px' }} title={t("Simple: the icons in lines. Duotone: their shapes also tinted, as in Inkscape: grey (the lines' colour) or olomol's blue. Kept in this browser")} data-testid="icon-style">
        <span className="name">{t('Icons')}</span>
        <Choice value={iconStyle()} options={[['simple', icons.styleSimple, t('Simple')], ['duotone', icons.styleGrey, t('Duotone, grey')], ['blue', icons.styleBlue, t('Duotone, blue')]]} onChange={(style) => {
          setIconStyle(style);
          editor.emit();
        }} />
      </div>
      <div className="row" style={{ padding: '2px 10px' }} title={t('Bigger buttons, hints in taps and controls for a finger. Auto: when the screen says a finger is its main pointer (a touch laptop or a classroom panel may not: On). Kept in this browser')}>
        <span className="name">{t('Touch layout')}</span>
        <Choice value={touchMode} options={[['auto', t('Auto')], ['on', t('On')], ['off', t('Off')]]} onChange={(mode) => {
          setTouchMode(mode);
          editor.emit();
        }} />
      </div>
      <div className="row" style={{ padding: '2px 10px' }} title={t('Short animations, as of a ring flip; off: a change shows at once')}>
        <span className="name">{t('Animations')}</span>
        <Choice value={editor.animationsOn() ? 'on' : 'off'} options={[['on', t('On')], ['off', t('Off')]]} onChange={(v) => editor.setSettings({ animations: v === 'on' })} />
      </div>
      <div className="row" style={{ padding: '2px 10px 6px' }}>
        <span className="name">{t('Debug')}</span>
        <Choice value={editor.debug ? 'on' : 'off'} options={[['off', t('Off')], ['on', t('On')]]} onChange={(v) => editor.setDebug(v === 'on')} />
      </div>
    </Popover>
  );
}

// Colours offered for atoms, bonds, arrows and text: dark enough for
// paper, apart enough to tell apart.
export const PALETTE = [
  ['#000000', t('black')], ['#d40000', t('red')], ['#0044cc', t('blue')], ['#008800', t('green')], ['#e06000', t('orange')],
  ['#7a00b0', t('purple')], ['#0b8a8a', t('teal')], ['#c2185b', t('magenta')], ['#8d6e63', t('brown')], ['#78909c', t('grey')],
];

// Soft colours for highlights (RDKit's are like these), light enough for
// black bonds and labels on top.
export const HIGHLIGHTS = [
  ['#ffb3b3', t('Red highlight')], ['#ffd59e', t('Orange highlight')], ['#fff09a', t('Yellow highlight')], ['#b9e8b0', t('Green highlight')],
  ['#b5dcff', t('Blue highlight')], ['#d9bdff', t('Purple highlight')], ['#ffbde4', t('Pink highlight')], ['#dcdcdc', t('Grey highlight')],
];

// The colours used last (of `list`, see colors.js) that aren't in the palette, as [colour, name].
export const recentExtras = (palette = PALETTE, list = 'paint') => recentColors(list).filter((c) => !palette.some(([p]) => p === c)).slice(0, 4).map((c) => [c, c]);

export function Swatches({ value, onPick, allowNone = true, palette = PALETTE, custom = true, list = 'paint', noneTitle = t('Default colour') }) {
  const [picker, setPicker] = useState(null); // the rainbow button, while the picker is open
  const shown = custom ? [...palette, ...recentExtras(palette, list)] : palette;
  const other = value && !shown.some(([c]) => c === value);
  return (
    <div className="swatches">
      {allowNone && <button type="button" className={`swatch none${value == null ? ' on' : ''}`} title={noneTitle} aria-label={noneTitle} onClick={() => onPick(null)} />}
      {shown.map(([color, name]) => (
        <button key={color} type="button" className={`swatch${value === color ? ' on' : ''}`} style={{ background: color }} title={name} aria-label={name} onClick={() => onPick(color)} />
      ))}
      {custom && (
        <button type="button" className={`swatch custom${other ? ' on' : ''}`} title={t('More colours, or a colour code')} aria-label={t('More colours, or a colour code')}
          data-testid="more-colours" onClick={(e) => setPicker(picker ? null : e.currentTarget)} />
      )}
      {picker && <ColorPicker anchor={picker} value={value} list={list} onClose={() => setPicker(null)} onPick={(color, step) => {
        if (!step) setPicker(null);
        onPick(color, step);
      }} />}
    </div>
  );
}

// More colours, all in one: the ones used last, a grid by hue and lightness (a click takes one), sliders that mix
// one from the colour now (hue, saturation and lightness, or red, green and blue: taken live as they move, one undo
// step) and a colour code (#c05, #cc0055, rgb(…), a name; Enter or OK takes it). Whatever is picked is remembered for
// next time, in `list` (highlights apart). `onPick(colour, step)`: `step` while the sliders move (the colour taken,
// the picker staying open), none when it is picked for good (the picker closes).
const MIXER_KEY = 'olomol-mixer';
export function ColorPicker({ anchor, value, onPick, onClose, side = 'below', list = 'paint' }) {
  const start = parseColor(value ?? '') ?? (list === 'highlight' ? '#ffd59e' : '#0044cc');
  const [text, setText] = useState(value ?? '');
  const [channels, setChannels] = useState(() => hslOf(start)); // (hue, saturation, lightness: kept so, a grey keeps its hue)
  const [mode, setMode] = useState(() => {
    try {
      return localStorage.getItem(MIXER_KEY) === 'rgb' ? 'rgb' : 'hsl';
    } catch {
      return 'hsl'; // (storage refused: a sandboxed embedding page, cookies blocked)
    }
  });
  const step = useRef({}); // (this picker's slider changes: one undo step)
  const mixed = useRef(null);
  const typed = parseColor(text);
  const pick = (color) => {
    rememberColor(color, list);
    // (the colour the sliders gave already taken: only closing)
    if (color === mixed.current) onClose();
    else onPick(color);
  };
  const close = () => {
    if (mixed.current) rememberColor(mixed.current, list);
    onClose();
  };
  const mix = (next) => {
    const color = hexOfHsl(next);
    setChannels(next);
    setText(color);
    mixed.current = color;
    onPick(color, step.current);
  };
  const current = hexOfHsl(channels);
  const rgb = rgbOf(current);
  const [h, sat, l] = channels;
  const stops = (colours) => `linear-gradient(to right, ${colours.join(', ')})`;
  const sliders = mode === 'hsl'
    ? [['H', t('Hue'), 360, h, stops([0, 60, 120, 180, 240, 300, 360].map((x) => hexOfHsl([x, sat, l])))],
      ['S', t('Saturation'), 100, sat, stops([hexOfHsl([h, 0, l]), hexOfHsl([h, 100, l])])],
      ['L', t('Lightness'), 100, l, stops(['#000000', hexOfHsl([h, sat, 50]), '#ffffff'])]]
    : [0, 1, 2].map((k) => [['R', 'G', 'B'][k], [t('Red'), t('Green'), t('Blue')][k], 255, rgb[k],
      stops([0, 255].map((v) => hexOfRgb(rgb.map((c, j) => (j === k ? v : c)))))]);
  const slide = (k, v) => {
    if (mode === 'hsl') return mix(channels.map((c, j) => (j === k ? v : c)));
    const next = hslOf(hexOfRgb(rgb.map((c, j) => (j === k ? v : c))));
    // (a grey has no hue of its own: the one it had kept)
    mix(next[1] ? next : [h, next[1], next[2]]);
  };
  const recent = recentColors(list);
  return (
    <Popover anchor={anchor} onClose={close} side={side} className="menu color-picker">
      {recent.length > 0 && (
        <>
          <div className="title">{t('Used last')}</div>
          <div className="grid">
            {recent.map((c) => <button key={c} type="button" className={`swatch${value === c ? ' on' : ''}`} style={{ background: c }} title={c} aria-label={c} onClick={() => pick(c)} />)}
          </div>
        </>
      )}
      <div className="title">{t('Colours')}</div>
      <div className="grid">
        {COLOR_GRIDS[list].flat().map((c) => <button key={c} type="button" className={`cell${value === c ? ' on' : ''}`} style={{ background: c }} title={c} aria-label={c} onClick={() => pick(c)} />)}
      </div>
      <div className="mixer" data-testid="colour-mixer">
        <div className="seg" role="group" aria-label={t('Mix by')}>
          {[['hsl', 'HSL', t('Hue, saturation, lightness')], ['rgb', 'RGB', t('Red, green, blue')]].map(([key, name, title]) => (
            <button key={key} type="button" className={mode === key ? 'on' : ''} aria-pressed={mode === key} title={title}
              onClick={() => {
                setMode(key);
                try {
                  localStorage.setItem(MIXER_KEY, key);
                } catch {} // (not kept for next time, then)
              }}>{name}</button>
          ))}
        </div>
        {sliders.map(([name, title, max, v, track], k) => (
          <label key={name} className="mix-row" title={title}>
            <span className="mix-name">{name}</span>
            <input type="range" min={0} max={max} step={1} value={v} aria-label={title} data-testid={`mix-${name}`} style={{ '--track': track }}
              onChange={(e) => slide(k, Number(e.target.value))} />
            <span className="mix-value">{Math.round(v)}</span>
          </label>
        ))}
      </div>
      <div className="row code">
        <span className="swatch" style={{ background: typed ?? 'transparent' }} />
        <input className="field" value={text} placeholder="#cc0055" spellCheck={false} autoCapitalize="none" autoCorrect="off" data-testid="colour-code" aria-label={t('Colour code')}
          title={t('A colour code: #cc0055, #c05, rgb(204, 0, 85) or a name (teal); Enter takes it')} autoFocus={!COARSE}
          onChange={(e) => {
            setText(e.target.value);
            const color = parseColor(e.target.value);
            if (color) setChannels(hslOf(color));
          }} onKeyDown={(e) => e.key === 'Enter' && typed && pick(typed)} />
        <button type="button" className="btn" disabled={!typed} onClick={() => pick(typed)}>{t('OK')}</button>
      </div>
    </Popover>
  );
}
