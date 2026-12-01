// Structures from names, for a page (get('structureFromName')): OPSIN here in the browser first; PubChem only where
// the page asks for it (pubchem: true), so that what a student types needn't leave the browser.
//   → { smiles, from: 'opsin' | 'pubchem' (with its cid and title) }, or { smiles: null, why }: why 'unread' (OPSIN
//   reads no structure from it, and PubChem wasn't asked), 'unknown' (not on PubChem either), 'failed' (OPSIN didn't
//   load, or PubChem couldn't be reached: `detail` says what)
import { readName } from '../chem/naming.js';
import { lookUp } from '../io/pubchem.js';

export async function structureFromNameFor(text, { pubchem = false } = {}) {
  const name = String(text ?? '').trim();
  if (!name) return { smiles: null, why: 'unread' };
  const read = await readName(name);
  if (read.smiles) return { smiles: read.smiles, from: 'opsin' };
  if (!pubchem) return read.why === 'failed' ? { smiles: null, why: 'failed', detail: read.detail } : { smiles: null, why: 'unread' };
  try {
    const found = await lookUp(name);
    return { smiles: found.smiles, from: 'pubchem', cid: found.cid, title: found.title };
  } catch (error) {
    return error?.notFound ? { smiles: null, why: 'unknown' } : { smiles: null, why: 'failed', detail: String(error?.message ?? error) };
  }
}
