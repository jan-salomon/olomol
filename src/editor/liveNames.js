// Names under molecules that stay their molecule's: a text on a molecule's anchor with liveName (put there by Name,
// ui/naming.js) is named again a little after every change (Editor.updateNames). While its molecule has no name
// (half drawn, beyond the namer), it is taken off the drawing and kept aside (editor.hiddenNames), and comes back
// when the molecule has one again: there is nothing to delete, and no name out of date. Typed over, it is plain text
// (Canvas.jsx's text editor drops liveName).
// None of this is an undo step: a name follows its molecule, so undoing the molecule's change brings its name back.
import { addText, cloneDoc, getObject } from '../model/doc.js';
import { fragments } from '../model/graph.js';
import { nameOf } from '../chem/naming.js';
import { writeMarkup } from '../render/text.js';
import { layoutText } from '../render/scene.js';
import { t } from '../i18n/i18n.js';

// Where a long name breaks to be no wider than `width` (bond lengths) where it can: after a hyphen that ends a word
// or a bracket (dimethyl-|1,2,3,4-tetrahydro, …phenanthren-|3-one; never between a locant and its prefix, 17-|hydroxy),
// after a comma in a long list of locants (1,2,6,7,|8,9,10-…) or at a space. The indices of the characters it breaks after.
const measure = (text) => {
  const { box } = layoutText({ text, x: 0, y: 0 });
  return box.x2 - box.x1;
};
export function nameBreaks(name, width) {
  if (!Number.isFinite(width) || measure(name) <= width) return [];
  const breaks = [];
  let start = 0;
  let last = -1; // (the last place it could break that still fits)
  const after = (i) => i + 1; // (where the next line starts)
  const lineEnd = (i) => (name[i] === ' ' ? i : i + 1); // (a space goes; a hyphen stays at the end of its line)
  for (let i = 0; i < name.length - 1; i += 1) {
    if (!(name[i] === ' ' || (name[i] === '-' && /[A-Za-z)\]]/.test(name[i - 1] ?? '')) || (name[i] === ',' && /\d/.test(name[i + 1])))) continue;
    if (measure(name.slice(start, lineEnd(i))) <= width) {
      last = i;
      continue;
    }
    const at = last >= 0 ? last : i; // (a word longer than the width: on a line of its own)
    breaks.push(at);
    start = after(at);
    last = at === i ? -1 : measure(name.slice(start, lineEnd(i))) <= width ? i : -1;
  }
  if (last >= 0 && measure(name.slice(start)) > width) breaks.push(last);
  return breaks;
}

// How wide a molecule's name may be: its molecule's width, a little more, six bond lengths at least
export function nameWidth(doc, members) {
  const xs = members.map((id) => doc.atoms.get(id)?.x).filter((x) => typeof x === 'number');
  return xs.length ? Math.max(6, Math.max(...xs) - Math.min(...xs) + 1.5) : Infinity;
}

// A name as olomol's text markup, in italics where IUPAC sets it so: element locants (N-methyl, N,N-dimethyl,
// O-acetyl), tert-, sec-, cis-, trans-, the stereodescriptors in brackets ((2S,3R), (E)) and indicated hydrogen
// (1H-indole); broken into lines no wider than `width` where it can (nameBreaks)
export function nameMarkup(name, width = Infinity) {
  const italic = new Array(name.length).fill(false);
  const mark = (start, end) => {
    for (let k = start; k < end; k += 1) italic[k] = true;
  };
  for (const m of name.matchAll(/(?<![A-Za-z])(tert|sec|cis|trans|endo|exo|syn|anti)(?=-)/g)) mark(m.index, m.index + m[1].length);
  for (const m of name.matchAll(/(?<![A-Za-z])(N|O|S|P|Se|Si)(?=\d*'*(,(N|O|S|P|Se|Si)\d*'*)*-)/g)) mark(m.index, m.index + m[1].length);
  for (const m of name.matchAll(/\(((\d+[a-z]?)?[EZRSrs](,(\d+[a-z]?)?[EZRSrs])*)\)/g)) {
    [...m[1]].forEach((ch, k) => /[EZRSrs]/.test(ch) && mark(m.index + 1 + k, m.index + 2 + k));
  }
  for (const m of name.matchAll(/(?<=(^|[-,(\[ ])\d+)H(?=[-,])/g)) mark(m.index, m.index + 1);
  const breaks = new Set(nameBreaks(name, width));
  const chars = [];
  [...name].forEach((ch, k) => {
    if (breaks.has(k) && ch === ' ') return chars.push({ ch: '\n', shift: 0, bold: false, italic: false });
    chars.push({ ch, shift: 0, bold: false, italic: italic[k] });
    if (breaks.has(k)) chars.push({ ch: '\n', shift: 0, bold: false, italic: false });
    return null;
  });
  return writeMarkup(chars);
}

// The text with the live name of the molecule with these atoms, or null
export function liveNameOf(doc, members) {
  const inside = new Set(members);
  return [...doc.texts.values()].find((text) => text.liveName && inside.has(text.anchor)) ?? null;
}

// Puts `name` under the molecule with the atoms `members`, as its live name: below what is there already (its own
// captions first). Part of an undo step the caller makes (editor.change). Returns the text.
export function putLiveName(doc, members, name) {
  const inside = new Set(members);
  const below = [...doc.texts.values()].filter((text) => inside.has(text.anchor) && (text.slot ?? 'below') === 'below');
  // (stacked by order, then as made: a number after theirs where they all have one, none where any lacks it)
  const order = below.length && below.every((text) => Number.isInteger(text.order)) ? Math.max(...below.map((text) => text.order)) + 1 : undefined;
  return addText(doc, 0, 0, nameMarkup(name, nameWidth(doc, members)), { anchor: Math.min(...members), slot: 'below', liveName: true, ...(order !== undefined && { order }) });
}

// Names the molecules with live names again (and those whose names are hidden), and puts the names in: a name
// changed, hidden (no name now) or back. Dropped if the drawing changed meanwhile (its own refresh follows).
export async function refreshLiveNames(ed) {
  const { drawingId } = ed;
  const version = ed.docVersion;
  const doc = cloneDoc(ed.doc); // (named as it is now: the drawing may change while the names are worked out)
  const frags = fragments(doc);
  const fragOf = new Map();
  frags.forEach((members, k) => members.forEach((id) => fragOf.set(id, k)));
  const live = [...ed.doc.texts.values()].filter((text) => text.liveName);
  const hidden = [...ed.hiddenNames].filter(([, h]) => h.drawingId === drawingId);
  const wanted = new Set([...live.map((text) => fragOf.get(text.anchor)), ...hidden.map(([, h]) => fragOf.get(h.text.anchor))].filter((k) => k !== undefined));
  const names = new Map();
  await Promise.all([...wanted].map(async (k) => names.set(k, await nameOf(doc, frags[k]))));
  if (ed.docVersion !== version || ed.drawingId !== drawingId) return;
  let changed = false;
  let lost = 0;
  for (const text of live) {
    const k = fragOf.get(text.anchor);
    if (k === undefined) {
      delete text.liveName; // (on nothing now: plain text)
      changed = true;
      continue;
    }
    const result = names.get(k);
    if (result.name) {
      const markup = nameMarkup(result.name, nameWidth(doc, frags[k]));
      if (text.text !== markup) [text.text, changed] = [markup, true];
    } else if (result.why !== 'failed') {
      ed.doc.texts.delete(text.id);
      ed.selection.delete(text.id);
      ed.hiddenNames.set(text.id, { text, drawingId });
      [changed, lost] = [true, lost + 1];
    }
  }
  for (const [id, { text }] of hidden) {
    const k = fragOf.get(text.anchor);
    if (k === undefined || !names.get(k)?.name) continue; // (its molecule gone: kept aside, an undo may bring it back)
    ed.hiddenNames.delete(id);
    // (back already, by an undo; or another live name on it now)
    if (ed.doc.texts.has(id) || [...ed.doc.texts.values()].some((other) => other.liveName && fragOf.get(other.anchor) === k)) continue;
    // (undone to before the name was put in: its id is past the drawing's ids, or another object's now; it doesn't
    // come back, and the next atom drawn won't share its id)
    if (id >= ed.doc.nextId || getObject(ed.doc, id)) continue;
    text.text = nameMarkup(names.get(k).name, nameWidth(doc, frags[k]));
    ed.doc.texts.set(id, text);
    changed = true;
  }
  if (ed.hiddenNames.size > 100) ed.hiddenNames.delete(ed.hiddenNames.keys().next().value);
  if (changed) {
    ed.docVersion += 1;
    ed.emit();
  }
  if (lost) ed.say(lost === 1 ? t('No name for this molecule now: its name is hidden until it has one again.') : t('No name for {n} molecules now: their names are hidden until they have one again.', { n: lost }));
}
