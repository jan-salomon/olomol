// Keyboard shortcuts. Over an atom, letters change its element (as in
// ChemDraw and Ketcher), + and − its charge, "." its unpaired electrons and
// ":" its lone pairs; over a bond, digits change its order (1 again and
// again: wedge, hashed wedge, plain, as in Ketcher); anywhere else the same
// keys choose a tool, and an element's letter the bond tool drawing that
// element (N: the next atoms are N). The table is also what the shortcut sheet (?) shows.
import { bracketAtoms, changeCharge, editText, growSelection, partSelected, radicalOnOff, selectMolecule, setBondOrder, setElement, toggleLonePairs, toolOnSelection } from '../editor/tools.js';
import { branchOfHit, deleteBranch, deleteObjects } from '../model/doc.js';
import { otherKekule } from '../editor/aromatic.js';
import { ringsOf } from '../render/scene.js';
import { isEndOn } from '../chem/newman.js';
import { smallerSide, turnOver } from '../arrange/align.js';
import { t } from '../i18n/i18n.js';
import { allowed, EMBEDDED, refusal } from '../features.js';
import { copyPicture, duplicateSelection, openFile, saveFile } from './actions.js';
import { stepTab } from './tabs.js';
import { groupSelection, ungroupSelection } from '../editor/grouping.js';

// A double bond's second line, from where it is drawn (+1 one side, -1 the other, 0 centred) to the next place (the
// panel's button; 2 again on a double bond)
const DOUBLE_SIDES = [[0, 'center'], [1, 'left'], [-1, 'right']];
export const nextDoubleSide = (shown) => DOUBLE_SIDES[(DOUBLE_SIDES.findIndex(([side]) => side === shown) + 1) % DOUBLE_SIDES.length][1];

export const ELEMENT_KEYS = { c: 'C', n: 'N', o: 'O', s: 'S', p: 'P', f: 'F', h: 'H', i: 'I', l: 'Cl', b: 'Br' };

export const TOOL_KEYS = {
  v: [{ name: 'flipOver' }, t('Flip over a bond (over a bond: at once, the smaller side; Shift+V: the larger)')],
  e: [{ name: 'erase' }, t('Erase (over something: delete it; with a selection: delete that)')],
  1: [{ name: 'bond', order: 1, stereo: '' }, t('Single bond (again: wedge, again: hashed wedge)')],
  2: [{ name: 'bond', order: 2, stereo: '' }, t('Double bond')],
  3: [{ name: 'bond', order: 3, stereo: '' }, t('Triple bond')],
  z: [{ name: 'chain' }, t('Chain (zigzag; after an element key: of that element)')],
  r: [{ name: 'ring', size: 6, aromatic: true }, t('Benzene (again: the next ring, 3 to 8)')],
  5: [{ name: 'ring', size: 5, aromatic: false }, t('Ring of {n}', { n: 5 })],
  6: [{ name: 'ring', size: 6, aromatic: false }, t('Ring of {n}', { n: 6 })],
  '+': [{ name: 'charge', delta: 1 }, t('Positive charge')],
  '-': [{ name: 'charge', delta: -1 }, t('Negative charge')],
  '.': [{ name: 'radical' }, t('Unpaired electron')],
  ':': [{ name: 'pairs' }, t('Lone pairs')],
  a: [{ name: 'curve', electrons: 2 }, t('Curved arrow (electron pair)')],
  x: [{ name: 'rxn', kind: 'forward' }, t('Reaction arrow (again: the next kind of arrow, then the "+" sign; Shift+X: the one before)')],
  q: [{ name: 'charge', delta: 1 }, t('Positive charge (Shift+Q: negative), as + and −: over an atom its charge')],
  w: [{ name: 'bond', order: 1, stereo: 'wedge' }, t('Wedge (again: hashed wedge)')],
  t: [{ name: 'text' }, t('Text (on a text, or with one selected: write in it)')],
  k: [{ name: 'bracket' }, t('Brackets')],
  d: [{ name: 'bond', order: 1, stereo: '', kind: 'dative' }, t('Dative bond (again: hydrogen bond, again: partial bond)')],
};

// What D does with the bond tool drawing one of these kinds, each time (and over a bond of one): dative,
// hydrogen bond, partial bond, dative again; the rail's order.
const KIND_CYCLE = { dative: 'hbond', hbond: 'partial', partial: 'dative' };

// What X does with the reaction arrow tool, each time (Shift+X the other way): the rail's arrows in its order, then
// the "+" sign (all a reaction scheme needs, on one key; Shift+X from another tool: the "+" at once)
const ARROW_CYCLE = ['forward', 'equilibrium', 'resonance', 'multistep', 'retro', 'failed', 'same', 'dipole'];
const X_CYCLE = [...ARROW_CYCLE.map((kind) => ({ name: 'rxn', kind })), { name: 'plus' }];

// What Shift+F picks each time: the projection tools, as the top bar's button has them
// (Fischer first, F for it; each next to the one it turns into: Fischer and zigzag, Newman and sawhorse, Haworth and the
// chair)
const PROJECTION_CYCLE = [['fischer', () => t('Fischer projection')], ['zigzag', () => t('Zigzag')], ['newman', () => t('Newman projection')],
  ['sawhorse', () => t('Sawhorse projection')], ['haworth', () => t('Haworth projection')], ['ringFlip', () => t('Ring flip')]];

// What W does to a single bond each time (Shift+W the other way): a wedge, hashed, both from the other end; no plain
// step (that is 1)
const WEDGE_STEPS = ['wedge', 'hash', 'wedge turned', 'hash turned'];

// What 1 does to a single bond, or to the single bond tool, each time.
const STEREO_CYCLE = { '': 'wedge', wedge: 'hash', hash: '' };

// 1 over a single bond, each time: plain, wedge, hashed wedge, then both from the other end (the bond's
// ends swapped: a wedge's narrow end is its first atom; bond.turned while that lasts), plain again;
// Shift+1 the other way round (one step back, past what was wanted).
const STEREO_STEPS = ['', 'wedge', 'hash', 'wedge turned', 'hash turned'];
function cycleStereo(bond, back = false) {
  const now = STEREO_STEPS.indexOf(`${bond.stereo ?? ''}${bond.turned ? ' turned' : ''}`.trim());
  const [stereo, turned] = STEREO_STEPS[(Math.max(0, now) + (back ? STEREO_STEPS.length - 1 : 1)) % STEREO_STEPS.length].split(' ');
  if (Boolean(turned) !== Boolean(bond.turned)) [bond.a, bond.b] = [bond.b, bond.a];
  bond.stereo = stereo;
  if (turned) bond.turned = true;
  else delete bond.turned;
}

// What R does with a ring tool chosen, each time: the rings in the rail's order.
const RING_CYCLE = [{ size: 6, aromatic: true }, ...[3, 4, 5, 6, 7, 8].map((size) => ({ size, aromatic: false }))];
function nextRing(tool) {
  const k = RING_CYCLE.findIndex((ring) => ring.size === tool.size && ring.aromatic === Boolean(tool.aromatic));
  return { name: 'ring', ...RING_CYCLE[(k + 1) % RING_CYCLE.length] };
}

// The key for a tool, for tooltips: "V", "1", "1 twice", or undefined.
export function keyOf(tool) {
  const same = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);
  const found = Object.entries(TOOL_KEYS).find(([, [t]]) => same(t, tool));
  if (tool.name === 'select') return 'Space';
  if (same(tool, { name: 'curve', electrons: 1 })) return t('Shift+A');
  if (same(tool, { name: 'charge', delta: 1 })) return 'Q';
  if (same(tool, { name: 'pairs' })) return 'G';
  if (same(tool, { name: 'radical' })) return t('Shift+G');
  if (same(tool, { name: 'charge', delta: -1 })) return t('Shift+Q');
  if (same(tool, { name: 'bond', order: 1, stereo: 'wedge' })) return 'W';
  if (same(tool, { name: 'bond', order: 1, stereo: 'hash' })) return t('W twice');
  if (tool.name === 'rxn' && ARROW_CYCLE.indexOf(tool.kind) > 0 && Object.keys(tool).length === 2) return t('X {n} times', { n: ARROW_CYCLE.indexOf(tool.kind) + 1 });
  if (same(tool, { name: 'plus' })) return t('Shift+X');
  if (same(tool, { name: 'bond', order: 1, stereo: '', kind: 'hbond' })) return t('D twice');
  if (same(tool, { name: 'bond', order: 1, stereo: '', kind: 'partial' })) return t('D three times');
  if (tool.name === 'ring' && !tool.aromatic && !found) return t('R {n} times', { n: [3, 4, 5, 6, 7, 8].indexOf(tool.size) + 2 });
  return found?.[0].toUpperCase();
}

// For the shortcut sheet: [section, [[keys, what]]].
export const SHORTCUTS = [
  [t('Over an atom'), [
    ['C N O S P F H I', t('change the element')],
    ['L, B', 'Cl, Br'],
    ['+ −', t('charge')],
    [t('Q, Shift+Q'), t('charge +1, −1 (again: +2, −2…)')],
    [t('., Shift+G'), t('unpaired electron: one H fewer, its electron left unpaired (again: the H back; with a selection: on all of it)')],
    [t(':, G'), t('lone pairs on/off')],
    [t('Del'), t('delete it')],
  ]],
  [t('Over a bond'), [['1 2 3', t('single, double, triple')], [t('1 again'), t('wedge, hashed wedge, both from the other end, plain')], [t('Shift+1'), t('the same, backwards')], [t('Shift+2'), t('in a ring: its other Kekulé structure')], ['W', t('wedge, hashed wedge, both from the other end (Shift+W: backwards)')], ['D', t('dative bond, again: hydrogen bond, again: partial bond')], [t('Del'), t('delete it')]]],
  [t('Tools (pointer over nothing)'), [
    ['C N O S P F H I', t('draw that element: the bond tool, its new atoms N, O… (C: carbon again)')],
    ['L, B', t('draw Cl, Br')],
    ...Object.entries(TOOL_KEYS).map(([key, [, what]]) => [key.toUpperCase(), what]),
    [t('Shift+A'), t('Fishhook arrow (one electron)')],
    [t('Shift+X'), t('the arrows the other way round; from another tool: the "+" sign')],
    [t('Shift+3'), t('Turn in 3D')],
    [t('Shift+F'), t('the projection tools, a menu to choose from: Fischer, zigzag, Newman, sawhorse, Haworth, ring flip (↑ ↓, Enter)')],
    [t('Shift+T'), t('Templates')],
    [t('Shift+R'), t('Redraw (nothing selected: the molecule under the pointer); in it, 1 to 9: that drawing')],
  ]],
  [t('Anywhere'), [
    ['Esc', t('cancel; again: Select tool; again: nothing selected; again: box or lasso')],
    ['Space', t('Select tool; again: box or lasso (held: drag to pan)')],
    ['Shift (while dragging)', t('drag atoms or a text free: atoms not landing a bond long at the molecule\'s angles, a text in no place for it')],
    [t('Ctrl+Z, Ctrl+Shift+Z'), t('undo, redo')],
    [t('Ctrl+C, Ctrl+X, Ctrl+V'), t('copy, cut, paste (also SMILES and molfiles)')],
    [t('Ctrl+Shift+C'), t('copy as a picture (PNG), for Word, PowerPoint, Docs')],
    [t('Ctrl+A'), t('part of a molecule or its name selected: all of it; again: with the molecules curved arrows join it to; again: its reaction row; again: everything')],
    [t('Ctrl+D'), t('a copy of the selection, to put down with a click')],
    [t('Ctrl+G, Ctrl+Shift+G'), t('group the selection, take a group apart (one level)')],
    [t('Ctrl+click'), t('a group (again: the group round it); Ctrl+drag moves it')],
    [t('Ctrl+drag a box'), t('the whole groups of what it takes')],
    [t('Del'), t('delete the selection')],
    [t('Arrow keys'), t('move the selection (Shift: further)')],
    [t(':, G'), t('the selected atoms’ lone pairs on/off')],
    [t('+ −, Q, Shift+Q'), t('the selected atoms’ charge')],
    ['1 2 3', t('the selected bonds single, double, triple')],
    [t('Ctrl+S, Ctrl+O'), t('save, open')],
    [t('Ctrl+Shift+S'), t('save as another file')],
    [t('Ctrl+Tab, Ctrl+Shift+Tab'), t('the next drawing, the one before (in the installed app: a browser keeps these keys for its own tabs)')],
    [t('` (left of 1), Shift+`'), t('the next drawing, the one before (anywhere)')],
    [t('Ctrl+wheel, Space+drag'), t('zoom, pan')],
    ['/', t('draw from a name, SMILES or InChI')],
    ['?', t('this sheet')],
  ]],
  [t('Turn in 3D'), [
    [t('Arrow keys'), t('turn it (Shift: in the plane of the page)')],
    ['S', t('stick model, and back')],
    ['D', t('in the stick model: ball and stick, sticks, space-filling')],
    ['G', t('in the stick model: labels drawn out or as balls')],
    ['H', t('in the stick model: hydrogens all, small, none in turn')],
    [t('Space, Enter'), t('use this view; the stick model: put it on the canvas')],
    ['Esc', t('close the window')],
  ]],
  [t('Writing text'), [
    ['Enter, Esc', t('finish')],
    [t('Shift+Enter'), t('new line')],
    [t('Ctrl+, Ctrl+.'), t('subscript, superscript')],
    [t('Ctrl+B, Ctrl+I'), t('bold, italic')],
  ]],
];

// Handles a key press; true if it was ours.
export function handleKey(editor, e, { fit, help, fromName, templates, redraw = null, turn3d = null }) {
  const ctrl = e.ctrlKey || e.metaKey;
  // digits by the key pressed, whatever the layout (Czech keyboards type + ě š č there)
  const digit = /^(Digit|Numpad)\d$/.test(e.code) ? e.code.slice(-1) : null;
  let key = digit ?? (e.key.length === 1 ? e.key.toLowerCase() : e.key);
  const atom = editor.hovered('atom');
  const bond = editor.hovered('bond');
  if (ctrl) {
    if (key === 'z') e.shiftKey ? editor.redo() : editor.undo();
    else if (key === 'y') editor.redo();
    else if (key === 'a') growSelection(editor); // (part of a molecule: all of it; again its reaction row; again everything)
    else if (key === 'd') duplicateSelection(editor); // (Ctrl+D: a copy to put down; the browser's bookmark key)
    else if (key === 's') saveFile(editor, { as: e.shiftKey }); // (Ctrl+Shift+S: Save as)
    else if (key === 'c' && e.shiftKey) copyPicture(editor);
    else if (key === 'o') openFile(editor, fit);
    else if (key === 'g') (e.shiftKey ? ungroupSelection : groupSelection)(editor); // (Ctrl+Shift+G: ungroup, one level)
    // the next tab, the one before (where the browser lets these keys through: the installed app)
    else if (key === 'Tab' || key === 'PageDown' || key === 'PageUp') stepTab(editor, key === 'PageUp' || (key === 'Tab' && e.shiftKey) ? -1 : 1);
    else return false; // copy, cut and paste come as their own events
    return true;
  }
  if (e.altKey) return false;
  // the key left of 1 (` on a US keyboard, ; Czech, ^ German: by where it is): the next drawing, Shift: the one before;
  // Ctrl+Tab a browser keeps for its own tabs
  if (e.code === 'Backquote' && !EMBEDDED) {
    stepTab(editor, e.shiftKey ? -1 : 1);
    return true;
  }
  // G: lone pairs, as :, Shift+G an unpaired electron, as . (under the left hand; : and . are far from it)
  if (key === 'g') key = e.shiftKey ? '.' : ':';
  if (key === 'Escape') {
    // a drag or a half-made arrow first; a ghost under the pointer is no reason to stay
    if (editor.gesture || editor.pendingCurve) editor.cancelGesture();
    else if (editor.tool.once) editor.setTool(editor.tool.back ?? { name: 'select' }); // a paste left out
    else if (editor.tool.name !== 'select') editor.setTool({ name: 'select' });
    else if (editor.selection.size) editor.clearSelection();
    // nothing selected: the box and the lasso, in turn
    else editor.setTool(editor.tool.lasso ? { name: 'select' } : { name: 'select', lasso: true });
    return true;
  }
  // E with something selected (the pointer on it or on nothing): it deleted, as the eraser would take it; the pointer
  // over something else: that, as Delete takes it; over nothing, nothing selected: the eraser
  if (key === 'e' && !e.shiftKey && editor.selection.size && (editor.hover === null || editor.selection.has(editor.hover.id))) {
    editor.deleteSelection();
    return true;
  }
  if (key === 'e' && !e.shiftKey && editor.hover) {
    const id = editor.hover.arcId ?? editor.hover.id;
    const branch = editor.hover.arcId == null ? branchOfHit(editor.doc, editor.hover) : null; // (a forked arrow's branch: only it)
    editor.change((doc) => (branch !== null ? deleteBranch(doc, id, branch) : deleteObjects(doc, [id])));
    return true;
  }
  if (key === 'Delete' || key === 'Backspace') {
    if (editor.selection.size) editor.deleteSelection();
    else if (editor.hover) {
      // (a side arc under the pointer: that arc, as the eraser takes it, not its arrow)
      const id = editor.hover.arcId ?? editor.hover.id;
      const branch = editor.hover.arcId == null ? branchOfHit(editor.doc, editor.hover) : null;
      editor.change((doc) => (branch !== null ? deleteBranch(doc, id, branch) : deleteObjects(doc, [id])));
    }
    return true;
  }
  if (key.startsWith('Arrow') && editor.selection.size) {
    const step = e.shiftKey ? 1 : 0.1;
    editor.moveSelection(...{ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key]);
    return true;
  }
  if (key === '?') {
    help();
    return true;
  }
  if (key === '/') {
    fromName();
    return true;
  }
  // T on a text (under the pointer, or the one text selected, the pointer on nothing): written in at once, as the text
  // tool's click on it does
  const textNow = editor.hover?.kind === 'text' ? editor.hover.id
    : !editor.hover && editor.selection.size === 1 && editor.doc.texts.has([...editor.selection][0]) ? [...editor.selection][0] : null;
  if (key === 't' && !e.shiftKey && textNow !== null && allowed('text')) {
    editText(editor, editor.doc.texts.get(textNow));
    editor.emit();
    return true;
  }
  if (key === 't' && e.shiftKey) {
    templates();
    return true;
  }
  // Shift+R: Redraw (in it 1 to 9 pick a drawing); the left hand's, as Shift+T. Nothing selected, the pointer on a
  // molecule: that one, selected (as a double click takes it), so that Redraw has it and it shows which
  if (key === 'r' && e.shiftKey && redraw) {
    if (!editor.selection.size && (atom !== null || bond !== null)) selectMolecule(editor, editor.hover);
    redraw();
    return true;
  }
  // Shift+F: the projection tools in turn, in the top bar's order (ring flip, Fischer, zigzag, Newman, sawhorse,
  // Haworth), its name said: which one is on shows only in the top bar's button
  if (key === 'f' && e.shiftKey) {
    // (the top bar's projections menu opened, to choose from what is listed; where there is none, an embedded editor
    // without it: the next in turn)
    const ask = new CustomEvent('olomol:projections', { detail: { handled: false } });
    window.dispatchEvent(ask);
    if (ask.detail.handled) return true;
    const k = PROJECTION_CYCLE.findIndex(([name]) => name === editor.tool.name);
    const [name, label] = PROJECTION_CYCLE[(k + 1) % PROJECTION_CYCLE.length];
    editor.setTool({ name });
    if (editor.tool.name === name) editor.say(t('{tool} (Shift+F again: the next)', { tool: label() }));
    return true;
  }
  // Shift+3: Turn in 3D (3 for 3D; Ctrl+digits a browser keeps for its tabs)
  if (key === '3' && e.shiftKey && turn3d) {
    turn3d();
    return true;
  }
  // : with atoms selected, as the lone pair button: their lone pairs shown (or, all shown already, hidden), and
  // the tool on; again: off again. The pointer over an atom outside the selection: that atom's, as without one
  const chosenAtoms = editor.selectedAtoms();
  if (key === ':' && chosenAtoms.length && (atom === null || chosenAtoms.includes(atom))) {
    toggleLonePairs(editor, chosenAtoms);
    if (editor.tool.name !== 'pairs') editor.setTool(TOOL_KEYS[':'][0]);
    return true;
  }
  // K with atoms selected, as the bracket button: brackets round them, and the tool on
  if (key === 'k' && !e.shiftKey && chosenAtoms.length) {
    bracketAtoms(editor, chosenAtoms);
    editor.setTool(TOOL_KEYS.k[0]);
    return true;
  }
  // With a selection, the keys that change one atom or bond change all of it: + and − every selected atom's
  // charge, 1 2 3 every selected bond single (plain), double, triple, in one step. The pointer over nothing or
  // over the selection; over an atom or bond outside it, that one, as without a selection. (+ by the character:
  // on a Czech keyboard it is the 1 key, so it is a charge, not a single bond)
  const outside = (atom !== null && !editor.selection.has(atom)) || (bond !== null && !editor.selection.has(bond));
  // (Q: +, Shift+Q: −, near the left hand, as on a US keyboard + and − are far)
  const signed = e.key === '+' ? '+' : key === '-' ? '-' : key === 'q' ? (e.shiftKey ? '-' : '+') : null;
  if (!outside && signed && editor.selected('atoms').length) {
    const ids = editor.selected('atoms');
    editor.change((doc) => changeCharge(doc, ids, signed === '+' ? 1 : -1));
    return true;
  }
  // . with atoms selected, as the rail's unpaired electron with them: on or off on each (one H fewer, or back)
  if (!outside && key === '.' && partSelected(editor, 'atoms').length) return toolOnSelection(editor, { name: 'radical' });
  // (one bond selected, the pointer on it or on nothing: as that bond under the pointer, below: 1 again a wedge)
  const oneBond = editor.selected('bonds').length === 1 && editor.selected('atoms').length <= 2 && (bond === null || editor.selection.has(bond)) ? editor.selected('bonds')[0] : null;
  if (!outside && !signed && ['1', '2', '3'].includes(key) && editor.selected('bonds').length && oneBond === null) {
    const all = editor.selected('bonds').map((id) => editor.doc.bonds.get(id));
    // (a Newman projection's bond seen end on stays a single bond, as one alone does)
    const ids = all.filter((b) => !isEndOn(editor.doc, b)).map((b) => b.id);
    if (ids.length < all.length && key !== '1') editor.say(t("A Newman projection's bond seen end on stays a single bond."));
    if (ids.length) {
      editor.change((doc) => {
        for (const id of ids) {
          const changed = Object.assign(doc.bonds.get(id), { order: Number(key), stereo: '' });
          delete changed.delocalized;
          delete changed.kind; // (a plain bond, as the panel's Order makes it: no double hydrogen bond)
        }
      });
    }
    return true;
  }
  // an element key over the selection's atoms (or over nothing): all of them that element, as + and − change all
  // (part of a molecule selected, as the panel's Element: not a whole pasted molecule, which N would make all N)
  const chosenPart = partSelected(editor, 'atoms');
  const onSelection = atom !== null ? editor.selection.has(atom) && chosenPart.length > 1 : bond === null && chosenPart.length > 0 && !TOOL_KEYS[key];
  if (ELEMENT_KEYS[key] && onSelection) {
    setElement(editor, chosenPart, ELEMENT_KEYS[key]);
    return true;
  }
  if (atom !== null) {
    // (+ by the character over an atom: on a Czech keyboard it is the 1 key, and 1 does nothing to an atom)
    const sign = e.key === '+' ? '+' : key === 'q' ? (e.shiftKey ? '-' : '+') : key;
    if (ELEMENT_KEYS[key]) setElement(editor, atom, ELEMENT_KEYS[key]);
    else if (sign === '+' || sign === '-') {
      editor.change((doc) => changeCharge(doc, [atom], sign === '+' ? 1 : -1));
    } else if (key === '.') {
      radicalOnOff(editor, [atom]);
    } else if (key === ':') toggleLonePairs(editor, [atom]);
    // (any other key: through the atom, as over nothing: A the curved arrow tool, X the reaction arrow)
    if (ELEMENT_KEYS[key] || sign === '+' || sign === '-' || key === '.' || key === ':') return true;
  }
  const onBond = bond ?? (['1', '2', '3', 'd', 'w'].includes(key) ? oneBond : null);
  // (a wedge is how a bond is drawn, which the check of changes lets be: changed by hand, it is the structure)
  if (onBond !== null && ['1', '2', '3', 'd', 'w'].includes(key) && !allowed('structure')) {
    editor.say(refusal('structure'), 'error');
    return true;
  }
  // V over a bond: turned over it at once, as Flip over a bond's click: the selection, or the bond's smaller side
  // (Shift+V: the larger)
  if (key === 'v' && bond !== null) {
    if (!allowed('align-flip')) {
      editor.say(refusal('align-flip'), 'error');
      return true;
    }
    const b = editor.doc.bonds.get(bond);
    if (isEndOn(editor.doc, b)) return true;
    const ids = editor.selection.size ? editor.movingIds() : smallerSide(editor.doc, b, { larger: e.shiftKey });
    if (!ids) editor.say(t('That bond is in a ring: select the part that should turn over it first.'));
    else editor.change((doc) => turnOver(doc, doc.bonds.get(bond), ids));
    return true;
  }
  if (onBond !== null) {
    const bond = onBond;
    const b = editor.doc.bonds.get(bond);
    // a Newman projection's bond seen end on stays a single bond (as a double, a wedge or a coordination
    // bond the projection would fall apart)
    if (['1', '2', '3', 'd', 'w'].includes(key) && isEndOn(editor.doc, b)) {
      editor.say(t("A Newman projection's bond seen end on stays a single bond."));
      return true;
    }
    const plainSingle = b.order === 1 && !b.kind && !b.delocalized && b.stereo in STEREO_CYCLE;
    // W: a wedge, again hashed, both from the other end, a wedge again (Shift+W: the other way); a double bond or
    // another kind a single wedge
    if (key === 'w') {
      editor.change((doc) => {
        const changed = doc.bonds.get(bond);
        if (!plainSingle) {
          Object.assign(changed, { order: 1, stereo: 'wedge' });
          delete changed.delocalized;
          delete changed.kind;
          return;
        }
        const now = WEDGE_STEPS.indexOf(`${changed.stereo ?? ''}${changed.turned ? ' turned' : ''}`.trim());
        const next = now < 0 ? (e.shiftKey ? WEDGE_STEPS.length - 1 : 0) : (now + (e.shiftKey ? WEDGE_STEPS.length - 1 : 1)) % WEDGE_STEPS.length;
        const [stereo, turned] = WEDGE_STEPS[next].split(' ');
        if (Boolean(turned) !== Boolean(changed.turned)) [changed.a, changed.b] = [changed.b, changed.a];
        changed.stereo = stereo;
        if (turned) changed.turned = true;
        else delete changed.turned;
      });
      return true;
    }
    // (a coordination bond: arrow, wedge, hashed wedge; it stays one)
    if (key === '1' && plainSingle) editor.change((doc) => cycleStereo(doc.bonds.get(bond), e.shiftKey));
    else if (key === '1' && b.kind === 'dative' && (b.stereo ?? '') in STEREO_CYCLE) editor.change((doc) => { doc.bonds.get(bond).stereo = STEREO_CYCLE[b.stereo ?? '']; });
    // (Shift+2 on a ring's bond: the ring's other Kekulé structure, its double bonds one place round)
    else if (key === '2' && e.shiftKey) {
      const ring = otherKekule(editor.doc, ringsOf, bond);
      if (!ring) editor.say(t('Shift+2 over a ring whose bonds alternate single and double: its other Kekulé structure.'));
      else {
        editor.change((doc) => {
          for (const id of ring) {
            const changed = doc.bonds.get(id);
            changed.order = changed.order === 1 ? 2 : 1;
            delete changed.side;
            delete changed.bold;
          }
        });
      }
    }
    // (2 on a double bond: its second line to the next place, as the panel's button moves it)
    else if (key === '2' && b.order === 2 && !b.delocalized && !b.kind) editor.change((doc) => { doc.bonds.get(bond).side = nextDoubleSide(editor.scene.bonds.get(bond)?.side ?? 0); });
    else if (['1', '2', '3'].includes(key)) setBondOrder(editor, bond, Number(key));
    // D: a dative bond, again a hydrogen bond, again a partial bond, then dative again
    else if (key === 'd') {
      editor.change((doc) => {
        const changed = doc.bonds.get(bond);
        Object.assign(changed, { kind: KIND_CYCLE[changed.kind] ?? 'dative', order: 1, stereo: '' });
        delete changed.delocalized;
      });
    }
    // (any other key: through the bond, as over nothing: A the curved arrow tool, N the bond tool drawing N)
    if (['1', '2', '3', 'd'].includes(key)) return true;
  }
  const { tool } = editor;
  // the element new atoms get stays when the bond changes (N, then 2: a double bond to N)
  const element = (tool.name === 'bond' || tool.name === 'atom') && tool.el ? { el: tool.el } : {};
  if (key === '1' && tool.name === 'bond' && tool.order === 1 && !tool.kind && tool.stereo in STEREO_CYCLE) {
    editor.setTool({ name: 'bond', order: 1, stereo: STEREO_CYCLE[tool.stereo], ...element });
    return true;
  }
  if (key === 'd' && tool.name === 'bond' && KIND_CYCLE[tool.kind]) {
    editor.setTool({ name: 'bond', order: 1, stereo: '', kind: KIND_CYCLE[tool.kind] });
    return true;
  }
  if (key === 'r' && tool.name === 'ring') {
    editor.setTool(nextRing(tool));
    return true;
  }
  // Z with an element chosen (N, or one from the bottom bar): a zigzag chain of that element
  if (key === 'z' && tool.el && (tool.name === 'bond' || tool.name === 'atom') && tool.el !== 'C') {
    editor.setTool({ name: 'chain', el: tool.el });
    return true;
  }
  // W: the wedge, again the hashed wedge (the element drawn kept)
  if (key === 'w') {
    const hashed = tool.name === 'bond' && tool.order === 1 && !tool.kind && tool.stereo === 'wedge';
    editor.setTool({ name: 'bond', order: 1, stereo: hashed ? 'hash' : 'wedge', ...element });
    return true;
  }
  // X: the reaction arrow, again the next kind on the rail, then the "+" sign (Shift+X: the one before; from another
  // tool, the "+")
  if (key === 'x') {
    const now = tool.name === 'plus' ? X_CYCLE.length - 1 : tool.name === 'rxn' ? ARROW_CYCLE.indexOf(tool.kind) : -1;
    const step = e.shiftKey ? X_CYCLE.length - 1 : 1;
    editor.setTool(X_CYCLE[now < 0 ? (e.shiftKey ? X_CYCLE.length - 1 : 0) : (now + step) % X_CYCLE.length]);
    return true;
  }
  // Q: a positive charge, Shift+Q a negative one
  if (key === 'q') {
    editor.setTool({ name: 'charge', delta: e.shiftKey ? -1 : 1 });
    return true;
  }
  // A: curved arrow, Shift+A: fishhook (F is fluorine)
  if (key === 'a' && e.shiftKey) {
    editor.setTool({ name: 'curve', electrons: 1 });
    return true;
  }
  // an element key over the canvas: the bond tool, its new atoms of that element (C too: it
  // lights up in the bottom bar, and a click turns an atom into carbon)
  if (ELEMENT_KEYS[key] && !TOOL_KEYS[key]) {
    const el = ELEMENT_KEYS[key];
    const bond = tool.name === 'bond' && !tool.kind ? { order: tool.order, stereo: tool.stereo } : { order: 1, stereo: '' };
    editor.setTool({ name: 'bond', ...bond, el });
    return true;
  }
  if (TOOL_KEYS[key]) {
    const chosen = TOOL_KEYS[key][0];
    editor.setTool({ ...chosen, ...(chosen.name === 'bond' && element) });
    return true;
  }
  return false;
}

// What the active tool does, in the touch layout's words (pointer.js): taps, no keys (Shift is the bottom bar's ⇧,
// Esc its message's Cancel or Done), its first gestures only; null: the tool's own hint has no keys or clicks.
export function touchHint(tool) {
  switch (tool.name) {
    case 'graph':
      return t('Drag a molecule: its arrows follow · tap or box several, they move together');
    case 'select':
      if (tool.lasso) return t('Tap to select · drag round what you want · double tap: whole molecule · triple tap: its reaction row');
      return t('Tap to select · drag a box · double tap: whole molecule · triple tap: its reaction row');
    case 'erase':
      return t('Tap to delete · drag a box to delete what is inside');
    case 'bond':
      if (tool.el) return t('Drawing {el} · tap an atom: make it {el} · drag from an atom: a bond to {el}', { el: tool.el });
      return t('Tap an atom: new bond · drag from an atom: pull one out · tap a bond: change it');
    case 'ring':
      return t('Tap the canvas, a bond (fused ring) or an atom (hung on it) · drag from an atom to aim it');
    case 'atom':
      return t('Tap an atom: make it {el} · tap the canvas: new {el} · drag from an atom: bond to {el}', { el: tool.alias ?? tool.el });
    case 'charge':
      return t('Tap an atom: charge {charge}', { charge: tool.partial ? (tool.partial > 0 ? 'δ+' : 'δ−') : tool.delta > 0 ? '+1' : '−1' });
    case 'radical':
      return t('Tap an atom: one H fewer, its electron left unpaired; again: the H back');
    case 'pairs':
      return t('Tap an atom (or drag a box): lone pairs on/off');
    case 'orbital':
      if (tool.kind === 'overlap') return null;
      return t('Tap an atom: an orbital on it (drag from it: pointing that way) · tap a lobe: the other phase');
    case 'curve':
      return tool.electrons === 1 ? t('Drag from the electron to where it goes · or tap one, then the other')
        : t('Drag from the electrons (a bond, a lone pair) to where they go · or tap one, then the other');
    case 'rxn':
      if (tool.kind === 'equilibrium') return t('Drag to draw an equilibrium arrow · tap: a standard one · drag out of its middle circle: a side arc');
      return t('Drag to draw a reaction arrow · tap: a standard one · drag out of its middle circle: a side arc');
    case 'plus':
      return t('Tap to place a "+"');
    case 'atomNumber':
      return t('Tap atoms in the order you want them numbered: 1, 2, 3… · tap a number again to take it off');
    case 'bracket':
      return t('Drag a box: brackets round the atoms in it · tap a molecule: brackets round it');
    case 'text':
      return t('Tap to write · Enter finishes, ↵: new line');
    case 'snapBond':
      return t('Tap a bond: it becomes horizontal or vertical · again: a quarter further');
    case 'flipOver':
      return t('Tap a bond: the selection turns over it, as about an axle');
    case 'ringFlip':
      return t('Tap a chair: it flips, axial ⇄ equatorial · a flat six-membered ring: it becomes a chair');
    case 'place':
      if (tool.once) return t('Tap where {name} should go', { name: tool.label });
      return tool.label ? t('Tap where {name} should go, again for more', { name: tool.label }) : t('Tap where it should go, again for more');
    case 'group':
      return t('Tap an atom: attach {name} there (drag from it to aim) · tap the canvas: {name} on R', { name: tool.label });
    case 'highlight':
      return t('Tap or box atoms, bonds and texts to mark them (again: unmark) · tap inside a ring to fill it');
    case 'paint':
      return t('Tap or drag a box over atoms, bonds, arrows or text to colour them');
    default:
      return null;
  }
}

// What the active tool does, for the hint line under the canvas.
// The hint line's part of a tool's hint: its first two gestures (the whole hint is in the tool's tooltip)
export const mainHint = (hint) => hint.split(' · ').slice(0, 2).join(' · ');

export function toolHint(tool) {
  switch (tool.name) {
    case 'graph':
      return t('Drag a molecule: its arrows follow, it snaps level with another or under one (Shift: freely) · click or box several (Shift: add), they move together · Esc: done');
    case 'select':
      if (tool.lasso) return t('Click to select · Shift+click to add · drag round what you want: lasso · double click: whole molecule (Shift: add it) · triple click: its reaction row · Ctrl+click: its group · round handle: rotate · drag a curved arrow: bend it');
      return t('Click to select · Shift+click to add · drag a box · double click: whole molecule (Shift: add it) · triple click: its reaction row · Ctrl+click: its group · round handle: rotate · drag a curved arrow: bend it');
    case 'erase':
      return t('Click to delete · drag a box to delete what is inside');
    case 'bond':
      if (tool.el) return t('Drawing {el} (C: carbon again) · click an atom: make it {el} (Shift, or on an {el}: bond a new {el} to it) · drag from an atom: a bond to {el} · click the canvas: a new {el} · click a bond: change it', { el: tool.el });
      return t('Click an atom: new bond (Shift: on the other side) · drag from an atom: pull one out (Shift: any angle) · click a bond: change it · keys over atoms: C N O S…');
    case 'chain':
      if (tool.el) return t('Drag from an atom or the canvas: a zigzag chain of {el} (Shift: zigzag the other way; Z again: of carbon)', { el: tool.el });
      return t('Drag from an atom or the canvas: a zigzag chain (Shift: zigzag the other way)');
    case 'ring':
      return t('Click the canvas, a bond (fused ring; Shift: on its other side) or an atom (hung on it by a new bond, or drag from the atom to aim it; Shift: through the atom, spiro)');
    case 'atom':
      return t('Click an atom: make it {el} (if it is one already, or with Shift: bond a new one to it) · click the canvas: new {el} · drag from an atom: bond to {el}', { el: tool.alias ?? tool.el });
    case 'charge':
      return t('Click an atom: charge {charge}', { charge: tool.partial ? (tool.partial > 0 ? 'δ+' : 'δ−') : tool.delta > 0 ? '+1' : '−1' });
    case 'radical':
      return t('Click an atom: one H fewer, its electron left unpaired; again: the H back · without an H, a lone pair as two unpaired electrons · two together (••), three or four: Unpaired in the panel');
    case 'pairs':
      return t('Click an atom (or drag a box): lone pairs on/off');
    case 'orbital':
      if (tool.kind === 'overlap') return t('Drag from an orbital (or an atom with one) to an orbital of another molecule: a dashed line between them');
      return t('Click an atom: an orbital on it (drag from it: pointing that way) · drag a lobe: turn it in 15° steps (Shift: freely), onto another orbital: a dashed line between them · click a lobe: the other phase');
    case 'curve':
      return tool.electrons === 1 ? t('Drag from the electron (a bond, an unpaired electron) to where it goes (an atom, a bond, or the dot between two atoms: a new bond) · or click both · Esc cancels')
        : t('Drag from the electrons (a bond, a lone pair) to where they go (an atom or a bond; with Shift the dot between two atoms: a new bond) · or click both · Esc cancels');
    case 'rxn':
      if (tool.kind === 'equilibrium') return t("Drag to draw an equilibrium arrow (Shift: any angle) · click: a standard one (Shift+click: pointing left) · favouring one side: Favours in its panel · drag out of its middle circle: a side arc · drag from an arrow's start: another product (a Y)");
      return t("Drag to draw a reaction arrow (Shift: any angle) · click: a standard one (Shift+click: pointing left) · drag out of an arrow's middle circle: a side arc · drag from an arrow's start: another product (a Y)");
    case 'plus':
      return t('Click to place a "+"');
    case 'atomNumber':
      return t("Click atoms in the order you want them numbered: 1, 2, 3… · click a number again to take it off · the panel's IUPAC numbering box numbers by the rules instead");
    case 'bracket':
      return t('Drag a box: brackets round the atoms in it (none: brackets as large as the box) · click a molecule: brackets round it · the panel adds ‡, a charge or n');
    case 'text':
      return t('Click to write · Formula for H2SO4 and charges, x₂ x² B I by hand, Greek letters in the window · Enter finishes, Shift+Enter: new line');
    case 'snapBond':
      return t('Click a bond: it becomes horizontal or vertical, the selection turning if the bond is in it, else its molecule · again: a quarter further · Esc: done');
    case 'flipOver':
      return t('Click a bond: the selection turns over it, as about an axle (with nothing selected: the smaller side; Shift+click: the larger) · wedges swap, R/S stays · Esc: cancel');
    case 'ringFlip':
      return t('Click a chair: it flips, axial ⇄ equatorial, each group staying up or down · a flat six-membered ring: it becomes a chair · Shift+click: the other chair beside it, with ⇌ · Esc: done');
    case 'place':
      if (tool.once) return t('Click where {name} should go · Esc: leave it out', { name: tool.label });
      return tool.label ? t('Click where {name} should go · Esc when done', { name: tool.label }) : t('Click where it should go · Esc when done');
    case 'group':
      return t('Click an atom: attach {name} there (drag from it to aim; Shift: the atom becomes its first atom) · click the canvas: {name} on R · Esc when done', { name: tool.label });
    case 'highlight':
      return t('Click or box atoms, bonds and texts to mark them (again: unmark), as RDKit does · click inside a ring to fill it');
    case 'paint':
      return t('Click or drag a box over atoms, bonds, arrows or text to colour them');
    default:
      return '';
  }
}
