// Words of a text that read as chemical formulas, written as formulas when the text is finished (chem/formulaText.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formulaWords, isFormulaWord } from '../src/chem/formulaText.js';

test('formulas: element symbols and abbreviations, digits, brackets, a charge at the end, with something to write lower or higher', () => {
  for (const word of ['H2SO4', 'H2O', 'CO2', 'NH4+', 'Ca2+', 'OH-', 'H+', 'Cl-', 'CO32-', 'Ca(OH)2', '[SiF6]2-', 'CH3COOH', 'Et3N', 'R2NH', 'D2O',
    '2H2O', 'Fe(III)Cl3', 'e-', 'H2', 'Br2', 'CuSO4·5H2O', 'NaBH4', 'Ph3P']) assert.ok(isFormulaWord(word), word);
});

test('not formulas: atom numbers, SN1/SN2, small letters, nothing to format, a sign inside', () => {
  for (const word of ['C1', 'C2', "C2'", 'N1', 'SN1', 'SN2', 'pH', 'pKa', 'E2', 'Step', 'NaOH', 'HCl', 'PCC', 'C-H', 'Fe(III)', 'UV', '2', 'Hello', 'IR', 'NMR', 'H', 'O2-H']) {
    assert.ok(!isFormulaWord(word), word);
  }
});

test('the formulas of a sentence, without the punctuation after them', () => {
  const text = 'H2, Pd/C (cat.) then 2 NaOH in H2O. SN2 at C1';
  assert.deepEqual(formulaWords(text).map(({ start, end }) => text.slice(start, end)), ['H2', 'H2O']);
});

test('several structures typed at once: ; side by side, -> → or a spaced > a reaction arrow; an InChI and a reaction SMILES not split', async () => {
  const { splitStructures } = await import('../src/io/several.js');
  assert.deepEqual(splitStructures('glucose; fructose'), [{ text: 'glucose', arrow: false }, { text: 'fructose', arrow: false }]);
  assert.deepEqual(splitStructures('glucose -> glucose-6-phosphate → F6P > F16BP').map((p) => p.arrow), [false, true, true, true]);
  assert.equal(splitStructures('CC>>CO'), null);
  assert.equal(splitStructures('CC>[Pd]>CO'), null);
  assert.equal(splitStructures('InChI=1S/2C2H4O2.Ca/c2*1-2(3)4;/h2*1H3,(H,3,4);/q;+2/p-2'), null);
  // (a dative bond in a SMILES is no arrow; an InChI after another structure keeps its own ;)
  assert.equal(splitStructures('N->[Pt](Cl)(Cl)<-N'), null);
  assert.deepEqual(splitStructures('N->[Pt](Cl)(Cl)<-N -> CC').map((p) => p.text), ['N->[Pt](Cl)(Cl)<-N', 'CC']);
  assert.deepEqual(splitStructures('CCO; InChI=1S/2ClH.Ca/h2*1H;/q;+2/p-2').map((p) => p.text), ['CCO', 'InChI=1S/2ClH.Ca/h2*1H;/q;+2/p-2']);
  assert.deepEqual(splitStructures('InChI=1S/CH4/h1H4; CCO').map((p) => p.text), ['InChI=1S/CH4/h1H4', 'CCO']);
  assert.deepEqual(splitStructures('CCO->CC=O').map((p) => p.arrow), [false, true]);
});
