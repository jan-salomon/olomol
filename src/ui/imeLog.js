// For testing on a device with no remote debugging: with ?imelog in the address, an on-screen log of what the
// on-screen keyboard sends a text being typed (composition, beforeinput, the field as drawn after each input) and of
// what olomol does with it (Canvas.jsx TextEditor). Found so: Gboard ends a word only when the caret moves.
const params = new URLSearchParams(location.search);
export const IME_LOG = params.has('imelog');

const lines = [];
let box = null;
const shown = (text) => JSON.stringify(text ?? '').replace(/​/g, '·');

export function imeLog(text) {
  if (!IME_LOG) return;
  if (lines.at(-1)?.endsWith(text)) return;
  lines.push(`${(performance.now() / 1000).toFixed(2)} ${text}`);
  if (lines.length > 16) lines.shift();
  if (!box) {
    box = document.createElement('pre');
    Object.assign(box.style, {
      position: 'fixed', left: '4px', top: '60px', zIndex: 99, maxWidth: 'calc(100vw - 8px)', margin: 0, padding: '4px',
      font: '11px/1.3 monospace', background: 'rgba(255,255,225,.94)', color: '#000', pointerEvents: 'none', whiteSpace: 'pre-wrap',
    });
    document.body.append(box);
  }
  box.textContent = lines.join('\n');
}

if (IME_LOG) {
  for (const type of ['compositionstart', 'compositionupdate', 'compositionend']) {
    document.addEventListener(type, (e) => imeLog(`${type.slice(11)} ${shown(e.data)}`), true);
  }
  document.addEventListener('beforeinput', (e) => imeLog(`before ${e.inputType} ${shown(e.data)}`), true);
  document.addEventListener('input', (e) => {
    if (e.target.isContentEditable) imeLog(`field ${shown(e.target.innerHTML.replace(/<br>/g, '⏎').slice(-60))}`);
  }, true);
}
