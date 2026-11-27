# Octet Draw's namer

The structure-to-name code of [Octet Draw](https://github.com/SamChemMan/Octet-Draw) by Sam Ellis, under the
Apache License 2.0 (`LICENSE`, `NOTICE`). olomol names molecules with it (`src/chem/naming.js`) and checks each name
by reading it back with OPSIN (`src/vendor/opsin`).

Taken from Octet Draw at commit `0b0818d` (2026-11-23): `namer.ts`, `namer-hetero.ts`, `namer-maingroup.ts`,
`namer-multiplicative.ts`, `metals.ts`, `fusion.ts` and `vonbaeyer.ts`, the files the namer needs. Their
`import type` lines name two files of Octet's (`naming.ts`, `render.ts`) that are not here: types only, removed when
the code is built.

## Changes

olomol's copy of `namer.ts` has seven changes. The first six are fixes, each with a check added to Octet's own tests;
the seventh is for olomol's numbering (tests/naming.test.mjs and the browser check `naming`):

1. Two carbamates that share an N are not a dicarbonate (Boc₂N–R was named di-tert-butyl dicarbonate).
2. A salt with a Stock number and two kinds of ion keeps its multiplying prefixes (nickel(III) bis(methanide)
   anilinide).
3. A formamidine on N is not carbamimidoyl.
4. Anions of phosphonic, phosphinic and sulfamic acids are named from the acid (methylphosphonate, ethylsulfamate).
5. Isocyanides: the prefix isocyano.
6. Acyl azides and carbonazidates, named as acid pseudohalides (acetyl azide, methyl carbonazidate).
7. `iupacNumbering`: the numbering of the parent and of its substituents, the
   substituents primed in the order the name cites them; for it, `nameParent` and `parentName` also return the
   parent's atoms and its substituents' names.

The other six files are unchanged.
