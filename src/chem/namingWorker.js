// Names in a background thread (namingEngine.js: Octet Draw's namer and OPSIN).
// Messages: { id, op: 'name', graph } -> { id, result: { name?, why? } }; { id, op: 'read', name } -> { id, result:
// SMILES or null }; { id, op: 'locants', graph } -> { id, result: each atom's locant in its name, its substituents'
// primed (1′, 1″), or undefined }; failing: { id, error }. While OPSIN's data downloads: { progress } (the share done; null: done).
import { iupacNameWhy, iupacNumbering, readName } from './namingEngine.js';

const progress = (share) => self.postMessage({ progress: share });

self.onmessage = async ({ data: { id, op, graph, name } }) => {
  try {
    let result;
    if (op === 'name') result = iupacNameWhy(graph);
    else if (op === 'read') result = await readName(name, progress);
    else if (op === 'locants') result = iupacNumbering(graph);
    else throw new Error(`unknown operation ${op}`);
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  }
};
