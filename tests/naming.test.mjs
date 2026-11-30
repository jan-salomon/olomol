// Names of molecules (src/chem/naming.js): Octet Draw's namer on olomol's drawings, each name read back by OPSIN and
// given only where it is the molecule drawn; the names under molecules that stay up to date (editor/liveNames.js),
// and .olom keeping them.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

await import('../scripts/node/setup.mjs'); // (the namer's worker imports OPSIN's data by `?url`, as Vite does)
const { addAtom, addBond, cloneDoc } = await import('../src/model/doc.js');
const { fragments } = await import('../src/model/graph.js');
const { readMolfile } = await import('../src/io/molfile.js');
const { nameOf, namingGraph } = await import('../src/chem/naming.js');
const { nameMarkup, putLiveName, refreshLiveNames } = await import('../src/editor/liveNames.js');
const { readOlom, toOlom } = await import('../src/io/olom.js');

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();

// A SMILES drawn as olomol draws it (RDKit's layout, Kekulé bonds)
function drawn(smiles) {
  const mol = RDKit.get_mol(smiles);
  mol.set_new_coords();
  try {
    return readMolfile(mol.get_molblock(JSON.stringify({ kekulize: true }))).doc;
  } finally {
    mol.delete();
  }
}
const nameOfAll = (doc) => nameOf(doc, [...doc.atoms.keys()]);

test('names: molecules drawn, with stereo as drawn and checked by OPSIN', async () => {
  for (const [smiles, name] of [
    ['CCO', 'ethanol'], ['C/C=C/C', '(2E)-but-2-ene'], ['C/C=C\\C', '(2Z)-but-2-ene'], ['C[C@H](N)C(=O)O', '(2S)-2-aminopropanoic acid'],
    ['O=C1CCCCC1', 'cyclohexanone'], ['c1ccccc1C(=O)O', 'benzoic acid'],
    // (Octet's namer with olomol's six fixes: src/vendor/octet/README.md)
    ['CC(C)(C)OC(=O)N(C)C(=O)OC(C)(C)C', 'tert-butyl N-(tert-butoxycarbonyl)-N-methylcarbamate'], ['CP(=O)([O-])[O-]', 'methylphosphonate'],
    ['[C-]#[N+]c1ccccc1', 'isocyanobenzene'], ['CC(=O)N=[N+]=[N-]', 'acetyl azide'],
  ]) assert.deepEqual(await nameOfAll(drawn(smiles)), { name }, smiles);
});

test('names: H drawn as atoms count as the H of their atom', async () => {
  const doc = drawn('C');
  const c = [...doc.atoms.keys()][0];
  for (let k = 0; k < 4; k += 1) addBond(doc, c, addAtom(doc, Math.cos(k * 1.57), Math.sin(k * 1.57), 'H').id, 1);
  assert.deepEqual(await nameOfAll(doc), { name: 'methane' });
  const graph = namingGraph(doc);
  assert.deepEqual(graph.atoms, [{ el: 'C', charge: 0, h: 4 }]);
});

test('names: a salt made One compound is one molecule, named as a salt; apart, each ion its own', async () => {
  const doc = drawn('[Na+].CC(=O)[O-]');
  const [na, acetate] = fragments(doc);
  assert.equal(na.length, 1);
  addBond(doc, na[0], acetate[0], 1, { kind: 'link' });
  assert.equal(fragments(doc).length, 1);
  assert.deepEqual(await nameOfAll(doc), { name: 'sodium acetate' });
});

test('names: none where the namer can\'t hold the molecule, or has no name for it', async () => {
  const radical = drawn('CC');
  [...radical.atoms.values()][0].radical = 2;
  assert.equal((await nameOfAll(radical)).why, 'radical');
  const label = drawn('CC');
  [...label.atoms.values()][0].alias = 'R';
  assert.equal((await nameOfAll(label)).why, 'label');
});

test('names: italics where IUPAC sets them (element locants, tert-, stereodescriptors, indicated hydrogen)', () => {
  assert.equal(nameMarkup('N,N-dimethylmethanamine'), '~{N},~{N}-dimethylmethanamine');
  assert.equal(nameMarkup('(2S)-2-aminopropanoic acid'), '(2~{S})-2-aminopropanoic acid');
  assert.equal(nameMarkup('(2R,3S)-butane-2,3-diol'), '(2~{R},3~{S})-butane-2,3-diol');
  assert.equal(nameMarkup('tert-butyl N-methylcarbamate'), '~{tert}-butyl ~{N}-methylcarbamate');
  assert.equal(nameMarkup('1H-indole'), '1~{H}-indole');
  assert.equal(nameMarkup('(E)-but-2-enoic acid'), '(~{E})-but-2-enoic acid');
  // (no italics where the letters are words: sulfanyl, silyl, oxo)
  assert.equal(nameMarkup('2-sulfanylethan-1-ol'), '2-sulfanylethan-1-ol');
  assert.equal(nameMarkup('(trimethylsilyl)oxy'), '(trimethylsilyl)oxy');
});

// What refreshLiveNames needs of the editor
function fakeEditor(doc) {
  return { doc, drawingId: 'one', docVersion: 1, hiddenNames: new Map(), selection: new Set(), said: [], emit() {}, say(text) { this.said.push(text); } };
}

test('live names: follow their molecule, hide while it has none, come back when it has one again', async () => {
  const doc = drawn('CCO');
  const members = [...doc.atoms.keys()];
  const text = putLiveName(doc, members, 'ethanol');
  assert.equal(text.liveName, true);
  assert.equal(text.slot, 'below');
  const ed = fakeEditor(doc);
  // a carbon more: propan-1-ol
  const [c1] = members;
  const added = addAtom(doc, doc.atoms.get(c1).x - 1, doc.atoms.get(c1).y, 'C');
  addBond(doc, c1, added.id, 1);
  await refreshLiveNames(ed);
  assert.equal(doc.texts.get(text.id).text, 'propan-1-ol');
  // a radical: no name, the text taken off and kept aside, said once
  added.radical = 2;
  ed.docVersion += 1;
  await refreshLiveNames(ed);
  assert.equal(doc.texts.has(text.id), false);
  assert.equal(ed.hiddenNames.size, 1);
  assert.equal(ed.said.length, 1);
  // the radical gone: the name back, as it is now
  added.radical = 0;
  ed.docVersion += 1;
  await refreshLiveNames(ed);
  assert.equal(doc.texts.get(text.id)?.text, 'propan-1-ol');
  assert.equal(ed.hiddenNames.size, 0);
});

test('live names: under the captions there already; a text put in its place by hand is untouched', async () => {
  const doc = drawn('CCO');
  const members = [...doc.atoms.keys()];
  const own = { id: doc.nextId++, x: 0, y: 0, text: '1', color: null, anchor: members[0], slot: 'below', order: 0 };
  doc.texts.set(own.id, own);
  const text = putLiveName(doc, members, 'ethanol');
  assert.equal(text.order, 1);
});

test('.olom: a live name kept as one (version 1.3); a drawing without one stays 1.0', () => {
  const doc = drawn('CCO');
  putLiveName(doc, [...doc.atoms.keys()], 'ethanol');
  const file = toOlom(doc);
  assert.equal(file.version, '1.3');
  assert.equal(file.texts[0].liveName, true);
  const back = readOlom(JSON.stringify(file)).doc;
  assert.equal([...back.texts.values()][0].liveName, true);
  assert.equal(toOlom(drawn('CCO')).version, '1.0');
});

test('live names: a long name broken into lines about as wide as its molecule, after hyphens that end a word or commas of locants', () => {
  const name = '(8R,9S,10S,13S,14S,17S)-17-hydroxy-10,13-dimethyl-1,2,6,7,8,9,10,11,12,13,14,15,16,17-tetradecahydro-3H-cyclopenta[a]phenanthren-3-one';
  const lines = nameMarkup(name, 8).split('\n');
  assert.ok(lines.length > 2, lines.join(' | '));
  // (the hyphens stay, at the ends of their lines; nothing lost)
  assert.equal(lines.join('').replace(/~\{([^}]*)\}/g, '$1'), name);
  // (never between a locant and its prefix)
  for (const line of lines.slice(0, -1)) assert.match(line, /([A-Za-z)\]}]-|\d,)$/, line);
  // a short one stays on one line
  assert.equal(nameMarkup('ethanol', 6), 'ethanol');
  // spaces: the break in place of the space
  assert.equal(nameMarkup('tert-butyl N-(tert-butoxycarbonyl)-N-methylcarbamate', 6).includes(' \n'), false);
});

test('numbering: the substituents numbered too, from where each joins, primed in the order the name cites them', async () => {
  const { iupacNumbering } = await import('../src/vendor/octet/namer.ts');
  const doc = drawn('CC(C)Cc1ccc(cc1)C(C)C(=O)O'); // ibuprofen: 2-[4-(2-methylpropyl)phenyl]propanoic acid
  const graph = namingGraph(doc);
  const numbers = iupacNumbering(graph).filter(Boolean).sort();
  // the propanoic acid 1 to 3, the phenyl 1′ to 6′, the 2-methylpropyl 1″ to 3″ (its methyl: none)
  assert.deepEqual(numbers, ['1', '1′', '1″', '2', '2′', '2″', '3', '3′', '3″', '4′', '5′', '6′'].sort());
});

test('names: a molecule changed while its name is worked out keeps its own name (not kept as "another structure")', async () => {
  // (the O made N at a few moments while the namer and OPSIN work; each molecule new to the cache)
  for (const [smiles, name, delay] of [['CCCCO', 'butan-1-ol', 0], ['CCCCCO', 'pentan-1-ol', 5], ['CCCCCCO', 'hexan-1-ol', 20], ['CCCCCCCO', 'heptan-1-ol', 60]]) {
    const doc = drawn(smiles);
    const again = drawn(smiles);
    const asked = nameOf(doc, [...doc.atoms.keys()]);
    setTimeout(() => { for (const atom of doc.atoms.values()) if (atom.el === 'O') atom.el = 'N'; }, delay);
    assert.deepEqual(await asked, { name }, `${smiles}, changed after ${delay} ms`);
    assert.deepEqual(await nameOf(again, [...again.atoms.keys()]), { name }, `${smiles} asked again`);
  }
});

test('live names: a hidden name comes back with an undo of what hid it, not with an undo to before it was put in', async () => {
  const editor = (doc) => ({ doc, drawingId: 'one', docVersion: 1, hiddenNames: new Map(), selection: new Set(), emit() {}, say() {} });
  for (const past of [false, true]) {
    const doc = drawn('CCO');
    const beforeName = cloneDoc(doc);
    const members = [...doc.atoms.keys()];
    const text = putLiveName(doc, members, 'ethanol');
    const beforeRadical = cloneDoc(doc);
    const ed = editor(doc);
    doc.atoms.get(members[0]).radical = 2; // (no name for it: hidden)
    ed.docVersion += 1;
    await refreshLiveNames(ed);
    assert.equal(ed.doc.texts.has(text.id), false);
    ed.doc = cloneDoc(past ? beforeName : beforeRadical); // (undone: one step, or two at once, before the refresh)
    ed.docVersion += 1;
    await refreshLiveNames(ed);
    if (!past) {
      assert.equal(ed.doc.texts.get(text.id)?.liveName, true, 'one undo: the name back');
      continue;
    }
    assert.equal(ed.doc.texts.size, 0, 'undone to before Put under: no name');
    assert.equal(addAtom(ed.doc, 0, 0, 'N').id >= text.id, true);
    assert.equal([...ed.doc.texts.keys()].length, 0);
  }
});
