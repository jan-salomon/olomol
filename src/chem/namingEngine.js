// Names: Octet Draw's namer (src/vendor/octet, Apache-2.0) and OPSIN 2.8 (src/vendor/opsin,
// MIT), which reads a name back as a structure. OPSIN loads the first time it is asked (1.6 MB of code and 6.9 MB of
// data, about 1.5 MB as downloaded).
// Run in a worker in the browser (namingWorker.js), in the same thread in Node (the tests).
import { iupacNameWhy, iupacNumbering } from '../vendor/octet/namer.ts';
import dataUrl from '../vendor/opsin/opsin-data.bin?url';
import { countedBody } from '../io/download.js';

export { iupacNameWhy, iupacNumbering };

let opsin = null;

// OPSIN's resources come in one file: [name length (u16), name (latin1), size (i32), bytes], repeated, ending with a
// zero length (src/vendor/opsin/README.md)
function unpack(data) {
  const view = new DataView(data);
  const files = new Map();
  const latin1 = new TextDecoder('latin1');
  for (let p = 0; ;) {
    const n = view.getUint16(p);
    p += 2;
    if (!n) break;
    const name = latin1.decode(new Uint8Array(data, p, n));
    p += n;
    const size = view.getInt32(p);
    p += 4;
    files.set(name, new Int8Array(data, p, size));
    p += size;
  }
  return files;
}

// OPSIN, loaded once; onProgress(share done, null when done) while its data downloads
function loadOpsin(onProgress) {
  opsin ??= (async () => {
    onProgress(0);
    try {
      const [mod, body] = await Promise.all([import('../vendor/opsin/opsin.js'), countedBody(dataUrl, __OPSIN_DATA_SIZE__, onProgress)]);
      const files = unpack(await new Response(body).arrayBuffer());
      globalThis.opsinResource = (name) => files.get(name) ?? null;
      mod.init();
      return mod;
    } catch (error) {
      opsin = null; // (the next question tries again)
      throw error;
    } finally {
      onProgress(null);
    }
  })();
  return opsin;
}

// The structure OPSIN reads a name as (SMILES), or null
export async function readName(name, onProgress = () => {}) {
  return (await loadOpsin(onProgress)).parseToSmiles(name) ?? null;
}
