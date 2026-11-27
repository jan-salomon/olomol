# OPSIN in the browser

[OPSIN](https://github.com/dan2097/opsin) 2.8.0 by Daniel Lowe (MIT), compiled from Java to JavaScript with
[TeaVM](https://teavm.org) 0.16.0 by Octet Draw (see its `tools/opsin`), copied from Octet Draw at commit `0b0818d`:

- `opsin.js`: OPSIN, its dependencies and the TeaVM runtime, as an ES module (`opsin.d.ts`: what it exports).
- `opsin-data.bin`: OPSIN's resources in one file, read through `globalThis.opsinResource(name)`. Octet's build adds
  two ring names to OPSIN's data (phthalocyanine and corrole).

`NOTICES.txt` holds the licences of everything in `opsin.js`: OPSIN (MIT), dk.brics.automaton (BSD-3-Clause, one
class changed by Octet), the TeaVM class library and runtime (Apache-2.0) and the Unicode character data it uses
(Unicode License v3).

olomol reads its namer's names back with it, in a worker (`src/chem/namingWorker.js`), loaded the first time a name
is asked for.
