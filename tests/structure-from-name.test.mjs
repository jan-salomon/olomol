// Structures from names for embedding pages (src/embed/names.js, get('structureFromName')): OPSIN here first, PubChem
// only when the page asks; each why, stereo, charges and a salt. PubChem is answered here, not asked.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

await import('../scripts/node/setup.mjs'); // (OPSIN's data by `?url`, as Vite gives it)
const { structureFromNameFor } = await import('../src/embed/names.js');
const { prepareNaming } = await import('../src/chem/naming.js');

const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
const canonical = (smiles) => {
  const mol = RDKit.get_mol(smiles);
  try {
    return mol.get_smiles();
  } finally {
    mol.delete();
  }
};

// PubChem as the test needs it: `answer(name)` gives { status, body } (none: unreachable); the requests kept
function pubchem(answer) {
  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (!String(url).includes('pubchem.ncbi.nlm.nih.gov')) return real(url, options);
    const name = new URLSearchParams(options?.body).get('name');
    asked.push(name);
    const given = answer(name);
    if (!given) throw new TypeError('unreachable');
    return new Response(JSON.stringify(given.body), { status: given.status, headers: { 'content-type': 'application/json' } });
  };
  return { asked, done: () => { globalThis.fetch = real; } };
}

test('structureFromName: names read by OPSIN here, nothing sent', async () => {
  const net = pubchem(() => null);
  try {
    assert.equal(await prepareNaming(), true);
    for (const [name, smiles] of [
      ['phenylethanoic acid', 'O=C(O)Cc1ccccc1'], ['2-phenylethanoic acid', 'O=C(O)Cc1ccccc1'], ['phenylacetic acid', 'O=C(O)Cc1ccccc1'],
      ['(2S)-2-aminopropanoic acid', 'C[C@H](N)C(=O)O'], ['(2E)-but-2-ene', 'C/C=C/C'],
      ['tetramethylammonium', 'C[N+](C)(C)C'], ['sodium acetate', 'CC(=O)[O-].[Na+]'],
    ]) {
      const found = await structureFromNameFor(name);
      assert.equal(found.from, 'opsin', name);
      assert.equal(canonical(found.smiles), canonical(smiles), name);
    }
    assert.deepEqual(net.asked, []);
  } finally {
    net.done();
  }
});

test('structureFromName: none, and why', async () => {
  // OPSIN reads nothing, PubChem not asked
  let net = pubchem(() => null);
  try {
    assert.deepEqual(await structureFromNameFor('phenylethanoic acidx'), { smiles: null, why: 'unread' });
    assert.deepEqual(await structureFromNameFor('   '), { smiles: null, why: 'unread' });
    assert.deepEqual(net.asked, []);
  } finally {
    net.done();
  }
  // asked: PubChem has it (a name OPSIN doesn't know), has none, or can't be reached
  net = pubchem((name) => (name === 'aspirin' ? { status: 200, body: { PropertyTable: { Properties: [{ CID: 2244, SMILES: 'CC(=O)OC1=CC=CC=C1C(=O)O', Title: 'Aspirin' }] } } }
    : name === 'nonsensium' ? { status: 404, body: { Fault: { Code: 'PUGREST.NotFound' } } } : null));
  try {
    assert.deepEqual(await structureFromNameFor('aspirin', { pubchem: true }), { smiles: 'CC(=O)OC1=CC=CC=C1C(=O)O', from: 'pubchem', cid: 2244, title: 'Aspirin' });
    assert.deepEqual(await structureFromNameFor('nonsensium', { pubchem: true }), { smiles: null, why: 'unknown' });
    const away = await structureFromNameFor('unreachablium', { pubchem: true });
    assert.equal(away.why, 'failed');
    assert.ok(away.detail);
    // (a name OPSIN reads never goes to PubChem, asked or not)
    assert.equal((await structureFromNameFor('ethanol', { pubchem: true })).from, 'opsin');
    assert.deepEqual([...new Set(net.asked)], ['aspirin', 'nonsensium', 'unreachablium']); // (an unreachable server tried again)
  } finally {
    net.done();
  }
});
