// A colour as olomol keeps and draws it: a CSS hex colour, #rgb or #rrggbb (docs/olom.md), and for a highlight
// also one with a pattern, 'hatch:#f87171', 'lines:…' or 'dots:…' (docs/embed.md). Anything else is not a colour
// to olomol: a colour goes into the drawing's SVG markup as it stands, so one from a file, a link or an embedding
// page that isn't one of these is never kept or drawn.
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
// A highlight's patterns, told apart without colour (svg.js highlightPaint draws them): diagonal stripes (/), upright
// lines, dots, both diagonals, open circles, waves across, dashes staggered like bricks
export const PATTERNS = ['hatch', 'lines', 'dots', 'cross', 'rings', 'waves', 'dashes'];
const PATTERNED = new RegExp(`^(?:${PATTERNS.join('|')}):#(?:[0-9a-f]{3}|[0-9a-f]{6})$`, 'i');
const SPLIT = new RegExp(`^(${PATTERNS.join('|')}):(.+)$`, 'i'); // (as PATTERNED: 'HATCH:#F87171' a hatch too)
// A highlight's pattern and colour: 'hatch:#ffb3b3' → ['hatch', '#ffb3b3']; a plain one (or none) ['', it]
export const patternOf = (value) => {
  const m = SPLIT.exec(String(value ?? ''));
  return m ? [m[1].toLowerCase(), m[2]] : ['', value ?? null];
};
// A hex colour's six digits, '#rgb' written out as '#rrggbb' (for working out a mix of it), lower case
export const sixDigits = (colour) => {
  const hex = String(colour).replace('#', '').toLowerCase();
  return `#${hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex}`;
};
// (its colour alone: for what can't show a pattern, a 3D model's balls)
export const plainColour = (value) => patternOf(value)[1];

export const isColour = (value) => typeof value === 'string' && HEX.test(value);
export const isHighlight = (value) => typeof value === 'string' && (HEX.test(value) || PATTERNED.test(value));

// A drawing's colours and highlights that aren't one taken away (set to null: drawn in the default colour, not
// highlighted). Returns how many were.
export function cleanColours(doc) {
  let cleaned = 0;
  for (const [kind, things] of Object.entries(doc)) {
    if (!(things instanceof Map)) continue;
    // (a ring's fill is a highlight: its colour may have a pattern, 'hatch:#…')
    const fine = kind === 'fills' ? isHighlight : isColour;
    for (const thing of things.values()) {
      if (!thing || typeof thing !== 'object') continue;
      for (const key of ['color', 'colorOther']) {
        if (thing[key] != null && !fine(thing[key])) {
          thing[key] = null;
          cleaned++;
        }
      }
      if (thing.highlight != null && !isHighlight(thing.highlight)) {
        thing.highlight = null;
        cleaned++;
      }
    }
  }
  return cleaned;
}
