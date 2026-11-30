// Several structures typed at once into the search bar or the name field (Templates.jsx draws them in a row).

// Several structures typed at once: `;` between two side by side, `->`, `→` or a spaced ` > ` between a step and the
// next (a reaction arrow); not an InChI (it has ; of its own), nor a reaction SMILES (>> or > without spaces). [{ text,
// arrow (one before it) }], two or more, else null.
// Not separators: a dative bond in a SMILES, `->` with no space round it next to a bracket atom (RDKit's N->[Pt], as
// olomol reads it); a `;` inside an InChI not followed by a space (InChI=1S/2ClH.Ca/h2*1H;/q;+2/p-2).
const SEPARATOR = /;|->|→| > /g;
export function splitStructures(text) {
  if (!text || text.includes('>>')) return null;
  const parts = [];
  let arrow = false;
  let start = 0;
  const add = (part) => {
    if (!part) return;
    parts.push({ text: part, arrow: parts.length > 0 && arrow });
    arrow = false;
  };
  for (const match of text.matchAll(SEPARATOR)) {
    const [separator] = match;
    const [before, after] = [text[match.index - 1] ?? '', text[match.index + separator.length] ?? ''];
    const current = text.slice(start, match.index).trim();
    if (separator === '->' && !/\s/.test(before) && !/\s/.test(after) && (after === '[' || before === ']')) continue;
    if (separator === ';' && current.startsWith('InChI=') && after && !/\s/.test(after)) continue;
    add(current);
    if (separator !== ';') arrow = true;
    start = match.index + separator.length;
  }
  add(text.slice(start).trim());
  return parts.length > 1 ? parts : null;
}
