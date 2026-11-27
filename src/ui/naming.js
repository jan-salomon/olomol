// Name and Name all: IUPAC names of the molecules selected, or of all, from Octet Draw's namer, each checked by OPSIN
// (chem/naming.js). Name says the name in a message with Copy and Put under the molecule (a live name:
// editor/liveNames.js); Name all puts a live name under every molecule that has one and none yet.
import { fragments } from '../model/graph.js';
import { moleculesWith, nameOf } from '../chem/naming.js';
import { liveNameOf, putLiveName } from '../editor/liveNames.js';
import { t } from '../i18n/i18n.js';

// Why a molecule has no name, in a sentence
export function noNameText(result) {
  switch (result.why) {
    case 'label': return t('No name: it has a label that stands for no particular group (R, X, *).');
    case 'radical': return t('No name: radicals are not named yet.');
    case 'bond': return t('No name: it has a dative, partial or delocalized bond.');
    case 'failed': return t('Naming failed: {reason}', { reason: result.detail ?? '' });
    default: return t('No name: the namer does not cover this molecule yet (olomol gives only names it has checked).');
  }
}

// (the names, while they are worked out: the first time, the namer and OPSIN download, about 1.5 MB)
const waitingWord = () => t('Naming…');

export async function copyText(editor, text) {
  try {
    await navigator.clipboard.writeText(text);
    editor.say(t('Copied: {text}', { text: text.length > 80 ? `${text.slice(0, 80)}…` : text }), 'success');
  } catch {
    editor.say(t('Could not copy the name.'), 'error');
  }
}

// The molecules' atoms as they still are (a molecule changed since it was named: null)
const stillThere = (editor, members) => {
  const now = fragments(editor.doc).find((m) => m.includes(members[0]));
  return now && now.length === members.length && members.every((id) => now.includes(id)) ? now : null;
};

// Live names put under these molecules (those still there, with none yet), as one undo step
export function putUnder(editor, named) {
  const targets = named.map(({ members, name }) => ({ members: stillThere(editor, members), name })).filter(({ members }) => members && !liveNameOf(editor.doc, members));
  if (!targets.length) return editor.say(t('The molecule has changed since it was named: name it again.'));
  editor.change((doc) => targets.forEach(({ members, name }) => putLiveName(doc, members, name)));
}

// Name (the context menu, the panel, the search): the selected molecules' names in a message
export async function nameSelected(editor) {
  const molecules = moleculesWith(editor.doc, editor.selectedAtoms());
  if (!molecules.length) return editor.say(t('Select a molecule to name it.'));
  editor.say(waitingWord(), 'info', Infinity);
  const results = await Promise.all(molecules.map((members) => nameOf(editor.doc, members)));
  const named = results.map((result, k) => ({ ...result, members: molecules[k] })).filter((r) => r.name);
  const fresh = named.filter((r) => !liveNameOf(editor.doc, r.members));
  const actions = named.length ? [
    { label: t('Copy'), run: () => copyText(editor, named.map((r) => r.name).join('\n')) },
    ...(fresh.length ? [{ label: molecules.length === 1 ? t('Put under the molecule') : t('Put under the molecules'), run: () => putUnder(editor, fresh) }] : []),
  ] : [];
  if (molecules.length === 1) {
    if (named.length) editor.say(named[0].name, 'name', 20000, actions);
    else editor.say(noNameText(results[0]), results[0].why === 'failed' ? 'error' : 'info', 8000);
    return;
  }
  const lines = named.map((r) => r.name);
  if (named.length < molecules.length) lines.push(t('{n} of the {m} molecules have no name (the namer does not cover them yet).', { n: molecules.length - named.length, m: molecules.length }));
  editor.say(lines.join('\n'), 'name', 20000, actions);
}

// Name all: a live name under every molecule that has a name and none yet, one undo step
export async function nameAll(editor) {
  const molecules = fragments(editor.doc).filter((members) => !liveNameOf(editor.doc, members) && ![...editor.hiddenNames.values()].some((h) => h.drawingId === editor.drawingId && members.includes(h.text.anchor)));
  const already = fragments(editor.doc).length - molecules.length;
  if (!molecules.length) return editor.say(already ? t('Every molecule has its name already.') : t('Nothing to name: draw a molecule first.'));
  editor.say(waitingWord(), 'info', Infinity);
  const version = editor.docVersion;
  const results = await Promise.all(molecules.map((members) => nameOf(editor.doc, members)));
  if (editor.docVersion !== version) return editor.say(t('The drawing has changed meanwhile: Name all again.'));
  const named = results.map((result, k) => ({ ...result, members: molecules[k] })).filter((r) => r.name);
  if (named.length) editor.change((doc) => named.forEach(({ members, name }) => putLiveName(doc, members, name)));
  const without = molecules.length - named.length;
  const text = !named.length ? t('No names: the namer does not cover these molecules yet.')
    : without ? t('{n} named; {m} without a name (the namer does not cover them yet).', { n: named.length, m: without })
      : t('{n} molecules named.', { n: named.length });
  editor.say(text, 'info', 8000, named.length ? [{ label: t('Undo'), run: () => editor.undo() }] : []);
}
