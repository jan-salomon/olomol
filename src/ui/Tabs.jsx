// The drawings open, as tabs under the top bar (ui/tabs.js): shown once there are two, the drawing's name then on
// its tab only (the top bar's name field gone). A click shows one, a double click on the one in front renames it,
// its × or a middle click closes it (asking first if it has unsaved changes), + makes a new drawing at the end; a
// right click opens its menu (Duplicate drawing, Rename, Close); a
// tab dragged along the others moves among them as the pointer passes their middles (a finger: held still a
// moment first, then dragged; a swipe scrolls the strip; held and let go: its menu). The dot: changes not in its
// file yet, where its × is (the × there while the pointer is on the tab, and on the one in front if saved). Not while a window on the drawing is open (Redraw, Turn in 3D), a text is typed or a
// drag goes on: those belong to the drawing in front.
import { useEffect, useRef, useState } from 'react';
import { saveFile } from './actions.js';
import { canSwitch, closeTab, duplicateTab, moveTab, newTab, showTab, shownTitle } from './tabs.js';
import { isNewTitle, newTitle } from '../editor/editor.js';
import { icons } from './icons.jsx';
import { Popover } from './Menus.jsx';
import { COARSE } from './pointer.js';
import { t } from '../i18n/i18n.js';

const HOLD = 300; // ms a finger rests on a tab before it drags

export function Tabs({ editor, blocked }) {
  const strip = useRef(null);
  const drag = useRef(null); // { id, x, y, moved, touch, ready, timer, el }: a tab held down, whether it has been dragged (then no click); a finger: ready once held still long enough
  // (a finger's hold or a drag let go: until then, the click the browser may still send after it is no click; the hold
  // ends, letGo, before that click comes)
  const noClickUntil = useRef(0);
  const [renaming, setRenaming] = useState(null); // the drawing id whose tab is being renamed
  const [menu, setMenu] = useState(null); // { id, x, y }: a tab's right-click menu
  const shown = editor.tabs.length > 1;
  // (a finger dragging a tab, held first: the strip not scrolled under it; only a touchmove not passive can stop that)
  useEffect(() => {
    const el = strip.current;
    if (!el) return undefined;
    const hold = (e) => {
      if (drag.current?.ready && e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchmove', hold, { passive: false });
    return () => el.removeEventListener('touchmove', hold);
  }, [shown]);
  if (!shown) return null;
  // a name typed on the tab: the drawing's (empty: the name it had)
  const rename = (value) => {
    const name = value.trim();
    if (name) editor.title = name;
    else if (!isNewTitle(editor.title)) editor.title = editor.title || newTitle();
    setRenaming(null);
    editor.emit();
  };
  // the position the pointer is at among the tabs: the number of other tabs whose middle is left of it
  const placeAt = (x, id) => [...strip.current.querySelectorAll('.tab')].filter((tab) => tab.dataset.id !== id)
    .filter((tab) => {
      const box = tab.getBoundingClientRect();
      return box.left + box.width / 2 < x;
    }).length;
  const letGo = () => {
    const held = drag.current;
    if (!held) return;
    clearTimeout(held.timer);
    held.el?.classList.remove('lifted');
    setTimeout(() => {
      if (drag.current === held) drag.current = null;
    });
  };
  const down = (e, id) => {
    if (e.button !== 0 || e.target.closest('.close')) return;
    if (e.pointerType === 'touch') {
      // (a finger: a swipe scrolls the strip, so a tab is held still a moment before it drags)
      const held = { id, x: e.clientX, y: e.clientY, moved: false, touch: true, ready: false, el: e.currentTarget };
      held.timer = setTimeout(() => {
        held.ready = true;
        held.el.classList.add('lifted');
      }, HOLD);
      drag.current = held;
      return;
    }
    drag.current = { id, x: e.clientX, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    const held = drag.current;
    if (!held) return;
    if (held.touch && !held.ready) {
      if (Math.hypot(e.clientX - held.x, e.clientY - held.y) > 8) { // (a swipe: the strip scrolls)
        clearTimeout(held.timer);
        drag.current = null;
      }
      return;
    }
    if (!held.moved && Math.abs(e.clientX - held.x) < 6) return; // (a click wobbles a little)
    held.moved = true;
    // (near an end of a strip wider than the screen: it scrolls along)
    const box = strip.current.getBoundingClientRect();
    if (e.clientX < box.left + 32) strip.current.scrollLeft -= 12;
    else if (e.clientX > box.right - 32) strip.current.scrollLeft += 12;
    moveTab(editor, held.id, placeAt(e.clientX, held.id));
  };
  const up = (e) => {
    const held = drag.current;
    // (a finger held on a tab and let go: its menu, the browser's long press menu not waited for)
    if (held?.touch && held.ready && !held.moved && !off) setMenu({ id: held.id, x: e.clientX, y: e.clientY });
    if (held?.ready || held?.moved) noClickUntil.current = performance.now() + 600;
    letGo();
  };
  const off = blocked || !canSwitch(editor);
  const close = (id) => closeTab(editor, id, { save: () => saveFile(editor) });
  return (
    <div ref={strip} className={`glass tabs${off ? ' off' : ''}`} role="tablist" aria-label={t('Open drawings')} data-testid="tabs">
      {editor.tabs.map((tab, index) => {
        const front = tab.id === editor.drawingId;
        const title = shownTitle(front ? editor.title : tab.title);
        const unsaved = front ? editor.unsaved : tab.unsaved;
        const file = front ? editor.file : tab.own?.file;
        return (
          <div key={tab.id} className={`tab${front ? ' front' : ''}${unsaved ? ' unsaved' : ''}${drag.current?.moved && drag.current.id === tab.id ? ' dragged' : ''}`} role="tab" aria-selected={front}
            data-testid={`tab-${index}`} data-id={tab.id}
            title={`${file ? t('{name}: {file}', { name: title, file: file.name }) : t('{name}: not saved in a file yet', { name: title })}${front ? `\n${t('Double-click to rename it')}` : ''}`}
            onDoubleClick={() => front && !off && setRenaming(tab.id)}
            onPointerDown={(e) => down(e, tab.id)} onPointerMove={move} onPointerUp={up} onPointerCancel={letGo}
            onClick={() => !off && !drag.current?.moved && !drag.current?.ready && performance.now() >= noClickUntil.current && showTab(editor, tab.id)}
            onAuxClick={(e) => {
              if (e.button === 1 && !off) close(tab.id);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              if (drag.current?.touch || e.nativeEvent.pointerType === 'touch') return; // (a finger: its menu when let go, up)
              if (!off) setMenu({ id: tab.id, x: e.clientX, y: e.clientY });
            }}>
            {renaming === tab.id && front ? (
              <input className="rename" autoFocus defaultValue={isNewTitle(editor.title) ? '' : editor.title} placeholder={t('New drawing')} spellCheck={false}
                size={Math.max(3, (isNewTitle(editor.title) ? t('New drawing') : editor.title).length)} aria-label={t('Name of the drawing (for its files)')} data-testid="tab-rename"
                onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  e.stopPropagation(); // (the drawing's keys are not the field's)
                  if (e.key === 'Enter') rename(e.currentTarget.value);
                  if (e.key === 'Escape') setRenaming(null);
                }}
                onBlur={(e) => renaming && rename(e.currentTarget.value)} />
            ) : <span className="name">{title}</span>}
            {/* (the dot and the × in one place: the dot until the pointer comes, then the ×) */}
            <span className="end">
              {unsaved && <span className="tab-dot" aria-label={t('Changes not saved in a file yet')} />}
              <button type="button" className="close" disabled={off} aria-label={t('Close {name}', { name: title })} data-testid={`tab-close-${index}`}
                onClick={(e) => {
                  e.stopPropagation();
                  close(tab.id);
                }}>{icons.close}</button>
            </span>
          </div>
        );
      })}
      {menu && editor.tabs.some((tab) => tab.id === menu.id) && (
        <Popover anchor={{ getBoundingClientRect: () => new DOMRect(menu.x, menu.y - 8, 0, 0), contains: () => false }}
          onClose={() => setMenu(null)} className="menu context-menu">
          {[
            ['duplicate', t('Duplicate drawing'), icons.duplicate, () => duplicateTab(editor, menu.id)],
            // (a touch screen: also moved a step at a time, a drag there needing a hold first)
            ...(COARSE ? [['left', t('Move left'), icons.moveLeft, () => moveTab(editor, menu.id, Math.max(0, editor.tabs.findIndex((tab) => tab.id === menu.id) - 1))],
              ['right', t('Move right'), icons.moveRight, () => moveTab(editor, menu.id, editor.tabs.findIndex((tab) => tab.id === menu.id) + 1)]] : []),
            ['rename', t('Rename'), icons.text, async () => {
              if (await showTab(editor, menu.id)) setRenaming(menu.id);
            }],
            ['close', t('Close'), icons.close, () => close(menu.id)],
          ].map(([key, label, icon, run]) => (
            <button key={key} type="button" className="item" data-testid={`tab-menu-${key}`} onClick={() => {
              setMenu(null);
              run();
            }}><span className="icon">{icon}</span>{label}</button>
          ))}
        </Popover>
      )}
      <button type="button" className="btn new-tab" disabled={off} title={t('New drawing')} aria-label={t('New drawing')} onClick={() => newTab(editor, { always: true })} data-testid="tab-new">+</button>
    </div>
  );
}
