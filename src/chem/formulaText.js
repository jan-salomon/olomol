// Words of a text that read as chemical formulas, to write as formulas when a text is finished (H2SO4 → H₂SO₄,
// NH4+ → NH₄⁺), as the text window's Formula button does by hand. Strict, a wrong subscript being worse than none: a
// word is a formula only when it is all element symbols (and the usual abbreviations: Me, Et, Ph, R…), digits,
// brackets and a charge at its end, and there is something to write lower or higher (a digit after a symbol or a
// bracket, or that charge). Not: atom numbers in a text (C1, C3, an element with 1), SN1 and SN2, words with small
// letters of their own (pH, pKa), anything with - or + inside it.
import { isElement } from './elements.js';

const ABBREVIATIONS = new Set(['Me', 'Et', 'Pr', 'Bu', 'Ph', 'Ac', 'Bn', 'Bz', 'Ts', 'Ms', 'Tf', 'Cy', 'Ar', 'R', 'D', 'T']);
const NOT_FORMULAS = [/^S[NE]\d/i, /^C\d+'*$/, /^[A-Z][a-z]?1$/];

// Is this word (no spaces) a formula with something to format?
export function isFormulaWord(word) {
  if (/^\d*e[+\-−]$/.test(word)) return true; // (an electron: e-, 2e-)
  if (NOT_FORMULAS.some((pattern) => pattern.test(word))) return false;
  let rest = word.replace(/^\d+(?=[A-Z([])/, ''); // (a count in front, 2H2O: stays as it is)
  const charge = rest.match(/(\d*[+\-−])$/);
  if (charge) rest = rest.slice(0, -charge[1].length);
  if (!rest) return false;
  let depth = 0;
  let lower = false; // a digit after a symbol or a closing bracket
  let after = null; // what came last: 'symbol', 'close', 'digit', 'open', 'dot', 'count'
  for (let i = 0; i < rest.length;) {
    const two = rest.slice(i, i + 2);
    const one = rest[i];
    if (/[A-Z]/.test(one)) {
      const symbol = /^[A-Z][a-z]$/.test(two) && (isElement(two) || ABBREVIATIONS.has(two)) ? two : one;
      if (!isElement(symbol) && !ABBREVIATIONS.has(symbol)) return false;
      i += symbol.length;
      after = 'symbol';
    } else if (/\d/.test(one)) {
      // (after a hydrate's dot: its count, CuSO4·5H2O, written as it is)
      if (after !== 'symbol' && after !== 'close' && after !== 'digit' && after !== 'dot' && after !== 'count') return false;
      if (after === 'symbol' || after === 'close') lower = true;
      i += 1;
      after = after === 'dot' || after === 'count' ? 'count' : 'digit';
      continue;
    } else if (one === '(' || one === '[') {
      depth += 1;
      i += 1;
      after = 'open';
    } else if (one === ')' || one === ']') {
      if (--depth < 0 || after === 'open') return false;
      i += 1;
      after = 'close';
    } else if (one === '·' || one === '•') {
      i += 1;
      after = 'dot';
    } else return false;
  }
  if (depth !== 0) return false;
  return lower || Boolean(charge && after !== 'open');
}

// The formulas in a plain text: [{ start, end }] (character indices), each a word between spaces, commas,
// semicolons and slashes, without the punctuation after it or a bracket round it that isn't its own ("(H2O)").
export function formulaWords(text) {
  const found = [];
  for (const match of text.matchAll(/[^\s,;/]+/g)) {
    let [start, end] = [match.index, match.index + match[0].length];
    while (end > start && /[.:!?]/.test(text[end - 1])) end -= 1;
    const balance = (s) => [...s].reduce((n, ch) => n + (ch === '(' ? 1 : ch === ')' ? -1 : 0), 0);
    if (text[start] === '(' && balance(text.slice(start, end)) > 0) start += 1;
    if (text[end - 1] === ')' && balance(text.slice(start, end)) < 0) end -= 1;
    if (end > start && isFormulaWord(text.slice(start, end))) found.push({ start, end });
  }
  return found;
}
