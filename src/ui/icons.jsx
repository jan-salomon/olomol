// Line icons, 24×24, drawn in the current text colour. Class "ic": Settings → Icons, Duotone tints their closed shapes
// (app.css html.icons-duotone, iconStyle.js); an open path that should be tinted too has class "tint", a closed one
// that should stay empty has fill="none".

const Icon = ({ children, size = 20, ...rest }) => (
  <svg className="ic" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
    {children}
  </svg>
);

const hexagon = (cx, cy, r, extra = {}) => {
  const points = Array.from({ length: 6 }, (_, k) => {
    const a = -Math.PI / 2 + (k * Math.PI) / 3;
    return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
  }).join(' ');
  return <polygon points={points} {...extra} />;
};

// The inner lines of benzene's three double bonds: every other edge of the
// hexagon (corner at the top), moved towards the middle and shortened.
function benzeneInner() {
  const corner = (k) => [12 + 8 * Math.cos(-Math.PI / 2 + (k * Math.PI) / 3), 12 + 8 * Math.sin(-Math.PI / 2 + (k * Math.PI) / 3)];
  const inward = (p, t) => [12 + (p[0] - 12) * t, 12 + (p[1] - 12) * t];
  return [0, 2, 4].map((k) => {
    const [p, q] = [inward(corner(k), 0.7), inward(corner(k + 1), 0.7)];
    const [a, b] = [[p[0] + (q[0] - p[0]) * 0.15, p[1] + (q[1] - p[1]) * 0.15], [q[0] - (q[0] - p[0]) * 0.15, q[1] - (q[1] - p[1]) * 0.15]];
    return `M${a[0].toFixed(2)} ${a[1].toFixed(2)}L${b[0].toFixed(2)} ${b[1].toFixed(2)}`;
  }).join('');
}

export const polygonPoints = (n, cx, cy, r) => Array.from({ length: n }, (_, k) => {
  const start = n === 4 || n === 8 ? -Math.PI / 2 + Math.PI / n : -Math.PI / 2;
  const a = start + (2 * Math.PI * k) / n;
  return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
}).join(' ');

// The paint tool: a beaker with its measuring marks, tipped to pour onto the canvas (to its right), its solution and
// the drop falling from its spout in `colour` (the rail: the colour it paints; the bar's ink where that is not known).
// Drawn pouring to the left and mirrored; the solution's level is a polygon (the beaker's inside below a level line,
// worked out once), so that no clip path, and no id, is needed.
const BEAKER_TILT = 'translate(2.6 0.2) rotate(-32 12 12) translate(12 12) scale(0.82) translate(-12 -12)';
export const paintIcon = (colour = 'currentColor') => (
  <Icon size={22}>
    <g transform="matrix(-1 0 0 1 24 0)">
      <path d="M18.24 10.6L20.46 14.15L20.66 14.69L20.64 15.26L20.41 15.79L19.99 16.18L15.12 19.22L14.58 19.43L14.01 19.41L13.48 19.17L13.09 18.75L7.99 10.6Z" fill={colour} stroke="none" />
      <g transform={BEAKER_TILT}>
        <path d="M4.4 3.6c1.1 0 1.8.6 1.8 1.8v12.4a1.8 1.8 0 001.8 1.8h7a1.8 1.8 0 001.8-1.8V3.6" />
        <path d="M13.6 7.2h3.2M14.6 10h2.2" strokeWidth="1.4" />
      </g>
      <path d="M4.6 13.4s1.8 2.2 1.8 3.4a1.8 1.8 0 01-3.6 0c0-1.2 1.8-3.4 1.8-3.4z" fill={colour} strokeWidth="1.2" />
    </g>
  </Icon>
);

// The Pattern row's swatches (Inspector.jsx): a 16 × 16 frame with rounded corners, its pattern in it
const swatch = <rect x="4" y="4" width="16" height="16" rx="2.6" />;
const GRID = [8.5, 12, 15.5];

export const icons = {
  patternNone: <Icon><rect x="4" y="4" width="16" height="16" rx="2.6" fill="currentColor" fillOpacity="0.3" /></Icon>,
  patternHatch: <Icon>{swatch}<path strokeWidth="1.35" d="M4.6 11.4L11.4 4.6M5.2 18.8L18.8 5.2M12.6 19.4L19.4 12.6" /></Icon>,
  patternLines: <Icon>{swatch}<path strokeWidth="1.35" d="M9.3 4v16M14.7 4v16" /></Icon>,
  patternDots: <Icon>{swatch}<g fill="currentColor" stroke="none">{GRID.flatMap((x) => GRID.map((y) => <circle key={`${x},${y}`} cx={x} cy={y} r="1.15" />))}</g></Icon>,
  patternCross: <Icon>{swatch}<path strokeWidth="1.35" d="M4.6 11.4L11.4 4.6M5.2 18.8L18.8 5.2M12.6 19.4L19.4 12.6M4.6 12.6L11.4 19.4M5.2 5.2L18.8 18.8M12.6 4.6L19.4 11.4" /></Icon>,
  patternRings: <Icon>{swatch}<g strokeWidth="1.35">{[9, 15].flatMap((x) => [9, 15].map((y) => <circle key={`${x},${y}`} cx={x} cy={y} r="2" />))}</g></Icon>,
  patternWaves: <Icon>{swatch}<path strokeWidth="1.35" d="M7 9.2c1.25-1.5 2.5-1.5 3.3 0s2.05 1.5 3.3 0 2.05-1.5 3.3 0M7 14.8c1.25-1.5 2.5-1.5 3.3 0s2.05 1.5 3.3 0 2.05-1.5 3.3 0" /></Icon>,
  patternDashes: <Icon>{swatch}<path strokeWidth="1.6" strokeLinecap="butt" d="M6 8.5h4M14 8.5h4M4 12h2.6M10 12h4M17.4 12h2.6M6 15.5h4M14 15.5h4" /></Icon>,
  select: <Icon><path d="M5 3.5l13 6.2-5.6 1.7-2.2 5.6z" /><path d="M12.6 11.6l5 5" /></Icon>,
  // Select more (the selection bar, touch): a box selected, one more dashed, a + (was ⊕, the positive charge)
  selectMore: <Icon><rect x="3" y="3" width="11" height="11" rx="2" /><rect x="10" y="10" width="11" height="11" rx="2" strokeDasharray="2.2 2" /><path d="M13.2 15.5h4.6M15.5 13.2v4.6" /></Icon>,
  lasso: <Icon><path d="M6.5 15.5c-2.6-1.4-3.6-3.6-2.6-5.9C5.3 6.4 10 4.5 14.6 5.3c4.6.8 6.6 3.9 4.9 6.7-1.6 2.6-6.3 3.9-10.6 3.4" strokeDasharray="2.4 2.2" /><path d="M7 15.4c-.5 1.6.3 3.1 2 3.6" /></Icon>,
  erase: <Icon><path d="M8.5 19.5h11" /><path d="M4.6 14.7l9.2-9.2a1.8 1.8 0 012.6 0l3.1 3.1a1.8 1.8 0 010 2.6l-7.9 7.9H8.4z" /><path d="M9.3 10l5.7 5.7" /></Icon>,
  single: <Icon><path d="M5 18L19 6" /></Icon>,
  double: <Icon><path d="M4.4 15.8L16.6 5.4M7.4 19.4L19.6 9" /></Icon>,
  triple: <Icon><path d="M3.8 14.4L15.2 4.6M5.9 17.4L18.1 7M8.9 20.4L20.2 10.6" /></Icon>,
  wedge: <Icon><path d="M5 18.5L17.2 4.6l2.6 2.4z" fill="currentColor" /></Icon>,
  hash: <Icon><path d="M6.3 16.9l.9.9M8.5 13.9l2 1.9M10.8 10.9l3 2.8M13.1 7.9l4 3.8M15.4 4.9l4.9 4.6" /></Icon>,
  wavy: <Icon><path d="M4 19c1.3-2.2 2.9-.1 4.2-2.2s1-3.6 2.4-5.4 3-.3 4.4-2.1 1-3.6 2.4-5.4" /></Icon>,
  partial: <Icon><path d="M5 18L19 6" strokeDasharray="3 2.6" /></Icon>,
  hbond: <Icon><path d="M5 18L19 6" strokeDasharray="0 3.6" strokeWidth="2.4" /></Icon>,
  dative: <Icon><path d="M5 18l10.5-9" /><path d="M19.5 5.5l-6.6 1.6 3.4 3.9z" fill="currentColor" /></Icon>,
  chain: <Icon><path d="M3 15l4.5-6 4.5 6 4.5-6 4.5 6" /></Icon>,
  benzene: <Icon>{hexagon(12, 12, 8)}<path d={benzeneInner()} /></Icon>,
  aromatic: <Icon>{hexagon(12, 12, 8)}<circle cx="12" cy="12" r="4.3" fill="none" /></Icon>,
  ring: <Icon>{hexagon(12, 12, 8)}</Icon>,
  atom: <Icon><circle cx="12" cy="12" r="8" /><text x="12" y="16" fontSize="10" textAnchor="middle" fill="currentColor" stroke="none" fontWeight="600">C</text></Icon>,
  // Draw the H / Hide the H, Draw out / Abbreviate: what gets drawn solid, what stays implied faded and dashed (the H
  // as balls on their bonds; a label R and the group it stands for), each pair one picture both ways
  drawH: <Icon><path d="M3 20.5L9 15M9 15V8.5M9 15l6.2 3.1" /><circle cx="9" cy="6.3" r="2.2" fill="currentColor" stroke="none" /><circle cx="17.3" cy="19.2" r="2.2" fill="currentColor" stroke="none" /><text x="18" y="9.5" fontSize="10" textAnchor="middle" fill="currentColor" stroke="none" fontWeight="650">H</text></Icon>,
  hideH: <Icon><path d="M3 20.5L9 15" /><g opacity=".5"><path d="M9 15V8.5M9 15l6.2 3.1" strokeDasharray="1.4 2" /><circle cx="9" cy="6.3" r="2.2" /><circle cx="17.3" cy="19.2" r="2.2" /><text x="18" y="9.5" fontSize="10" textAnchor="middle" fill="currentColor" stroke="none" fontWeight="650">H</text></g></Icon>,
  drawOut: <Icon><g opacity=".5"><text x="7" y="10.5" fontSize="10.5" textAnchor="middle" fill="currentColor" stroke="none" fontWeight="650">R</text><path d="M3.5 13h7" strokeDasharray="1.4 2" /></g>{hexagon(15.8, 15.8, 5.4)}</Icon>,
  abbreviate: <Icon><g opacity=".5">{hexagon(8.2, 15.8, 5.4, { strokeDasharray: '1.4 2' })}</g><text x="17" y="10.5" fontSize="10.5" textAnchor="middle" fill="currentColor" stroke="none" fontWeight="650">R</text><path d="M13.5 13h7" /></Icon>,
  deltaPlus: <Icon><text x="3" y="17" fontSize="13" fill="currentColor" stroke="none">δ</text><path d="M14 10h7M17.5 6.5v7" /></Icon>,
  deltaMinus: <Icon><text x="3" y="17" fontSize="13" fill="currentColor" stroke="none">δ</text><path d="M14 10h7" /></Icon>,
  plusCharge: <Icon><circle cx="12" cy="12" r="8" /><path d="M12 8.5v7M8.5 12h7" /></Icon>,
  minusCharge: <Icon><circle cx="12" cy="12" r="8" /><path d="M8.5 12h7" /></Icon>,
  radical: <Icon><path d="M15.5 9.2a5.2 5.2 0 1 0 0 7.6" /><circle cx="19" cy="6" r="2.1" fill="currentColor" stroke="none" /></Icon>,
  pairs: <Icon><circle cx="10.5" cy="13.5" r="4.6" /><circle cx="8.2" cy="5" r="1.4" fill="currentColor" stroke="none" /><circle cx="12.8" cy="5" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="11.2" r="1.4" fill="currentColor" stroke="none" /><circle cx="19" cy="15.8" r="1.4" fill="currentColor" stroke="none" /></Icon>,
  // orbitals: a p orbital (one lobe shaded), a hybrid (a big lobe, a small one behind), an s orbital round its atom
  orbitalP: <Icon><path d="M12 12C10.7 9.2 9.3 7.8 9.3 5.8a2.7 2.7 0 0 1 5.4 0c0 2-1.4 3.4-2.7 6.2z" fill="currentColor" /><path d="M12 12c-1.3 2.8-2.7 4.2-2.7 6.2a2.7 2.7 0 0 0 5.4 0c0-2-1.4-3.4-2.7-6.2z" /></Icon>,
  orbitalHybrid: <Icon><path d="M9 12c3-1.7 4.6-3.7 7.4-3.7a3.7 3.7 0 0 1 0 7.4c-2.8 0-4.4-2-7.4-3.7z" fill="currentColor" /><path d="M9 12c-1-.8-1.9-1.7-3-1.7a1.7 1.7 0 0 0 0 3.4c1.1 0 2-.9 3-1.7z" /></Icon>,
  orbitalOverlap: <Icon><path d="M6.5 11C5.2 9.4 4.4 8.3 4.4 7a2.1 2.1 0 0 1 4.2 0c0 1.3-.8 2.4-2.1 4z" fill="currentColor" /><path d="M17.5 13c1.3 1.6 2.1 2.7 2.1 4a2.1 2.1 0 0 1-4.2 0c0-1.3.8-2.4 2.1-4z" fill="currentColor" /><path d="M8.6 12.4l1.1 1M11.4 14.9l1.1 1" /></Icon>,
  orbitalS: <Icon><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" /></Icon>,
  curve: <Icon><path d="M4.5 19.5C4 11 10.5 5 17.2 8.4" /><path d="M20.6 10.6l-5.3 1.1 1.9-5.3z" fill="currentColor" /></Icon>,
  // the fishhook: the curved arrow with one long barb, told from the curved arrow at a glance
  fishhook: <Icon><path d="M4.5 19.5C4 11 10.5 5 17.2 8.4l3 2.6" /><path d="M20.2 11L13.4 12.6" strokeWidth="1.9" /></Icon>,
  rxn: <Icon><path d="M3.5 12h15" /><path d="M21 12l-5-3.2v6.4z" fill="currentColor" /></Icon>,
  equilibrium: <Icon><path d="M3.5 9.5h16l-4-3M20.5 14.5h-16l4 3" /></Icon>,
  // (lying one way: the other harpoon shorter)
  equilibriumForward: <Icon><path d="M3.5 9.5h16l-4-3M15.5 14.5h-7l4 3" /></Icon>,
  equilibriumBack: <Icon><path d="M8.5 9.5h7l-4-3M20.5 14.5h-16l4 3" /></Icon>,
  resonance: <Icon><path d="M6 12h12" /><path d="M21 12l-4-2.8v5.6zM3 12l4-2.8v5.6z" fill="currentColor" /></Icon>,
  failed: <Icon><path d="M3.5 12h15" /><path d="M21 12l-5-3.2v6.4z" fill="currentColor" /><path d="M8.6 8.4l3.6 7.2M12.2 8.4l-3.6 7.2" /></Icon>,
  same: <Icon><path d="M4 9.5h16M4 14.5h16" /></Icon>,
  multistep: <Icon><path d="M2.5 9h11.3M7 15h11.3" /><path d="M17 9l-3.6-2.6v5.2zM21.5 15l-3.6-2.6v5.2z" fill="currentColor" /></Icon>,
  retro: <Icon><path d="M3.5 9.6h13.5M3.5 14.4h13.5M14.5 6l6 6-6 6" /></Icon>,
  plus: <Icon><path d="M12 5v14M5 12h14" /></Icon>,
  dipole: <Icon><path d="M4 12h12.5M7 8.5v7" /><path d="M20.5 12l-4.6-2.8v5.6z" fill="currentColor" /></Icon>,
  bracket: <Icon><path d="M8 4.5H5v15h3M16 4.5h3v15h-3" /><text x="21.5" y="7" fontSize="6" fill="currentColor" stroke="none">‡</text></Icon>,
  text: <Icon><path d="M5 6.5V5h14v1.5M12 5v14M9.5 19h5" /></Icon>,
  // a name: a tag, as on a bottle
  name: <Icon><path d="M3.5 12.6V4.5a1 1 0 011-1h8.1l8 8a1.4 1.4 0 010 2l-7.1 7.1a1.4 1.4 0 01-2 0z" /><circle cx="8.2" cy="8.2" r="1.5" fill="none" /></Icon>,
  // put under the molecule: a ring, lines of text under it
  putBelow: <Icon><path d="M12 2.8l4.3 2.5v4.9L12 12.7l-4.3-2.5V5.3z" /><path d="M5.5 16.5h13M8 20h8" /></Icon>,
  // a text's lines from the left, centred, from the right
  alignLeft: <Icon size={18}><path d="M4 6h16M4 10h10M4 14h16M4 18h10" /></Icon>,
  alignCentre: <Icon size={18}><path d="M4 6h16M7 10h10M4 14h16M7 18h10" /></Icon>,
  alignRight: <Icon size={18}><path d="M4 6h16M10 10h10M4 14h16M10 18h10" /></Icon>,
  paint: paintIcon(),
  highlighter: <Icon size={16}><path d="M9 15l-3 3h5l1.5-1.5M9 15l7.5-7.5a2 2 0 012.8 2.8L11.8 17.8z" /></Icon>,
  undo: <Icon><path d="M9 7L4.5 11.5 9 16" /><path d="M5 11.5h9.5a5 5 0 010 10H11" /></Icon>,
  redo: <Icon><path d="M15 7l4.5 4.5L15 16" /><path d="M19 11.5H9.5a5 5 0 000 10H13" /></Icon>,
  newDoc: <Icon><path d="M6 3.5h8l4 4v13H6z" /><path d="M14 3.5v4h4M12 11v6M9 14h6" /></Icon>,
  open: <Icon><path d="M3.5 7.5v11h17v-9H12L10 7H3.5z" /><path d="M3.5 7.5V5.5h6l2 2" /></Icon>,
  save: <Icon><path d="M5 4h11.5L20 7.5V20H5z" /><path d="M8 4v5h7V4M8 20v-6h9v6" /></Icon>,
  export: <Icon><path d="M12 15V4M7.5 8.5L12 4l4.5 4.5" /><path className="tint" d="M5 14v6h14v-6" /></Icon>,
  install: <Icon><rect x="3.5" y="4.5" width="17" height="12" rx="2" /><path d="M12 7.5v5.5M9.5 10.5L12 13l2.5-2.5M8.5 20h7" /></Icon>,
  layout: <Icon><polygon points="9.5,8.5 14.3,11.25 14.3,16.75 9.5,19.5 4.7,16.75 4.7,11.25" /><path d="M18 2.8c.3 1.9 1.1 2.7 3 3-1.9.3-2.7 1.1-3 3-.3-1.9-1.1-2.7-3-3 1.9-.3 2.7-1.1 3-3z" /><path d="M20.5 11v2.6M19.2 12.3h2.6" /></Icon>,
  align: <Icon><path d="M4 3.5v17" /><rect x="6.5" y="6" width="12" height="4" rx="1" /><rect x="6.5" y="14" width="7" height="4" rx="1" /></Icon>,
  // a scheme in rows: a row to the right, down at its end, the next row back to the left
  snakeReaction: <Icon><circle cx="4.5" cy="6" r="2" /><path d="M8 6h7.5" /><path d="M18.5 6l-3-2v4z" fill="currentColor" /><path d="M19 9v5" /><path d="M19 16.5l-2-3h4z" fill="currentColor" /><circle cx="19" cy="19" r="1.6" /><path d="M15.5 19h-7" /><path d="M5.5 19l3-2v4z" fill="currentColor" /></Icon>,
  // one step round a cycle, clockwise: a molecule where it was (dashed) and where it goes, the arrow between, on its
  // wheel (mirrored: anticlockwise; was ↻, which every browser uses for Reload)
  stepClockwise: <Icon><circle cx="12" cy="12" r="7.5" opacity=".3" /><circle cx="5.5" cy="8.2" r="1.7" strokeDasharray="1.2 1.2" strokeWidth="1.2" /><circle cx="18.5" cy="8.2" r="1.9" fill="currentColor" stroke="none" /><path d="M6.09 7.38A7.5 7.5 0 0 1 15.69 5.47" /><path d="M18.89 8.45L17.59 3.71L14.32 6.65z" fill="currentColor" strokeWidth="1" /></Icon>,
  // Arrange by hand: a hand holding a molecule (was three linked dots, which read as Share)
  handGraph: <Icon><path d="M9.72 14V9.25a1.07 1.07 0 0 1 2.13 0V13.02M11.86 12.69V7.94a1.07 1.07 0 0 1 2.13 0v4.76M13.99 12.69V8.76a1.07 1.07 0 0 1 2.13 0v4.1M16.12 13.18V11.05a1.07 1.07 0 0 1 2.13 0v4.26c0 3.28-2.13 5.58-4.92 5.58-2.05 0-3.2-.9-4.18-2.46l-1.89-3.03a1.07 1.07 0 0 1 1.72-1.15l.82 1.15" />{hexagon(6, 6, 3.6)}</Icon>,
  // a cycle: molecules round a circle, arrows along it
  cycleReaction: <Icon><path d="M12 4.5a7.5 7.5 0 0 1 7.2 5.4" /><path d="M19.7 12.6a7.5 7.5 0 0 1-5.1 6.4" /><path d="M9.4 19a7.5 7.5 0 0 1-4.9-6.2" /><path d="M4.6 9.6A7.5 7.5 0 0 1 9 5.1" /><path d="M19.4 10.2l.1-2.4-2 .9z" fill="currentColor" /><circle cx="12" cy="4.2" r="1.3" /><circle cx="19.8" cy="11.8" r="1.3" /><circle cx="12" cy="19.6" r="1.3" /><circle cx="4.3" cy="11.8" r="1.3" /></Icon>,
  // the cycle laid out again running clockwise (mirrored: anticlockwise), Arrange → Network: its molecules round a
  // circle, one big arrow over the top (Runs; the arrow told apart from across a room, unlike the circle's own heads)
  cycleRuns: <Icon><circle cx="12" cy="14" r="6" strokeDasharray="2 2.2" /><circle cx="12" cy="8" r="1.6" fill="currentColor" stroke="none" /><circle cx="17.2" cy="17" r="1.6" fill="currentColor" stroke="none" /><circle cx="6.8" cy="17" r="1.6" fill="currentColor" stroke="none" /><path d="M5 3.8h11" /><path d="M20.2 3.8l-4.6-2.9v5.8z" fill="currentColor" stroke="none" /></Icon>,
  alignReaction: <Icon><circle cx="5" cy="12" r="2.6" /><path d="M9.8 12h6.5" /><path d="M19 12l-3-2v4z" fill="currentColor" /><path d="M4 18.5h16" strokeDasharray="1.5 2" /></Icon>,
  turn3d: <Icon><path d="M12 3.5l7.5 4.3v8.4L12 20.5l-7.5-4.3V7.8z" /><path d="M4.5 7.8L12 12l7.5-4.2M12 12v8.5" /></Icon>,
  snap: <Icon><path d="M4 18L18 6" strokeDasharray="2 2.4" /><path d="M4 18h16" /><path d="M14 13.6a6 6 0 01.8 4.4" /></Icon>,
  flipH: <Icon><path d="M12 3v18" strokeDasharray="2 2" /><path d="M9 7L4 17h5zM15 7l5 10h-5z" /></Icon>,
  flipV: <Icon><path d="M3 12h18" strokeDasharray="2 2" /><path d="M7 9L17 4v5zM7 15l10 5v-5z" /></Icon>,
  // a bond (bold), the way across it and back: what is on one side goes to the other
  flipBond: <Icon><path d="M3.5 20.5L20.5 3.5" strokeWidth="2.4" /><path d="M8.6 7.2c3.4-1.6 7.6 2.6 8.2 8.2" strokeWidth="1.5" /><path d="M5.6 8.6l4.6-3.8.4 4.4z" fill="currentColor" strokeWidth="1" /><path d="M15.4 18.6l3.8-4.6-4.4-.4z" fill="currentColor" strokeWidth="1" /></Icon>,
  // a chair (taller than drawn, to read at this size), and a two-way arrow over it
  chairTurn: <Icon><path d="M2.7 13l7.1 3.1 7.2-3.1 4.3 7.4-7.1-3.1-7.1 3.1z" /><path d="M12 10.2A7.5 3 0 1 1 19.5 7.2" /><path d="M17.6 6.3l1.9.9.9-1.9" /></Icon>,
  ringFlip: <Icon><path d="M2.7 12l7.1 3.1 7.2-3.1 4.3 7.4-7.1-3.1-7.1 3.1z" /><path d="M6 8a7.5 4.5 0 0 1 12 0" /><path d="M4.4 6.2l1.6 1.9 2.2-.9M19.6 6.2L18 8.1l-2.2-.9" /></Icon>,
  fischer: <Icon><path d="M12 2.5v19M6 7.5h12M6 12h12M6 16.5h12" /></Icon>,
  zigzag: <Icon><path d="M2.5 16l4.75-6 4.75 6 4.75-6 4.75 6" /><path d="M12 16l-1.4-9h2.8z" fill="currentColor" stroke="none" /></Icon>,
  newman: <Icon><circle cx="12" cy="12" r="5.5" /><path d="M12 12V2.5M12 12l8.2 4.75M12 12l-8.2 4.75M16.76 9.25l3.9-2.25M12 17.5v4.5M7.24 9.25l-3.9-2.25" /></Icon>,
  sawhorse: <Icon><path d="M8 16L16 8M8 16v5.5M8 16l-4.5-2.5M8 16l4 1.5M16 8V2.5M16 8l4.5 2.5M16 8l-4-1.5" /></Icon>,
  // seen from the other side, as if walked round it (not a mirror: flipH): the projection, small, an arrow over it
  newmanOther: <Icon><circle cx="12" cy="16.3" r="4.2" /><path d="M12 16.3v-4.2M12 16.3l3.64 2.1M12 16.3l-3.64 2.1" /><path d="M3.5 11C4.8 3.4 19.2 3.4 20.5 11" /><path d="M18 9.9l2.5 1.1 1.1-2.5" /></Icon>,
  sawhorseOther: <Icon><path d="M9.8 19.6l4.8-4.8M9.8 19.6v2.9M9.8 19.6L7 18.2M9.8 19.6l2.6 1M14.6 14.8v-2.9M14.6 14.8l2.8 1.4M14.6 14.8L12 13.8" /><path d="M3.5 11C4.8 3.4 19.2 3.4 20.5 11" /><path d="M18 9.9l2.5 1.1 1.1-2.5" /></Icon>,
  haworth: <Icon><path d="M3.5 12l4.5-4h8l4.5 4-4.5 3.5H8z" /><path d="M8 15.5h8" strokeWidth="3.2" /><path d="M8 8V3.5M16 15.5V20.5" /></Icon>,
  zoomIn: <Icon><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L20 20M10.5 8v5M8 10.5h5" /></Icon>,
  zoomOut: <Icon><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L20 20M8 10.5h5" /></Icon>,
  fit: <Icon><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /></Icon>,
  settings: <Icon><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></Icon>,
  debug: <Icon><rect x="7" y="7.5" width="10" height="12" rx="5" /><path d="M12 11v8M7 12.5H3.5M20.5 12.5H17M7.6 16.5l-3 2M16.4 16.5l3 2M7.6 9l-2.8-2M16.4 9l2.8-2M9.5 7.5a2.5 2.5 0 015 0" /></Icon>,
  keyboard: <Icon><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><path d="M6 9.5h.01M9.3 9.5h.01M12.6 9.5h.01M15.9 9.5h.01M18.2 9.5h.01M6 12.5h.01M18.2 12.5h.01M8.5 15h7" strokeWidth="2" /></Icon>,
  info: <Icon><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.6v.4" /></Icon>,
  trash: <Icon><path className="tint" d="M6.5 7l1 13h9l1-13" /><path d="M4.5 7h15M9.5 7V4.5h5V7M10 11v5.5M14 11v5.5" /></Icon>,
  close: <Icon><path d="M6 6l12 12M18 6L6 18" /></Icon>,
  // a video: a play triangle in a circle
  play: <Icon><circle cx="12" cy="12" r="9" /><path d="M10 8.3l5.6 3.7-5.6 3.7z" fill="currentColor" /></Icon>,
  chevron: <Icon><path d="M9 6l6 6-6 6" /></Icon>,
  // a tab moved one place left, right (its menu, touch): an arrow to the end (were Undo and Redo)
  moveLeft: <Icon><path d="M4.5 5v14M20 12H8M12.5 7.5L8 12l4.5 4.5" /></Icon>,
  moveRight: <Icon><path d="M19.5 5v14M4 12h12M11.5 7.5L16 12l-4.5 4.5" /></Icon>,
  swap: <Icon><path d="M4 8h13l-3-3M20 16H7l3 3" /></Icon>,
  cut: <Icon><circle cx="6.5" cy="6.5" r="2.5" /><circle cx="6.5" cy="17.5" r="2.5" /><path d="M8.6 8l11 9.5M8.6 16l11-9.5" /></Icon>,
  paste: <Icon><rect x="5.5" y="5" width="13" height="15.5" rx="2" /><path d="M9 5V3.8h6V5M9 10.5h6M9 14h4" /></Icon>,
  present: <Icon><rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M12 16v3M8 20.5h8M10 8.2v4.6l4-2.3z" /></Icon>,
  more: <Icon><circle cx="5.5" cy="12" r="1.4" fill="currentColor" /><circle cx="12" cy="12" r="1.4" fill="currentColor" /><circle cx="18.5" cy="12" r="1.4" fill="currentColor" /></Icon>,
  objects: <Icon><rect x="3.5" y="4.5" width="4" height="4" rx="1" /><rect x="3.5" y="15.5" width="4" height="4" rx="1" /><path d="M11 6.5h9.5M14 12h6.5M11 17.5h9.5M8.5 12h2.5" /><rect x="6.5" y="10" width="4" height="4" rx="1" /></Icon>,
  group: <Icon><rect x="3.5" y="3.5" width="17" height="17" rx="2.5" strokeDasharray="3 2.5" /><rect x="7" y="7" width="5" height="5" rx="1" /><circle cx="15" cy="15" r="2.6" /></Icon>,
  ungroup: <Icon><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><circle cx="16.5" cy="16.5" r="3.5" /><path d="M14 5h5v5M5 14v5h5" strokeDasharray="2 2" /></Icon>,
  duplicate: <Icon><path d="M9 7.5h7l3.5 3.5v9.5H9z" /><path d="M6 16.5V4h7l1.5 1.5" /></Icon>,
  copy: <Icon><rect x="8" y="8" width="11.5" height="11.5" rx="2" /><path d="M5 15.5V5.5a1 1 0 011-1h9.5" /></Icon>,
  // Copy as picture: a picture (was the Copy icon itself)
  copyPicture: <Icon><rect x="3" y="4.5" width="18" height="15" rx="2" /><path d="M3.5 17l5-5 4 4 2.5-2.5 5.5 5.2" /><circle cx="15.5" cy="9" r="1.7" /></Icon>,
  search: <Icon><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5" /></Icon>,
  atomNumber: <Icon><path d="M3 18l5.5-3.5 5.5 3.5 5.5-3.5" /><text x="8.5" y="10.5" fontSize="8" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">1</text><text x="16" y="10.5" fontSize="8" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">2</text></Icon>,
  mail: <Icon><rect x="3.5" y="5.5" width="17" height="13" rx="2" /><path d="M4 7l8 6 8-6" /></Icon>,
  // two molecules (a dot each) held by a dashed link
  link: <Icon><circle cx="6" cy="12" r="3" /><circle cx="18" cy="12" r="3" /><path d="M9.5 12h5" strokeDasharray="1.5 2" /></Icon>,
  external: <Icon><path d="M14 4.5h5.5V10M19.5 4.5L11 13M17 14v4.5a1 1 0 01-1 1H5.5a1 1 0 01-1-1V8a1 1 0 011-1H10" /></Icon>,
  // Templates: a chemist's stencil, its shapes cut out (one path, even-odd: in duotone the plate is tinted, the holes not)
  templates: <Icon><path d="M5 4h14a2.5 2.5 0 0 1 2.5 2.5v11a2.5 2.5 0 0 1-2.5 2.5H5a2.5 2.5 0 0 1-2.5-2.5v-11A2.5 2.5 0 0 1 5 4zM8 6.8l2.77 1.6v3.2L8 13.2l-2.77-1.6V8.4zM15.6 7.4l2.85 2.07-1.09 3.36h-3.52l-1.09-3.36zM6.3 16.3a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 1 0-2.6 0z" fillRule="evenodd" /><path d="M12 16.3h6.5" /></Icon>,
  // the periodic table's outline, as lopsided as the real one (its columns as wide as there, H and He a little
  // wider): H alone at the top left, the s block two columns, the d block ten and sunk two rows, the p block five,
  // He at the top right; the f block below
  table: <Icon><path d="M2.2 3H3.8V4.7H5.4V8.1H14.9V4.7H20.15V3H21.75V14.9H2.2z" /><path d="M5.4 17h13.3v3.4H5.4z" /></Icon>,
  // the drawing shown (an eye), hidden (the eye struck through): a 3D model's drawing
  eye: <Icon><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></Icon>,
  eyeOff: <Icon><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /><path d="M4 20L20 4" /></Icon>,
  // the theme (Settings): as the system (half dark), light, dark
  themeAuto: <Icon><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" /></Icon>,
  // the icons' styles (Settings): a ring in lines, tinted grey, tinted blue (the grey from the text's colour, not the
  // icon's: the chosen button's icon is blue)
  styleSimple: <Icon>{hexagon(12, 12, 8, { fill: 'none' })}</Icon>,
  styleGrey: <Icon>{hexagon(12, 12, 8, { fill: 'currentColor', style: { fill: 'var(--text)', fillOpacity: 0.22 } })}</Icon>,
  styleBlue: <Icon>{hexagon(12, 12, 8, { fill: 'currentColor', style: { fill: 'var(--icon-blue)', fillOpacity: 'var(--icon-blue-alpha)' } })}</Icon>,
  sun: <Icon><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></Icon>,
  moon: <Icon><path d="M19 14.5A7.5 7.5 0 019.5 5a7.5 7.5 0 109.5 9.5z" /></Icon>,
};

export function RingIcon({ size: n, aromatic, px = 20 }) {
  if (aromatic) return icons.benzene;
  return (
    <Icon size={px}><polygon points={polygonPoints(n, 12, 12.5, n === 3 ? 8.5 : 8)} /></Icon>
  );
}
