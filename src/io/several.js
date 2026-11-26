// Several structures typed at once into the search bar or the name field (Templates.jsx draws them in a row).

// Several structures typed at once: `;` between two side by side, `->`, `→` or a spaced ` > ` between a step and the
// next (a reaction arrow); not an InChI (it has ; of its own), nor a reaction SMILES (>> or > without spaces). [{ text,
// arrow (one before it) }], two or more, else null.
export function splitStructures(text) {
  if (!text || text.startsWith('InChI=') || text.includes('>>')) return null;
  const parts = [];
  let arrow = false;
  for (const token of text.split(/(;|->|→| > )/)) {
    if (token === ';') continue;
    if (token === '->' || token === '→' || token === ' > ') {
      arrow = true;
      continue;
    }
    const part = token.trim();
    if (!part) continue;
    parts.push({ text: part, arrow: parts.length > 0 && arrow });
    arrow = false;
  }
  return parts.length > 1 ? parts : null;
}
