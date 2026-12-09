// The panel on the right: what is selected and its properties, as in
// ChemSketch's property bar. Changes apply to everything selected of that
// kind, as one undo step each.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { abbreviateSelection, canAbbreviate, canDrawOut, chemistryMolfile, drawOutAbbreviations, isLoneMethyl, moleculeLabel, wholeMolecule } from '../editor/abbreviate.js';
import { aromatize, kekulize } from '../editor/aromatic.js';
import { drawHydrogens, hideHydrogens, hydrogenAction } from '../editor/hydrogens.js';
import { formulaOf, labNumbers } from '../chem/formula.js';
import { ABBREVIATIONS } from '../chem/abbreviations.js';
import { isElement, readIsotope, writtenSymbol } from '../chem/elements.js';
import { writeMolfile } from '../io/molfile.js';
import { identifiers } from '../io/rdkit.js';
import { bondsByAtom, flipArrowSides, reverseArrow } from '../model/doc.js';
import { settleRadical, showLewisPairs } from '../chem/valence.js';
import { fragments } from '../model/graph.js';
import { moleculeBox } from '../render/scene.js';
import { turnHalf } from '../arrange/align.js';
import { flatRing, toHaworth } from '../chem/toHaworth.js';
import { sawhorseOf, toSawhorse } from '../chem/toSawhorse.js';
import { toNewman } from '../chem/toNewman.js';
import { toZigzag } from '../chem/chains.js';
import { chairTurn, readChair, ringFlip, seenEndOn } from '../chem/ringFlip.js';
import { ringsOf } from '../render/scene.js';
import { drawAnew, putMade } from '../editor/tools/fischer.js';
import { ringToChair } from '../chem/toChair.js';
import { ringMotion } from '../editor/ringMotion.js';
import { getRDKit } from '../io/rdkit.js';
import { backGroups, dihedralDrawn, drawnAngle, meantAngle, dihedralOf, groupsAround, groupText, isEndOn, newmansOf, otherSide, ownGroup, replaceGroup, setBackAngle, setDihedral } from '../chem/newman.js';
import { bracketAtoms, changeCharge, highlightObjects, keepApart, keepTogether, numberAtoms, paintObjects, setAtomNumber, toggleLonePairs } from '../editor/tools.js';
import { t } from '../i18n/i18n.js';
import { icons } from './icons.jsx';
import { patternOf } from '../model/colour.js';
import { pubchemLink } from './actions.js';
import { allowed } from '../features.js';
import { CycleControls, HIGHLIGHTS, slideDone, slideStep, Swatches } from './Menus.jsx';
import { schemeIds, selectedCycle } from '../arrange/cycle.js';
import { SHADE } from '../render/orbitals.js';
import { MODEL_LOOK, modelCueOn, outOfDate } from '../render/model3d.js';
import { updateModel } from '../editor/models3d.js';
import { multiply, rotationAbout } from '../layout/threeD.js';

import { nextDoubleSide as nextSide } from './keys.js';
import { copyText, nameSelected, noNameText, putUnder } from './naming.js';
import { nameOf } from '../chem/naming.js';
import { liveNameOf } from '../editor/liveNames.js';

// (an option: [key, label, title, icon]; with an icon, the label is its accessible name and the tooltip's start)
const Seg = ({ value, options, onChange, className = '', 'data-testid': testId }) => (
  <span className={`seg ${className}`.trim()} data-testid={testId}>
    {options.map(([key, label, title, icon]) => (
      <button key={String(key)} type="button" title={title ?? label} aria-label={icon ? label : undefined} className={value === key ? 'on' : ''} onClick={() => onChange(key)}>{icon ?? label}</button>
    ))}
  </span>
);

// A one-off action as a tile: its icon over its name, three to a row (.tiles). In a fixed order, those that come and
// go with the selection last: the others never move, so the hand learns where each is
const Tile = ({ icon, label, children, className = 'btn tile', ...props }) => (
  <button type="button" className={className} {...props}>{icon}<span className="label">{label}</span>{children}</button>
);

// An on or off choice as the other rows have theirs: its name on the left, a tick in a box as tall as their choices
// at the end of the row (some of the selection on, some not: –; a click then puts it on for all)
const Tick = ({ name, title, value, onChange, testId }) => (
  <div className="row" title={title}>
    <span className="name wide">{name}</span>
    <span className="seg tickbox">
      <button type="button" role="checkbox" aria-checked={value === undefined ? 'mixed' : value} aria-label={name} data-testid={testId}
        className={value ? 'on' : ''} onClick={() => onChange(!value)}>{value === undefined ? '–' : value ? '✓' : ''}</button>
    </span>
  </div>
);

// Which side of its reaction arrow a text or a molecule (its atoms) is on,
// or free; on an arrow either can have + or − in front (added, taken away),
// the same sign for both (− AlCl₃ written, − HCl drawn).
function ArrowSide({ editor, objects, slotKey, orderKey }) {
  const molecule = slotKey === 'arrowSlot';
  return (
    <>
      <div className="row" title={t('On a reaction arrow: it moves with the arrow. Drag a text or a whole molecule onto an arrow to put it there.')}>
        <span className="name">{t('On arrow')}</span>
        <Seg value={common(objects.map((o) => ({ v: o.arrow == null ? 'free' : o[slotKey] === 'below' ? 'below' : 'above' })), 'v')}
          options={[['above', '↑', t('above')], ['below', '↓', t('below')], ['free', t('free')]]}
          onChange={(slot) => editor.change(() => objects.forEach((o) => {
            // (to the other side: outermost there)
            if (slot !== 'free' && o[slotKey] !== slot) delete o[orderKey];
            if (slot !== 'free') o[slotKey] = slot;
            else for (const key of ['arrow', slotKey, 'arrowSign', orderKey]) delete o[key];
          }))} />
      </div>
      <div className="row" title={molecule ? t('A sign in front of the molecule: + added, − taken away (− CO₂)') : t('A sign in front of the text: + added, − taken away (− AlCl₃), drawn as in front of a molecule')}>
        <span className="name">{t('In front')}</span>
        <Seg value={common(objects.map((o) => ({ v: o.arrowSign ?? '' })), 'v')} options={[['', t('nothing')], ['+', '+', t('added')], ['−', '−', t('taken away')]]}
          onChange={(sign) => editor.change(() => objects.forEach((o) => {
            if (sign) o.arrowSign = sign;
            else delete o.arrowSign;
          }))} />
      </div>
    </>
  );
}

// An atom of the molecule nearest to a text (by the box round each molecule).
function nearestAtom(doc, scene, text) {
  const box = scene.texts.get(text.id)?.box ?? { x1: text.x, y1: text.y, x2: text.x, y2: text.y };
  const [cx, cy] = [(box.x1 + box.x2) / 2, (box.y1 + box.y2) / 2];
  let best = null;
  for (const members of fragments(doc)) {
    const b = moleculeBox(members, scene.atoms);
    const d = Math.hypot(Math.max(0, b.x1 - cx, cx - b.x2), Math.max(0, b.y1 - cy, cy - b.y2));
    if (!best || d < best.d) best = { d, atom: Math.min(...members) };
  }
  return best?.atom;
}

// A charge as written beside the atom: 2+, −, 0; mixed: –.
function chargeText(charge) {
  if (charge === undefined) return '–';
  if (!charge) return '0';
  return `${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '−'}`;
}

// The value all objects share, or undefined if they differ.
const common = (objects, key) => (objects.every((o) => o[key] === objects[0][key]) ? objects[0][key] : undefined);

// The Pattern row's choices: [key, name, tooltip, icon], none first, in colour.js's order
const PATTERN_CHOICES = () => [
  ['', t('no pattern'), t('No pattern: the colour alone'), icons.patternNone],
  ['hatch', t('hatched'), t('Diagonal stripes: told apart without colour, in black and white or by colour-blind readers'), icons.patternHatch],
  ['lines', t('lines'), t('Upright lines: told apart without colour'), icons.patternLines],
  ['dots', t('dots'), t('Dots: told apart without colour'), icons.patternDots],
  ['cross', t('cross-hatched'), t('Cross-hatched: both diagonals, told apart without colour'), icons.patternCross],
  ['rings', t('rings'), t('Rings: open circles, larger than the dots, told apart without colour'), icons.patternRings],
  ['waves', t('waves'), t('Waves: wavy lines across, told apart without colour'), icons.patternWaves],
  ['dashes', t('dashes'), t('Dashes: short and staggered, the lightest, told apart without colour'), icons.patternDashes],
];

// The selected atoms' and bonds' highlight: its colour (a swatch), and its pattern (plain, hatched, upright lines,
// dots), told apart without colour (in black and white, for colour-blind readers); a pattern kept when the colour
// changes, each highlight's own colour kept when the pattern does. The pattern also of the ring fills in the
// selection (`fills`: the fills selected, a click on one, and those whose rings are; a colour only for the ones
// selected, not ones lying under a selected molecule's highlights) and of a selected bond's atoms highlighted with it
// (the highlighter on a bond highlights its atoms too).
function HighlightSection({ editor, objects: given, fills = [] }) {
  const objects = [...given, ...fills.map((fill) => ({ id: fill.id, highlight: fill.color }))];
  const highlights = objects.map((o) => o.highlight ?? null);
  const none = highlights.every((h) => !h);
  const parts = highlights.filter(Boolean).map(patternOf);
  const shared = (k) => (parts.length && parts.every((part) => part[k] === parts[0][k]) ? parts[0][k] : undefined);
  const colour = none ? null : objects.every((o) => o.highlight) ? shared(1) : undefined;
  const pattern = none ? '' : shared(0);
  const ids = objects.map((o) => o.id).filter((id) => !editor.doc.fills.has(id) || editor.selection.has(id));
  const repattern = (kind) => editor.change((doc) => {
    const turned = (value) => (kind ? `${kind}:${patternOf(value)[1]}` : patternOf(value)[1]);
    const things = new Set();
    for (const o of objects) {
      const thing = doc.atoms.get(o.id) ?? doc.bonds.get(o.id) ?? doc.texts.get(o.id);
      if (thing?.highlight) things.add(thing);
      // (a bond's atoms, highlighted in its colour)
      const bond = doc.bonds.get(o.id);
      if (bond?.highlight) {
        for (const end of [doc.atoms.get(bond.a), doc.atoms.get(bond.b)]) if (end?.highlight && patternOf(end.highlight)[1] === patternOf(bond.highlight)[1]) things.add(end);
      }
      const fill = doc.fills.get(o.id);
      if (fill?.color) fill.color = turned(fill.color);
    }
    for (const thing of things) thing.highlight = turned(thing.highlight);
  });
  return (
    <div className="highlight" data-testid="highlight-section">
      <h4>{t('Highlight')}</h4>
      <Swatches value={colour} palette={HIGHLIGHTS} list="highlight" noneTitle={t('No highlight')}
        onPick={(h, step) => highlightObjects(editor, ids, h && pattern ? `${pattern}:${h}` : h, step)} />
      {!none && (
        <div className="row">
          <span className="name">{t('Pattern')}</span>
          <Seg className="patterns" value={pattern} onChange={repattern} options={PATTERN_CHOICES()} />
        </div>
      )}
    </div>
  );
}

const SUPERSCRIPT = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '−': '⁻' };
// [M+H]+ as written: [M+H]⁺, [M]2− as [M]²⁻.
const ionName = (ion) => ion.replace(/\]([\d+−]+)$/, (_, charge) => `]${[...charge].map((c) => SUPERSCRIPT[c]).join('')}`);

// whose info list is open (the key of those molecules): it stays open
// through a drag, while the panel is away, but not for other molecules or
// once nothing is selected
let infoOf = null;

const GROUP_NAMES = {
  acid: t('carboxylic acid'), ester: t('ester'), acidHalide: t('acid halide'), amide: t('amide'), nitrile: t('nitrile'), aldehyde: t('aldehyde'),
  ketone: t('ketone'), alcohol: t('alcohol (OH)'), thiol: t('thiol (SH)'), amine: t('amine'), imine: t('imine'),
};

// Why a molecule is numbered as it is (an IUPAC numbering from the scene):
// which parent, and which rule chose the way round. For the panel.
function numberingReasons({ parent, why }) {
  if (why.parent === 'none') return [t('Nothing to number: no carbon chain or ring.')];
  if (why.parent === 'system') return [t("Fused, bridged and spiro rings have a numbering of their own: shown once the molecule's IUPAC name is worked out (Octet Draw's namer, checked by OPSIN). Without a name, the atom number tool numbers them by hand.")];
  const sides = why.substituents ? [t('Side chains and rings: numbered from where each joins, with primes in the order the name cites them (1′, 1″, …), as its IUPAC name numbers them.')] : [];
  if (why.parent === 'name') return [t("Numbered as its IUPAC name numbers it (Octet Draw's namer, checked by OPSIN): fused, bridged and spiro rings have a numbering of their own."), ...sides];
  const group = parent.group && GROUP_NAMES[parent.group];
  const ring = parent.kind === 'ring';
  const n = parent.length;
  const first = {
    only: ring ? t('Parent: the ring.') : t('Main chain: {n} carbons.', { n }),
    principal: ring ? t('Parent: the ring with the {group} group.', { group }) : t('Main chain: the one with the {group} group.', { group }),
    ring: t('Parent: the ring (a ring comes before a chain).'),
    nitrogen: t('Parent: the ring with the heteroatom.'),
    hetero: t('Parent: the ring with the heteroatom.'),
    rings: t('Parent: the larger ring.'),
    length: ring ? t('Parent: the larger ring.') : t('Main chain: the longest, {n} carbons.', { n }),
    multiple: t('Main chain: of the longest, the one with the most multiple bonds.'),
    double: t('Main chain: of the longest, the one with the most multiple bonds.'),
    substituentCount: t('Main chain: of the longest, the one with the most substituents.'),
  }[why.parent] ?? (ring ? t('Parent: the ring.') : t('Main chain: of the longest, the one that gets the lowest numbers.'));
  const w = why.numbers;
  const second = !w ? t('Numbering from either end gives the same locants.') : {
    hetero: t('Numbered from the ring heteroatom: {chosen}, not {other}.', w),
    heteroOrder: t('Numbered from the ring heteroatom that comes first (O, S, N): {chosen}, not {other}.', w),
    principal: t('Numbered so that the {group} group gets the lowest number: {chosen}, not {other}.', { ...w, group }),
    multiple: t('Numbered so that the multiple bonds get the lowest numbers: {chosen}, not {other}.', w),
    double: t('Numbered so that the double bond gets a lower number than the triple bond: {chosen}, not {other}.', w),
    substituents: t('Numbered so that the substituents get the lowest numbers: {chosen}, not {other}.', w),
    alphabet: t('Numbered so that {name}, first in the alphabet, gets the lower number: {chosen}, not {other}.', w),
  }[w.rule];
  return [first, second, ...sides];
}

// The formula of the selected molecules; a click on it opens the info list
// in a card beside the panel (until another molecule or nothing is selected):
// masses, HRMS ions, elemental analysis, SMILES, InChI and InChIKey, all
// worked out here (nothing is sent anywhere unless its PubChem page is
// asked for: then the InChIKey goes to PubChem). A click on a row copies it
// as a lab report writes it.
function MoleculeInfo({ editor, doc, atomIds, which, single }) {
  const [, redraw] = useState(0);
  const open = infoOf === which;
  const setOpen = (value) => {
    infoOf = value ? which : null;
    redraw((n) => n + 1);
  };
  const [found, setFound] = useState(null);
  const numbers = formulaOf(doc, atomIds);
  const { formula, charge, mass, exact } = numbers;
  const sign = charge ? `${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '−'}` : '';
  let molfile = null;
  try {
    // (one molecule: its name and SMILES shown in the panel; several: only in the card, once opened)
    molfile = open || single ? writeMolfile(doc, atomIds).molfile : null;
  } catch {
    // too large for a molfile
  }
  useEffect(() => {
    if (!molfile) return undefined;
    let current = true;
    // with abbreviations drawn out: Ph as a phenyl
    chemistryMolfile(doc, atomIds).then(identifiers).then((result) => current && setFound(result), (error) => current && setFound({ error: error.message }));
    return () => {
      current = false;
    };
  }, [molfile]);
  // its IUPAC name, once asked for (Name: chem/naming.js, the namer and OPSIN download the first time), then again a
  // little after each change of the molecule while it stays selected
  const [named, setNamed] = useState(null);
  const [asked, setAsked] = useState(null); // (the molecule it was asked for: `which`)
  const naming = asked === which;
  useEffect(() => {
    if (!single || !molfile || !naming) return undefined;
    let current = true;
    setNamed(null);
    const timer = setTimeout(() => nameOf(doc, atomIds).then((result) => current && setNamed(result)), 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [molfile, single, naming]);
  const copy = async (name, text) => {
    try {
      await navigator.clipboard.writeText(text);
      editor.say(t('{name} copied: {text}', { name, text: text.length > 60 ? `${text.slice(0, 60)}…` : text }));
    } catch {
      editor.say(t('Could not copy the {name}.', { name }), 'error');
    }
  };
  const { ions, analysis } = labNumbers(numbers);
  const rows = [
    ...(mass !== null ? [[t('Molar mass'), `${mass.toFixed(2)} g/mol`, `${mass.toFixed(2)} g/mol`]] : []),
    ...(exact !== null ? [[t('Exact mass'), exact.toFixed(4), exact.toFixed(4)]] : []),
    ...ions.map((ion) => [ionName(ion.ion), ion.mz.toFixed(4), ion.text]),
    ...(analysis ? [[t('Anal. calcd'), analysis.parts.map(([el, p]) => `${el} ${p.toFixed(2)}`).join(', '), analysis.text]] : []),
    ...(found && !found.error ? [...(single ? [] : [['SMILES', found.smiles]]), ['InChI', found.inchi], ['InChIKey', found.inchikey]].filter(([, text]) => text).map(([name, text]) => [name, text, text]) : []),
  ];
  const shownFormula = (
    <span className="formula">
      {formula.map(([el, n]) => <span key={el}>{el}{n > 1 && <sub>{n}</sub>}</span>)}
      {sign && <sup>{sign}</sup>}
    </span>
  );
  return (
    <>
      <button type="button" className={`formula-row${open ? ' open' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}
        title={open ? t('Hide the masses and identifiers') : t('Masses, HRMS, elemental analysis, SMILES, InChI')} data-testid="formula">
        {shownFormula}
        <span className="more">{t('Info')}{icons.chevron}</span>
      </button>
      {single && (
        <div className="names" data-testid="molecule-names">
          {/* the name: a click copies it; beside it, put under the molecule (where it stays up to date) */}
          {!naming && allowed('names') && (
            <button type="button" className="btn" onClick={() => setAsked(which)} data-testid="name-molecule"
              title={t('Its IUPAC name, checked by reading it back (Octet Draw\'s namer, OPSIN): to copy, or to put under the molecule, where it stays up to date')}>
              {icons.name}<span className="label">{t('Name')}</span>
            </button>
          )}
          {naming && <div className="name-line">
            <button type="button" className="ident iupac" data-testid="molecule-name" disabled={!named?.name}
              title={named?.name ? t('Copy: {text}', { text: named.name }) : named ? noNameText(named) : t('Naming…')}
              onClick={() => named?.name && copyText(editor, named.name)}>
              {named?.name ?? <span className="small">{named ? t('No name') : t('Naming…')}</span>}
            </button>
          </div>}
          {naming && named?.name && !liveNameOf(doc, atomIds) && (
            <button type="button" className="btn" onClick={() => putUnder(editor, [{ members: atomIds, name: named.name }])}
              title={t('Its name under it, kept up to date as the molecule changes')} data-testid="put-name-under">
              {icons.putBelow}<span className="label">{t('Put under the molecule')}</span>
            </button>
          )}
          {found?.smiles && (
            <button type="button" className="ident smiles" title={t('Copy: {text}', { text: found.smiles })} onClick={() => copy('SMILES', found.smiles)}>
              <span className="name">SMILES</span><code>{found.smiles}</code>
            </button>
          )}
        </div>
      )}
      {/* in the page itself: inside the panel, position: fixed would be relative to it */}
      {open && createPortal(
        <div className="glass info-card" aria-label={t('Info')}>
          <header>
            {shownFormula}
            <button type="button" className="btn" onClick={() => setOpen(false)} aria-label={t('Close')}>{icons.close}</button>
          </header>
          <div className="info">
            {rows.map(([name, shown, text]) => (
              <button key={name} type="button" className="ident" title={t('Copy: {text}', { text })} onClick={() => copy(name, text)}>
                <span className="name">{name}</span><code>{shown}</code>
              </button>
            ))}
            {!found && <p className="small">SMILES, InChI…</p>}
          </div>
          {found?.inchikey && allowed('structures-from-names') && (
            <a className="btn" href={pubchemLink({ inchikey: found.inchikey, ...(found.smiles && { smiles: found.smiles }) })} target="_blank" rel="noopener" data-testid="pubchem-page"
              title={t('Open its page on PubChem (this sends its InChIKey there; if PubChem has no exact match, its SMILES too)')}>
              {icons.external}<span className="label">{t('PubChem page')}</span>
            </a>
          )}
          {found?.error && (
            <p className="small">
              {found.error}{' '}
              {/* our rules may allow what RDKit's don't: a halogen with more than one bond (H–Cl=O, ClO4⁻ with Cl=O) */}
              {atomIds.some((id) => editor.scene.atoms.get(id)?.chem.error) ? t('Atoms in a red ring need fixing first.')
                : t("The drawing is fine by this app's rules, but RDKit allows fewer bonds here (a halogen with more than one, as in H–Cl=O), so it gives no SMILES, InChI or R/S for it.")}
            </p>
          )}
          {mass === null && <p className="small">{t('Generic labels (R, X…) have no mass.')}</p>}
          <p className="small">{t('Click a line to copy it in lab-report format.')}</p>
        </div>,
        document.body,
      )}
    </>
  );
}

// The length of the selected reaction arrows (empty if they differ): typing
// changes it (the tail stays); dragging an arrow's end updates the field.
function LengthField({ editor, arrows }) {
  const lengths = arrows.map((a) => Math.hypot(a.x2 - a.x1, a.y2 - a.y1).toFixed(1));
  const shown = lengths.every((l) => l === lengths[0]) ? lengths[0] : '';
  const [value, setValue] = useState(shown);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setValue(shown);
  }, [shown, editing]);
  return (
    <input className="field" type="number" min="0.6" step="0.5" value={value}
      onFocus={() => setEditing(true)} onBlur={() => setEditing(false)} onKeyDown={(e) => e.stopPropagation()}
      onChange={(e) => {
        setValue(e.target.value);
        const length = Number(e.target.value);
        if (!(length >= 0.6)) return;
        editor.change(() => arrows.forEach((a) => {
          const now = Math.hypot(a.x2 - a.x1, a.y2 - a.y1) || 1;
          [a.x2, a.y2] = [a.x1 + ((a.x2 - a.x1) * length) / now, a.y1 + ((a.y2 - a.y1) * length) / now];
          // (made this long by hand, as dragging its end makes it: its side arcs don't make it as long as they need again)
          delete a.ownLength;
          a.lengthByHand = true;
        }));
      }} />
  );
}

// A short text typed for the selected objects (a bracket's ‡ or n), set
// when Enter is pressed or the field is left: one undo step, not one per letter.
function TextField({ value, onCommit, title, placeholder, width = 48 }) {
  const [text, setText] = useState(value ?? '');
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(value ?? '');
  }, [value, editing]);
  const commit = () => {
    setEditing(false);
    if (text !== (value ?? '')) onCommit(text);
  };
  return (
    <input className="field" value={text} title={title} placeholder={placeholder} style={{ width }}
      onFocus={() => setEditing(true)} onBlur={commit} onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.currentTarget.blur();
      }} />
  );
}

// A whole molecule selected: its label (PPh3), worked out in the background, for the Abbreviate button
function useMoleculeLabel(editor) {
  const ids = editor.gesture ? [] : editor.selectedAtoms();
  const members = ids.length >= 2 ? wholeMolecule(editor.doc, ids) : null;
  const key = members ? `${editor.docVersion}:${members.join(',')}` : '';
  const [found, setFound] = useState({ key: '', name: null });
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    moleculeLabel(editor.doc, members).then((label) => live && setFound({ key, name: label?.name ?? null }), () => {});
    return () => {
      live = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return found.key === key ? found.name : null;
}

// The selection's colour. With orbitals among it, a toggle above the palette: the shaded lobe (the colour of
// everything selected, as without orbitals) or the other phase's lobe (white unless painted), each button
// showing that lobe's colour. The choice is kept while the page is open.
let lobeChosen = 'shaded';
function ColourSection({ editor, ids, color, orbitals, children = null }) {
  const [lobe, setLobe] = useState(lobeChosen);
  const choose = (which) => {
    lobeChosen = which;
    setLobe(which);
  };
  const other = orbitals.length > 0 && lobe === 'other';
  const otherColour = orbitals.length ? common(orbitals, 'colorOther') ?? (orbitals.every((o) => !o.colorOther) ? null : undefined) : null;
  const dot = (fill) => <span className="lobe-dot" style={{ background: fill ?? 'transparent' }} />;
  return (
    <section>
      <h3>{t('Colour')}</h3>
      {orbitals.length > 0 && (
        <div className="row" data-testid="lobe-toggle">
          <Seg value={lobe} onChange={choose} options={[
            ['shaded', <>{dot(common(orbitals, 'color') ?? (orbitals.every((o) => !o.color) ? SHADE : null))}{t('shaded')}</>, t('The shaded lobe (and everything else selected)')],
            ['other', <>{dot(otherColour === null ? '#ffffff' : otherColour)}{t('other phase')}</>, t('The lobe of the other phase (white unless painted)')],
          ]} />
        </div>
      )}
      {other
        ? <Swatches value={otherColour} noneTitle={t('White')} onPick={(colorOther, step) => editor.change(() => orbitals.forEach((o) => { o.colorOther = colorOther; }), { step })} />
        : <Swatches value={color} onPick={(c, step) => paintObjects(editor, ids, c, step)} />}
      {children}
    </section>
  );
}

// A 3D model's look as the panel shows it: its own where set, else the default
const lookOf = (item, key) => item.look?.[key] ?? MODEL_LOOK[key];
const commonLook = (items, key) => (items.every((item) => lookOf(item, key) === lookOf(items[0], key)) ? lookOf(items[0], key) : undefined);
// The panel's turns of 3D models, by sliders: about the page's vertical axis, its horizontal axis, and in its plane,
// each in degrees from how the models were turned when they were selected (`base`), so that the three stay
// independent; a slide one undo step (a checkpoint as it starts, as a drag). Turned another way meanwhile (Turn in
// 3D, undo): the sliders start again from there.
const TURNS = [['y', () => t('Left–right')], ['x', () => t('Tilt')], ['z', () => t('In the page')]];
const DEG = Math.PI / 180;
// (left–right first, then back–forward, then in the page: each about the page's own axis)
const turnedBy = (angles, base) => multiply(rotationAbout([0, 0, 1], angles.z * DEG), multiply(rotationAbout([1, 0, 0], -angles.x * DEG), multiply(rotationAbout([0, 1, 0], angles.y * DEG), base)));
const sameTurn = (a, b) => a.every((row, i) => row.every((v, j) => Math.abs(v - b[i][j]) < 1e-9));
function useTurns(editor, models) {
  const key = models.map((item) => item.id).join();
  const [turns, setTurns] = useState({ key, angles: { x: 0, y: 0, z: 0 }, base: new Map(models.map((item) => [item.id, item.rotation])) });
  const fresh = { key, angles: { x: 0, y: 0, z: 0 }, base: new Map(models.map((item) => [item.id, item.rotation])) };
  // (other models selected, or turned otherwise since: from where they are now)
  const current = turns.key === key && models.every((item) => turns.base.has(item.id) && sameTurn(item.rotation, turnedBy(turns.angles, turns.base.get(item.id)))) ? turns : fresh;
  useEffect(() => {
    if (current !== turns) setTurns(current);
  });
  const slide = (axis, value) => {
    const angles = { ...current.angles, [axis]: value };
    for (const item of models) item.rotation = turnedBy(angles, current.base.get(item.id));
    setTurns({ ...current, angles });
    editor.touched();
  };
  // (let go: the slider back to 0, the model staying as turned, so that the next one turns it about the page's own
  // axis, not one turned with it by the sliders before)
  const end = () => setTurns({ key, angles: { x: 0, y: 0, z: 0 }, base: new Map(models.map((item) => [item.id, item.rotation])) });
  return { angles: current.angles, slide, end };
}

// 3D models selected: how they are shown (style, hydrogens, labels' groups, depth), their size, turned by steps or in
// Turn in 3D, and built again when their molecule has changed (Update). Each change one undo step.
function ModelSection({ editor, models, onTurn3D }) {
  const [busy, setBusy] = useState(false);
  // (each stays where it is, round its middle: it doesn't move as it is shown another way)
  const look = (changes) => editor.change(() => models.forEach((item) => { item.look = { ...item.look, ...changes }; }));
  const stale = models.filter((item) => outOfDate(editor.doc, item));
  const hasGroups = models.some((item) => item.model.groups?.length);
  const turns = useTurns(editor, models);
  const update = async () => {
    setBusy(true);
    for (const item of stale) await updateModel(editor, item.id); // eslint-disable-line no-await-in-loop
    setBusy(false);
  };
  const size = models.every((item) => (item.size ?? 1) === (models[0].size ?? 1)) ? models[0].size ?? 1 : undefined;
  return (
    <section data-testid="model-section">
      <h3>{models.length === 1 ? t('3D model') : t('{n} 3D models', { n: models.length })}</h3>
      {stale.length > 0 && (
        <div className="row" data-testid="model-stale">
          <span className="small warn">{t('Its molecule has changed since: the model is as it was.')}</span>
          <button type="button" className="btn primary" disabled={busy} onClick={update} data-testid="model-update">{busy ? t('Building…') : t('Update')}</button>
        </div>
      )}
      <div className="row">
        <span className="name">{t('Style')}</span>
        <Seg className="stack" value={commonLook(models, 'style')} onChange={(style) => look({ style })}
          options={[['balls', t('Ball and stick')], ['sticks', t('Sticks')], ['spacefill', t('Space-filling'), t('Each atom as large as the atom itself (its van der Waals radius)')]]} />
      </div>
      <div className="row">
        <span className="name">{t('Hydrogens')}</span>
        <Seg value={commonLook(models, 'hydrogens')} onChange={(hydrogens) => look({ hydrogens })}
          options={[['all', t('all')], ['small', t('small'), t('Small hydrogens: those the model adds small and near their atoms; those you drew stay as they are')], ['none', t('none'), t('Only the hydrogens you drew')]]} />
      </div>
      {hasGroups && (
        <div className="row">
          <span className="name">{t('Labels')}</span>
          <Seg value={commonLook(models, 'groups')} onChange={(groups) => look({ groups })}
            options={[['out', t('drawn out'), t('Draw out groups')], ['balls', t('as balls'), t('Each label one ball with its name')]]} />
        </div>
      )}
      <div className="row" title={t('Its back paler than its front: how much, Settings → Depth cue')}>
        <span className="name">{t('Depth cue')}</span>
        <Seg value={models.every((item) => modelCueOn(item)) ? true : models.some((item) => modelCueOn(item)) ? undefined : false}
          onChange={(fade) => look({ fade })} data-testid="model-depth-cue"
          options={[[true, t('on')], [false, t('off'), t('Every atom in its full colour')]]} />
      </div>
      <div className="row">
        <span className="name">{t('Size')}</span>
        <Seg className="tight" value={size} onChange={(value) => editor.change(() => models.forEach((item) => { item.size = value; }))}
          options={[[0.5, '½'], [0.75, '¾'], [1, '1', t('A bond as long as in the drawing')], [1.5, '1½'], [2, '2']]} />
      </div>
      <div className="turns" data-testid="model-turn">
        {TURNS.map(([axis, label]) => (
          <label key={axis} className="row slider">
            <span className="name">{label()}</span>
            <input type="range" min={-180} max={180} step={1} value={turns.angles[axis]} data-testid={`model-turn-${axis}`}
              onChange={(e) => { slideStep(editor, e.currentTarget); turns.slide(axis, Number(e.target.value)); }}
              onKeyUp={(e) => { slideDone(e.currentTarget); turns.end(); }} onPointerCancel={(e) => { slideDone(e.currentTarget); turns.end(); }}
              onBlur={(e) => { if (e.currentTarget.dataset.sliding) turns.end(); slideDone(e.currentTarget); }}
              onPointerUp={(e) => { slideDone(e.currentTarget); turns.end(); e.currentTarget.blur(); }} /* (let go: back to 0; Ctrl+Z and the keys back with the drawing) */ />
            <span className="small value">{turns.angles[axis]}°</span>
          </label>
        ))}
      </div>
      {/* (its drawing hidden or shown, Turn in 3D: tiles, as the other sections' actions) */}
      <div className="tiles">
        {models.some((item) => item.atoms?.some((id) => editor.doc.atoms.has(id))) && (() => {
          // (hidden in all of them: Show; else Hide, for all)
          const hidden = models.every((item) => item.hideDrawing);
          return (
            <Tile icon={hidden ? icons.eye : icons.eyeOff} label={hidden ? t('Show the drawing') : t('Hide the drawing')} className={`btn tile${hidden ? ' on' : ''}`}
              aria-pressed={hidden} data-testid="model-hide-drawing"
              title={t('Only the 3D model shown: the drawing stays in the file, hidden (show it again to change its colours or highlights, which the model takes)')}
              onClick={() => {
                editor.change(() => models.forEach((item) => { if (hidden) delete item.hideDrawing; else item.hideDrawing = true; }));
                // (only the models stay selected: nothing hidden to move or delete by mistake)
                editor.select(models.map((item) => item.id));
              }} />
          );
        })()}
        {models.length === 1 && onTurn3D && <Tile icon={icons.turn3d} label={t('Turn in 3D…')} onClick={onTurn3D} data-testid="model-turn3d" />}
      </div>
    </section>
  );
}

// One shape for every projection's panel section (chair, Haworth, Newman, sawhorse), its rows always in this order:
// its own turns · turned over · flat with wedges again · the related projection (Newman ⇄ sawhorse, chair ⇄ Haworth).
// Each row: buttons [{ icon, label (shown, or only the title: an icon alone), title, testId, onClick, mirror }].
function ProjectionSection({ testId, title, turns = null, over = [], flat = [], related = [] }) {
  const button = ({ icon, label = null, title: tip, testId: id, onClick, mirror = false }) => (
    <button key={id} type="button" className="btn" data-testid={id} title={tip} onClick={onClick}>
      {mirror ? <span style={{ display: 'inline-flex', transform: 'scaleX(-1)' }}>{icon}</span> : icon}
      {label && <span className="label">{label}</span>}
    </button>
  );
  const row = (buttons, key) => (buttons.length ? <div className="row" key={key}>{buttons.map(button)}</div> : null);
  return (
    <section data-testid={testId}>
      <h3>{title}</h3>
      {Array.isArray(turns) ? row(turns, 'turns') : turns}
      {row(over, 'over')}
      {row(flat, 'flat')}
      {row(related, 'related')}
    </section>
  );
}

// A projection drawn anew from the panel (`convert(RDKit)`: chem/to*.js's result), one undo step; why not, if not
async function redrawAs(editor, convert) {
  const made = await convert(await getRDKit());
  if (made.error) {
    editor.say(t('It could not be drawn so ({reason}).', { reason: made.error }));
    return;
  }
  // (a chair from a flat ring or a Haworth projection, toChair.js: its atoms' places and its bonds' wedges, as the
  // ring flip tool puts them; the rest: the molecule written anew)
  if (!made.removed) {
    editor.change((doc) => {
      for (const id of made.atoms) Object.assign(doc.atoms.get(id), { x: made.doc.atoms.get(id).x, y: made.doc.atoms.get(id).y });
      const moved = new Set(made.atoms);
      for (const bond of doc.bonds.values()) {
        if (!moved.has(bond.a) && !moved.has(bond.b)) continue;
        const now = made.doc.bonds.get(bond.id);
        if (now) Object.assign(bond, { a: now.a, b: now.b, stereo: now.stereo });
      }
    });
    return;
  }
  drawAnew(editor, made);
}

// While an animation runs (a Newman projection seen from the other side, a Haworth ring turning), the panel as it
// was when it began: midway the drawing is no projection (its two carbons parted), and the panel, its section gone
// and back, would jump in its card, scrolled. It follows the drawing again as the animation ends.
// The Element field: applied on Enter, or on leaving it (a phone's keyboard has its own Done, and a tap elsewhere is
// as good), to the atoms it showed. Also when it goes before it is left, which a tap on another atom does (the panel
// shows those at once, and Safari and Firefox send no blur for a field taken away): what was typed not lost.
function ElementField({ editor, ids, initial, apply }) {
  const ref = useRef(null);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  // (typed into and not applied: not only a value other than the atoms' now, which a change from elsewhere, the bottom
  // bar's O, also makes, the field keeping what it showed)
  const pending = (input) => input.dataset.typed === '1' && input.value.trim() && input.value !== input.dataset.applied;
  useEffect(() => {
    const input = ref.current;
    const drawing = editor.drawingId;
    return () => {
      if (input && pending(input) && editor.drawingId === drawing) applyRef.current(input, ids);
    };
  }, []);
  return (
    <input ref={ref} className="field" placeholder={t('mixed')} defaultValue={initial}
      onInput={(e) => { e.currentTarget.dataset.typed = '1'; }}
      autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="done"
      onBlur={(e) => {
        if (pending(e.currentTarget)) apply(e.currentTarget, ids);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key !== 'Enter') return;
        apply(e.currentTarget, ids);
      }} />
  );
}

export default function Inspector(props) {
  const shown = useRef(null);
  if (props.editor.animation && shown.current) return shown.current;
  shown.current = <InspectorPanel {...props} />;
  return shown.current;
}

function InspectorPanel({ editor, short, onTurn3D = null }) {
  const moleculeName = useMoleculeLabel(editor);
  const { doc } = editor;
  if (!editor.selection.size) infoOf = null;
  if (!editor.selection.size || editor.gesture) return null;
  const atoms = editor.selected('atoms').map((id) => doc.atoms.get(id));
  const bonds = editor.selected('bonds').map((id) => doc.bonds.get(id));
  const curves = editor.selected('curves').map((id) => doc.curves.get(id));
  const orbitals = editor.selected('orbitals').map((id) => doc.orbitals.get(id));
  const arrows = editor.selected('arrows').map((id) => doc.arrows.get(id));
  const brackets = editor.selected('brackets').map((id) => doc.brackets.get(id));
  const texts = editor.selected('texts').map((id) => doc.texts.get(id));
  // ring fills: those selected (a click on one), and those whose rings are (a molecule selected); and what takes a colour
  const fills = editor.selected('fills').map((id) => doc.fills.get(id));
  const allFills = [...doc.fills.values()].filter((fill) => editor.selection.has(fill.id) || fill.atoms.every((id) => editor.selection.has(id)));
  const painted = [...editor.selection].filter((id) => !doc.models?.has(id) && !doc.fills.has(id));
  const models = editor.selected('models').map((id) => doc.models.get(id)).filter((item) => item?.model);
  const newmans = newmansOf(doc, editor.selectedAtoms());
  const set = (objects, changes) => editor.change(() => objects.forEach((o) => Object.assign(o, changes)));
  // The Element field's text taken (an element, an isotope, an abbreviation or a label), the atoms it showed given it
  // (`ids`: those, not the selection now: leaving the field by a tap on the drawing may have selected others)
  const applyElement = (input, ids) => {
    input.dataset.applied = input.value;
    const atoms = ids.map((id) => editor.doc.atoms.get(id)).filter(Boolean);
    if (!atoms.length) return;
    const el = input.value.trim();
    const symbol = el.charAt(0).toUpperCase() + el.slice(1).toLowerCase();
    // a symbol as written, or all in small letters (cl, na); a second letter in capitals is two
    // atoms (CO, NI), not cobalt or nickel
    const element = isElement(el) || (el === el.toLowerCase() && isElement(symbol)) ? symbol : null;
    // abbreviations first: Ac is acetyl, Ts tosyl (the periodic table has the elements); then isotopes: 13C, D, T
    const isotope = readIsotope(el);
    if (ABBREVIATIONS[el]) set(atoms, { el: '*', alias: el, hCount: null, isotope: null });
    else if (isotope) set(atoms, { ...isotope, alias: null, hCount: null });
    else if (element) set(atoms, { el: element, alias: null, hCount: null, isotope: null });
    else if (/^[A-Z][A-Z]$/.test(el) && isElement(symbol)) editor.say(t('"{el}" is no element symbol: the second letter of one is small ({symbol}). Two atoms are drawn as two.', { el, symbol }));
    // anything else short is a group label: R, R', Nu, LG, Ph
    else if (/^[A-Za-z][A-Za-z0-9'′]{0,5}$/.test(el)) set(atoms, { el: '*', alias: el, hCount: null, isotope: null });
    else editor.say(t('"{el}" is neither an element nor a short label (like R, Nu, Ph).', { el }));
  };
  const ids = [...editor.selection];
  const scene = editor.scene;
  const moving = new Set(editor.selectedAtoms());
  const molecules = fragments(doc).filter((members) => members.some((id) => moving.has(id)));
  // whole molecules selected: what applies to molecules, not each atom's
  // charge or each bond's order (those for one atom or bond, or part of a molecule)
  const whole = molecules.length > 0 && molecules.every((members) => members.every((id) => editor.selection.has(id)));
  // the molecules by their first atom, which edits keep
  const which = molecules.map((members) => Math.min(...members)).join();
  if (infoOf !== which) infoOf = null;
  const atomDetails = atoms.length === 1 || !whole;
  // molecules kept together by links (K⁺, K⁺, SiF6²⁻)
  const inMolecules = new Set(molecules.flat());
  const linked = [...doc.bonds.values()].some((b) => b.kind === 'link' && inMolecules.has(b.a));
  // carbons: written CH3 at chain ends or left line ends, or all written (CH2, CH)
  const carbons = atoms.filter((a) => a.el === 'C' && !a.alias && scene.atoms.get(a.id)?.degree > 0);
  const ends = carbons.filter((a) => scene.atoms.get(a.id).degree === 1);
  const inner = carbons.filter((a) => scene.atoms.get(a.id).degree > 1);
  // (a Newman projection's bond seen end on: no Order, Kind or Stereo, as the keys and the bond tool keep it single)
  const bondDetails = (bonds.length === 1 || !whole) && !bonds.some((b) => isEndOn(doc, b));
  const colors = [...ids].map((id) => doc.atoms.get(id) ?? doc.bonds.get(id) ?? doc.curves.get(id) ?? doc.arrows.get(id) ?? doc.texts.get(id) ?? doc.pluses.get(id) ?? doc.brackets.get(id) ?? doc.orbitals.get(id) ?? doc.overlaps.get(id) ?? doc.models?.get(id) ?? doc.fills.get(id)).filter(Boolean);
  // only side arcs of reaction arrows: no settings of their own, they can be deleted (what is at their end stays)
  if (!colors.length) {
    return (
      <div className="glass inspector" aria-label={t('Selection')}>
        <section>
          <h3>{t('Side arc')}</h3>
        </section>
        <section className="row">
          <button type="button" className="btn" onClick={() => editor.deleteSelection()} title={t('Delete (Del)')}>{icons.trash}<span className="label">{t('Delete')}</span></button>
        </section>
      </div>
    );
  }
  const color = common(colors, 'color');
  // (a reaction scheme selected with a cycle in it laid out round: turned, stepped round, made larger here)
  const schemeOf = arrows.length >= 2 && allowed('reaction-arrows') ? schemeIds(editor) : null;
  const cycle = schemeOf ? selectedCycle(editor, schemeOf) : null;
  return (
    <div className="glass inspector" aria-label={t('Selection')} style={short ? { maxHeight: 'calc(100vh - 470px)' } : undefined}>
      {cycle && <CycleControls editor={editor} found={cycle} ids={schemeOf} />}
      {molecules.length > 0 && (
        <section>
          <h3>{molecules.length === 1 ? t('Molecule') : t('{n} molecules', { n: molecules.length })}</h3>
          {allowed('molecule-info') && <MoleculeInfo editor={editor} doc={doc} atomIds={molecules.flat()} which={which} single={molecules.length === 1} />}
          {/* (several molecules: Names where one molecule's Name is, under the formula) */}
          {allowed('names') && molecules.length > 1 && (
            <div className="row">
              <button type="button" className="btn" onClick={() => nameSelected(editor)} data-testid="name-molecule"
                title={t('Their IUPAC names, each checked by reading it back (Octet Draw\'s namer, OPSIN): to copy, or to put under the molecules, where they stay up to date')}>
                {icons.name}<span className="label">{t('Names')}</span>
              </button>
            </div>
          )}
          {carbons.length > 0 && (() => {
            // the carbons selected (a whole molecule: all of them): CH3 at the chain ends, plain line ends, or every carbon
            // written. A charged carbon is written (C+) unless set to line: then only its charge, at the corner
            const all = editor.scene.settings.allCarbons; // (the drawing's look: its style, else the settings)
            // (13C, or hydrogens set by hand: written whatever is chosen here, so counted as written)
            const shown = (a) => Boolean(a.isotope) || a.hCount != null || (a.carbonLabel ?? (all || Boolean(a.charge)));
            const written = carbons.every(shown);
            const endsWritten = ends.length ? common(ends.map((a) => ({ v: a.carbonLabel ?? (a.charge ? true : a.endLabel ?? editor.scene.settings.terminalCarbons) })), 'v') : false;
            // (a C+ inside the chain written while the rest is line: neither)
            const value = written && (inner.length || all) ? 'all' : inner.some(shown) ? undefined : endsWritten;
            const choose = (v) => editor.change(() => {
              if (v === 'all') carbons.forEach((a) => { a.carbonLabel = true; });
              else {
                // (with All C set for all drawings, line ends are this molecule's own choice: not written; a charged
                // carbon as line is only its charge)
                ends.forEach((a) => Object.assign(a, { endLabel: v, carbonLabel: (all || a.charge) && !v ? false : undefined }));
                inner.forEach((a) => { a.carbonLabel = all || a.charge ? false : undefined; });
              }
            });
            return (
              <div className="row" title={t('How the selected carbons are written: CH₃ at chain ends, plain line ends, or every carbon (CH₂, CH); a charged carbon as line is only its charge at the corner (Settings has the default for new ones)')}>
                <span className="name">{t('Carbons')}</span>
                <Seg value={value} options={[...(ends.length ? [[true, 'CH₃']] : []), [false, t('line')], ['all', t('All C')]]} onChange={choose} />
              </div>
            );
          })()}
          {allowed('structure') && (() => {
            // its rings (and charged groups such as COO⁻) drawn with single and double bonds, or aromatic: one choice,
            // the way they are drawn lit (aromatic: any bond of the selection delocalized). A click on aromatic does it
            // again for what is still Kekulé; on Kekulé when nothing is aromatic it says so
            const inside = new Set(molecules.flat());
            const aromatic = [...doc.bonds.values()].some((b) => b.delocalized && inside.has(b.a) && inside.has(b.b));
            return (
              <div className="row" data-testid="rings">
                <span className="name">{t('Rings')}</span>
                <Seg value={aromatic ? 'aromatic' : 'kekule'} onChange={(v) => (v === 'aromatic' ? aromatize(editor) : kekulize(editor))}
                  options={[['kekule', 'Kekulé', t('Single and double bonds again (Kekulé structure)')],
                    ['aromatic', t('aromatic'), t('Draw aromatic rings with a circle (or dashed lines, see Settings) and charged groups such as COO⁻ and NO₂ delocalized, with δ charges. Files keep single and double bonds.')]]} />
              </div>
            );
          })()}
          {(() => {
            // a molecule drawn from a 3D view (Turn in 3D: its bonds' depth): its depth cue on (its back paler, as much
            // as Settings → Depth cue says) or off (every atom in its full colour); a flat one has none (its 3D model:
            // its own, in the 3D model section)
            const members = new Set(molecules.flat());
            const deep = [...doc.bonds.values()].filter((b) => typeof b.z === 'number' && members.has(b.a) && members.has(b.b));
            if (deep.length < 2) return null;
            const atoms = [...members].map((id) => doc.atoms.get(id));
            const value = atoms.every((a) => a.mist === false) ? false : atoms.some((a) => a.mist === false) ? undefined : true;
            return (
              <div className="row" title={t('Its back paler than its front, in the drawing from a 3D view: how much, Settings → Depth cue')}>
                <span className="name">{t('Depth cue')}</span>
                <Seg value={value} onChange={(on) => editor.change(() => atoms.forEach((a) => { if (on) delete a.mist; else a.mist = false; }))}
                  options={[[true, t('on')], [false, t('off'), t('Every atom in its full colour')]]} data-testid="molecule-depth-cue" />
              </div>
            );
          })()}
          {allowed('text') && (() => {
            // IUPAC numbers, worked out again after each change; numbers set by hand: – (a click numbers it by the rules
            // instead; off takes every number away)
            const auto = molecules.map((members) => members.some((id) => doc.atoms.get(id).autoNumber));
            const on = auto.every(Boolean);
            const own = molecules.some((members, k) => !auto[k] && members.some((id) => doc.atoms.get(id).number != null));
            const numbering = molecules.length === 1 && on ? scene.numbering.get(scene.fragOf.get(molecules[0][0])) : null;
            return (
              <>
                <Tick name={t('IUPAC numbering')} testId="atom-numbers" value={on ? true : auto.some(Boolean) || own ? undefined : false}
                  onChange={(v) => numberAtoms(editor, molecules, v)}
                  title={t('Number the main chain or ring by the IUPAC rules, again after every change; the atom number tool (with Text) numbers atoms in your own order')} />
                {numbering && <div className="why" data-testid="numbering-why">{numberingReasons(numbering).map((line) => <p key={line}>{line}</p>)}</div>}
              </>
            );
          })()}
          {allowed('molecule-info') && (() => {
            // R/S and E/Z labels for the selected atoms and bonds (a whole molecule: all of its); Λ/Δ at a metal too
            const ids = editor.selectedAtoms();
            const inside = new Set(ids);
            const targets = [...ids.map((id) => doc.atoms.get(id)), ...[...doc.bonds.values()].filter((b) => inside.has(b.a) && inside.has(b.b) && !b.kind)];
            const on = targets.filter((o) => o.cipLabel).length;
            return (
              <Tick name={t('R/S, E/Z, Λ/Δ')} testId="cip-labels" value={on && on === targets.length ? true : on ? undefined : false}
                onChange={(v) => set(targets, { cipLabel: v || undefined })}
                title={t('R/S at stereocentres and E/Z at double bonds (from RDKit), Λ/Δ at an octahedral metal with chelates, for the selected atoms and bonds: a whole molecule, or single ones; they go into pictures and files')} />
            );
          })()}
          <div className="tiles">
            {/* (Turn in 3D: the top bar's; Brackets: the left bar's, with the atoms selected) */}
            {molecules.length > 1 && allowed('structure') && (
              <Tile icon={icons.link} label={t('One compound')} data-testid="keep-together" onClick={() => keepTogether(editor, molecules)}
                title={t('The selected molecules as one compound (a salt such as K₂SiF₆): they move, line up and count as one, in its formula and SMILES; an invisible link joins them (Settings shows it)')} />
            )}
            {linked && allowed('structure') && (
              <Tile icon={icons.ungroup} label={t('Separate')} data-testid="keep-apart" onClick={() => keepApart(editor, molecules.flat())} title={t('Separate the molecules again')} />
            )}
          </div>
          {whole && molecules.every((members) => members.some((id) => doc.arrows.has(doc.atoms.get(id).arrow))) && (
            <ArrowSide editor={editor} objects={molecules.flat().map((id) => doc.atoms.get(id))} slotKey="arrowSlot" orderKey="arrowOrder" />
          )}
        </section>
      )}

      {atoms.length > 0 && allowed('structure') && (
        <section>
          <h3>{atoms.length === 1 ? t('Atom') : t('{n} atoms', { n: atoms.length })}</h3>
          {atomDetails && (
            <>
              <div className="row">
                <span className="name" title={t("An element symbol, an isotope (13C, D, T), an abbreviation (Ph, Boc, Ts, OMe, CO2Et) or a generic label (R, R', Nu, LG)")}>{t('Element')}</span>
                <ElementField key={atoms.map((a) => `${a.id}${a.isotope ?? ''}`).join()} editor={editor} ids={atoms.map((a) => a.id)} apply={applyElement}
                  initial={(common(atoms, 'el') === '*' ? common(atoms, 'alias') : common(atoms.map((a) => ({ v: writtenSymbol(a) })), 'v')) ?? ''} />
              </div>
              {atoms.length === 1 && (
                <div className="row">
                  <span className="name" title={t('The number written beside the atom (empty: none)')}>{t('Number')}</span>
                  <TextField value={scene.atoms.get(atoms[0].id)?.number?.text ?? ''} placeholder="–" width={48}
                    onCommit={(text) => {
                      const n = Number.parseInt(text, 10);
                      setAtomNumber(editor, atoms[0].id, n > 0 ? n : null);
                    }} />
                </div>
              )}
              <div className="row charge-row">
                <span className="name">{t('Charge')}</span>
                {/* one charge more or less each click, any charge (back to 0 the same way); δ− and δ+ beside */}
                <span className="seg charge">
                  <button type="button" title={t('one charge less')} data-testid="charge-down"
                    onClick={() => editor.change((d) => changeCharge(d, atoms.map((a) => a.id), -1))}>−</button>
                  <span className="value" data-testid="charge-value">{chargeText(common(atoms, 'charge'))}</span>
                  <button type="button" title={t('one charge more')} data-testid="charge-up"
                    onClick={() => editor.change((d) => changeCharge(d, atoms.map((a) => a.id), 1))}>+</button>
                </span>
                {/* (the δ shown clicked again: none, as with the δ tool) */}
                {(() => {
                  const partial = atoms.some((a) => a.partialCharge && !a.charge) ? common(atoms.map((a) => ({ v: a.partialCharge })), 'v') : null;
                  return (
                    <Seg value={partial}
                      options={[[-1, 'δ−', t('partial charge δ−')], [1, 'δ+', t('partial charge δ+')]]}
                      onChange={(v) => set(atoms, { charge: 0, partialCharge: v === partial ? null : v })} />
                  );
                })()}
              </div>
              <div className="row">
                <span className="name">{t('Unpaired')}</span>
                {/* (auto: as the electron count gives them, the H count set one lower ·CH₃, a lone atom with H 0 its
                    Lewis symbol; or set: each unpaired electron on a place of its own, the singlet's two together. On
                    an atom without bonds its lone pairs come on too: a Lewis symbol shows all its electrons, ·Ṇ̈·.
                    A value that is what auto gives is kept as auto) */}
                <Seg className="tight" value={common(atoms.map((a) => ({ v: a.radical || 0 })), 'v')} options={[[0, atoms.length === 1 && scene.atoms.get(atoms[0].id)?.chem.implied ? `${t('auto')} (${scene.atoms.get(atoms[0].id).chem.radicalCode === 1 ? '••' : scene.atoms.get(atoms[0].id).chem.implied})` : t('auto'), t('as the electron count gives: an odd electron left by the H count unpaired (·CH₃), a lone atom with H 0 as its Lewis symbol')], [2, '1', t('one unpaired electron (a radical)')], [3, '2', t('two unpaired electrons, each on its own side (triplet; ·Ö̤· in a Lewis symbol)')],
                  [4, '3', t('three unpaired electrons, each on its own side (·Ṇ̈· in a Lewis symbol)')], [5, '4', t('four unpaired electrons, each on its own side (·Ċ̣· in a Lewis symbol)')],
                  [1, '••', t('two electrons together (a singlet carbene)')]]}
                  onChange={(radical) => editor.change((doc) => {
                    const byAtom = bondsByAtom(doc);
                    atoms.forEach((a) => {
                      a.radical = radical;
                      settleRadical(a, byAtom.get(a.id) ?? []);
                      if (radical && a.lonePairs === null && !(byAtom.get(a.id) ?? []).length) a.lonePairs = 'auto';
                    });
                  })} />
              </div>
            </>
          )}
          <div className="row">
            <span className="name">{t('Lone pairs')}</span>
            {/* (of the atoms that have lone pairs: ethanol's shown on its O are all it has, its carbons have none) */}
            <Seg value={((withPairs) => (withPairs.length && withPairs.every((a) => a.lonePairs !== null) ? 'on' : withPairs.every((a) => a.lonePairs === null) ? 'off' : undefined))(atoms.filter((a) => scene.atoms.get(a.id)?.chem.lonePairs > 0 || a.lonePairs !== null))}
              options={[['off', t('hidden')], ['on', t('shown')]]}
              onChange={(v) => {
                const want = v === 'on';
                const targets = atoms.filter((a) => (a.lonePairs !== null) !== want).map((a) => a.id);
                if (targets.length) toggleLonePairs(editor, targets);
              }} />
          </div>
          {atoms.length === 1 && (
            <div className="row small">
              {(() => {
                const chem = scene.atoms.get(atoms[0].id)?.chem;
                if (!chem) return null;
                if (chem.error) return <span style={{ color: 'var(--danger)' }}>{chem.error}</span>;
                return [`${chem.hydrogens} H`, t('{n} lone pairs', { n: chem.lonePairs }), chem.unpaired && t('{n} unpaired', { n: chem.unpaired })].filter(Boolean).join(', ');
              })()}
            </div>
          )}
          {atomDetails && (
            <div className="row">
              <span className="name">{t('Label')}</span>
              {/* (a label written bold: an atom to point at) */}
              <Seg value={atoms.every((a) => a.bold) ? 'bold' : atoms.some((a) => a.bold) ? undefined : 'normal'}
                options={[['normal', t('normal')], ['bold', 'B', t('bold')]]}
                onChange={(v) => set(atoms, { bold: v === 'bold' })} />
            </div>
          )}
          {atomDetails && (
            <div className="row">
              <span className="name">{t('Hydrogens')}</span>
              <Seg className="tight" value={common(atoms, 'hCount') ?? (atoms.every((a) => a.hCount === null) ? 'auto' : undefined)}
                options={[['auto', atoms.length === 1 && atoms[0].hCount === null && scene.atoms.get(atoms[0].id) ? `${t('auto')} (${scene.atoms.get(atoms[0].id).chem.hydrogens})` : t('auto')], [0, '0'], [1, '1'], [2, '2'], [3, '3']]}
                onChange={(v) => editor.change((doc) => {
                  const byAtom = bondsByAtom(doc);
                  // (a lone atom with no H left: a Lewis symbol, its lone pairs shown with its dots)
                  atoms.forEach((a) => {
                    a.hCount = v === 'auto' ? null : v;
                    showLewisPairs(a, byAtom.get(a.id) ?? []);
                  });
                })} />
            </div>
          )}
          {(() => {
            const ids = editor.selectedAtoms();
            const action = hydrogenAction(doc, ids);
            const drawOut = canDrawOut(doc, ids);
            // drawn groups on one bond each (not already labels): they may have abbreviations
            // (groups each on one bond: three Ph on a P; or a whole molecule with a label of its own: PPh3; or one
            // CH3 alone: Me)
            const gather = (ids.length >= 2 && (moleculeName || (!drawOut && canAbbreviate(doc, ids)))) || isLoneMethyl(doc, ids);
            if (!action && !drawOut && !gather) return null;
            return (
              <div className="tiles">
                {action && (
                  <Tile icon={action === 'draw' ? icons.drawH : icons.hideH} label={action === 'draw' ? t('Draw the H') : t('Hide the H')} data-testid="draw-h"
                    title={action === 'draw' ? t('Draw the hydrogens as atoms of their own (for arrows to and from them)') : t('Back to implicit hydrogens (drawn H with arrows or wedges stay)')}
                    onClick={() => (action === 'draw' ? drawHydrogens(editor, ids) : hideHydrogens(editor, ids))} />
                )}
                {drawOut && (
                  <Tile icon={icons.drawOut} label={t('Draw out')} data-testid="draw-out" title={t('Draw the group the label stands for (Ph as a benzene ring)')} onClick={() => drawOutAbbreviations(editor, ids)} />
                )}
                {gather && (
                  <Tile icon={icons.abbreviate} label={t('Abbreviate')} data-testid="abbreviate" title={t('Write the selected group as its abbreviation (Ph, Boc, Ts, OMe, CO2Et…)')} onClick={() => abbreviateSelection(editor, ids)}>
                    {moleculeName && <span className="small"> {moleculeName}</span>}
                  </Tile>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {bonds.length > 0 && bondDetails && allowed('structure') && (
        <section>
          <h3>{bonds.length === 1 ? t('Bond') : t('{n} bonds', { n: bonds.length })}</h3>
          <div className="row">
            <span className="name">{t('Order')}</span>
            {/* (none lit for a bond drawn aromatic, in a circled ring or dashed: neither single nor double) */}
            <Seg value={bonds.some((b) => b.kind || b.delocalized) ? undefined : common(bonds, 'order')} options={[[1, t('single')], [2, t('double')], [3, t('triple')]]}
              onChange={(order) => set(bonds, { order, stereo: '', delocalized: false, kind: undefined })} />
          </div>
          <div className="row">
            <span className="name">{t('Kind')}</span>
            <Seg value={common(bonds.map((b) => ({ kind: b.kind ?? '' })), 'kind')}
              options={[['', t('bond'), t('a covalent bond')], ['partial', '┄', t('partial bond, forming or breaking (transition state)')], ['hbond', '···', t('hydrogen bond')], ['dative', '→', t('dative (coordination) bond, from the donor')]]}
              onChange={(kind) => set(bonds, { kind: kind || undefined, order: 1, stereo: '', delocalized: false })} />
          </div>
          <div className="row">
            <span className="name">{t('Stereo')}</span>
            {/* (bold beside the stereo bonds, as ChemDraw has it: a plain single bond drawn thick, a bond forming in a
                scheme or one to point at, at the style's bold width. A dashed or dotted bond has no stereo drawn, a
                dative one only wedge and hashed wedge: a stereo it can't show makes it a plain bond with it) */}
            <Seg value={bonds.every((b) => b.bold && !b.stereo && !b.kind) ? 'bold' : bonds.some((b) => b.bold) ? undefined : common(bonds.map((b) => ({ v: b.kind === 'partial' || b.kind === 'hbond' ? '' : b.stereo ?? '' })), 'v')}
              options={[['', t('plain')], ['wedge', '▲', t('wedge')], ['hash', '⋮', t('hashed wedge')], ['wavy', '∿', t('wavy')], ['bold', '▬', t('bold bond')]]}
              onChange={(stereo) => editor.change(() => bonds.forEach((b) => {
                if (stereo === 'bold') {
                  Object.assign(b, { stereo: '', bold: true, order: 1 });
                  delete b.kind;
                  return;
                }
                Object.assign(b, { stereo, bold: false, ...(stereo && { order: 1 }) });
                if (stereo && b.kind && !(b.kind === 'dative' && stereo !== 'wavy')) delete b.kind;
              }))} />
          </div>
          {bonds.some((b) => b.order === 2 && !b.delocalized) && (
            <div className="row">
              <span className="name">{t('2nd line')}</span>
              {/* one button that moves it on from where it is drawn (centred, one side, the other), each click a
                  change to see; Auto back to the program's choice once set by hand */}
              <button type="button" className="btn" data-testid="second-line"
                title={t('Next place: middle, one side, the other')}
                onClick={() => editor.change(() => bonds.filter((b) => b.order === 2 && !b.delocalized).forEach((b) => { b.side = nextSide(editor.scene.bonds.get(b.id)?.side ?? 0); }))}>
                {icons.swap}<span className="label">{t('Next')}</span>
              </button>
              {bonds.some((b) => b.order === 2 && b.side) && (
                <button type="button" className="btn" data-testid="second-line-auto" title={t('As the program chooses')}
                  onClick={() => set(bonds.filter((b) => b.order === 2), { side: null })}><span className="label">{t('Auto')}</span></button>
              )}
            </div>
          )}
        </section>
      )}

      {curves.length > 0 && allowed('curved-arrows') && (
        <section>
          <h3>{curves.length === 1 ? t('Curved arrow') : t('{n} curved arrows', { n: curves.length })}</h3>
          {/* (an arrow whose start lost its electrons in an edit: dashed red on the canvas, scene.js curveProblem) */}
          {curves.map((c) => editor.scene.curves.get(c.id)?.problem).filter(Boolean).slice(0, 1).map((problem) => (
            <div key="problem" className="row small" data-testid="curve-problem"><span style={{ color: 'var(--danger)' }}>{{
              lonePair: t("This {el} has no lone pair any more, so the electrons can't come from it. Start the arrow elsewhere, or undo the change.", { el: problem.el }),
              unpaired: t("This {el} has no unpaired electron any more, so the fishhook can't start from it. Start it elsewhere, or undo the change.", { el: problem.el }),
              electrons: t("This {el} has no lone pair or unpaired electron any more, so the electron can't come from it. Start the arrow elsewhere, or undo the change.", { el: problem.el }),
            }[problem.why]}</span></div>
          ))}
          <div className="row">
            <span className="name">{t('Electrons')}</span>
            <Seg value={common(curves, 'electrons')} options={[[2, t('pair')], [1, t('one (fishhook)')]]} onChange={(electrons) => set(curves, { electrons })} />
          </div>
          <div className="row">
            <button type="button" className="btn" title={t('Draw it the next-best way (other side, other lone pair); again for more')}
              onClick={() => editor.change(() => curves.forEach((c) => {
                // (round the ways it has: past its last, the first again, not several clicks of the same)
                const ways = editor.scene.curves.get(c.id)?.ways || 6;
                c.variant = (Math.min(c.variant ?? 0, ways - 1) + 1) % ways;
              }))}>
              {icons.swap}<span className="label">{t('Other way')}</span>
            </button>
            {curves.some((c) => c.variant) && (
              <button type="button" className="btn" onClick={() => set(curves, { variant: 0 })}><span className="label">{t('Best way')}</span></button>
            )}
          </div>
        </section>
      )}

      {orbitals.length > 0 && allowed('orbitals') && (
        <section data-testid="orbital-panel">
          <h3>{orbitals.length === 1 ? t('Orbital') : t('{n} orbitals', { n: orbitals.length })}</h3>
          <div className="row">
            <Seg value={common(orbitals, 'kind')} options={[['p', icons.orbitalP, t('p orbital')], ['hybrid', icons.orbitalHybrid, t('hybrid orbital (a lone pair, σ*)')], ['s', icons.orbitalS, t('s orbital')]]}
              onChange={(kind) => set(orbitals, { kind })} />
          </div>
          <div className="row">
            <span className="name" title={t('How large its lobes are drawn: a coefficient (1 as drawn at first)')}>{t('Size')}</span>
            <button type="button" className="btn" aria-label={t('Smaller')} data-testid="orbital-smaller"
              onClick={() => editor.change(() => orbitals.forEach((o) => { o.size = Math.max(0.5, Math.round(((o.size ?? 1) - 0.25) * 4) / 4); }))}>−</button>
            <span className="value" data-testid="orbital-size">{common(orbitals, 'size') ?? '–'}</span>
            <button type="button" className="btn" aria-label={t('Larger')} data-testid="orbital-larger"
              onClick={() => editor.change(() => orbitals.forEach((o) => { o.size = Math.min(2, Math.round(((o.size ?? 1) + 0.25) * 4) / 4); }))}>+</button>
          </div>
          <div className="row">
            <button type="button" className="btn" title={t('The shaded lobe and the white one swapped (or click a lobe with the orbital tool)')} data-testid="orbital-phase"
              onClick={() => editor.change(() => orbitals.forEach((o) => { o.phase = -(o.phase ?? 1); }))}>
              {icons.swap}<span className="label">{t('Other phase')}</span>
            </button>
          </div>
        </section>
      )}

      {arrows.length > 0 && allowed('reaction-arrows') && (
        <section>
          <h3>{arrows.length === 1 ? t('Reaction arrow') : t('{n} reaction arrows', { n: arrows.length })}</h3>
          <div className="row">
            <Seg className="kinds" value={common(arrows, 'kind')} options={[['forward', icons.rxn, t('Reaction arrow')], ['equilibrium', icons.equilibrium, t('Equilibrium arrow')], ['resonance', icons.resonance, t('Resonance arrow')],
                ['multistep', icons.multistep, t('Multistep arrow: drawn as two arrows, one object')], ['retro', icons.retro, t('Retrosynthesis arrow')],
                ['failed', icons.failed, t('Crossed arrow: the reaction does not go')], ['same', icons.same, t('Equals sign: the same thing drawn another way (chair = Haworth)')],
                ['dipole', icons.dipole, t('dipole (from δ+ to δ−)')]]} onChange={(kind) => set(arrows, { kind })} />
          </div>
          {arrows.every((a) => a.kind === 'equilibrium') && (() => {
            // which way it lies: one button that goes on from what is drawn (even, the lower harpoon shorter,
            // the upper one shorter), its icon and label saying what is drawn now; the labels laid over each
            // other, so the button is as wide as the longest and doesn't jump
            const LEANS = [[null, t('neither side'), icons.equilibrium], ['forward', t('the products'), icons.equilibriumForward], ['back', t('the reactants'), icons.equilibriumBack]];
            const now = common(arrows, 'lean') ?? null;
            const k = Math.max(0, LEANS.findIndex(([lean]) => lean === now));
            return (
              <div className="row">
                <span className="name">{t('Favours')}</span>
                <button type="button" className="btn" data-testid="equilibrium-lean" data-lean={LEANS[k][0] ?? 'even'}
                  title={t('Which way the equilibrium lies: both harpoons as long, or the other one shorter (click for the next)')}
                  onClick={() => set(arrows, { lean: LEANS[(k + 1) % LEANS.length][0] })}>
                  {LEANS[k][2]}
                  <span className="label" style={{ display: 'inline-grid' }}>
                    {LEANS.map(([lean, label], j) => <span key={j} style={{ gridArea: '1 / 1', visibility: j === k ? 'visible' : 'hidden' }} aria-hidden={j !== k}>{label}</span>)}
                  </span>
                </button>
              </div>
            );
          })()}
          {/* (its length; and, after turning an arrow in a cycle, flipped: its direction, or the side its arcs and stacks
              are on: one row) */}
          <div className="row">
            <span className="name" title={t('In bond lengths; or drag an end of the arrow')}>{t('Length')}</span>
            <LengthField editor={editor} arrows={arrows} />
            <span className="flips" title={t('Flip')}>
            <button type="button" className="btn" data-testid="arrow-reverse" title={t('The other way round: from right to left (its side arcs and stacks stay on their sides)')}
              onClick={() => editor.change(() => arrows.forEach(reverseArrow))}>{icons.flipH}</button>
            <button type="button" className="btn" data-testid="arrow-flip-sides" title={t('Its side arcs and what is stacked on it to the other side (each stack in its order)')}
              onClick={() => editor.change((doc) => arrows.forEach((arrow) => flipArrowSides(doc, arrow)))}>{icons.flipV}</button>
            </span>
          </div>
        </section>
      )}

      {(() => {
        // a chair selected: its ring flip, turned a third of the way round either way, turned over (top to bottom, the
        // same molecule; with these every drawing of it, ringFlip.js); each animated, one undo step
        const members = new Set(molecules.flat());
        const chairRing = [...new Map([...ringsOf(doc).values()].map((r) => [[...r].sort((p, q) => p - q).join(), r])).values()]
          .find((r) => r.length === 6 && r.every((id) => members.has(id)) && !readChair(doc, r).error);
        if (!chairRing) return null;
        const move = (made) => {
          if (made.error) {
            editor.say(t('This chair can\'t be turned so.'));
            return;
          }
          if (editor.animationsOn()) editor.animate(made.at);
          else editor.change((doc2) => { for (const [id, [x, y]] of made.at(1)) Object.assign(doc2.atoms.get(id), { x, y }); });
        };
        const over = () => {
          // (the chair's molecule swung about the level line through its middle; as it ends, turned over as a flip
          // top to bottom turns it: wedges, sides; in the places the swing ended in)
          const atoms = fragments(editor.doc).find((f) => f.includes(chairRing[0]));
          const ys = atoms.map((id) => editor.doc.atoms.get(id).y);
          const xs = atoms.map((id) => editor.doc.atoms.get(id).x);
          const centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
          if (!editor.animationsOn()) {
            editor.change((doc2) => turnHalf(doc2, atoms, false, centre));
            return;
          }
          const from = new Map(atoms.map((id) => [id, [editor.doc.atoms.get(id).x, editor.doc.atoms.get(id).y]]));
          const at = (t2) => new Map([...from].map(([id, [x, y]]) => [id, [x, centre[1] + (y - centre[1]) * Math.cos(Math.PI * t2)]]));
          editor.animate(at, 650, { end: (doc2) => {
            for (const [id, [x, y]] of from) Object.assign(doc2.atoms.get(id), { x, y });
            turnHalf(doc2, atoms, false, centre);
          } });
        };
        return (
          <ProjectionSection testId="chair-section" title={t('Chair')}
            turns={[
              { icon: icons.ringFlip, label: t('Ring flip'), title: t('Ring flip: axial and equatorial swap, each group staying up or down'), testId: 'chair-flip', onClick: () => move(ringFlip(editor.doc, chairRing)) },
              { icon: icons.chairTurn, mirror: true, title: t('Turned a third of the way round its axis, anticlockwise'), testId: 'chair-turn-left', onClick: () => move(chairTurn(editor.doc, chairRing, 1)) },
              { icon: icons.chairTurn, title: t('Turned a third of the way round its axis, clockwise'), testId: 'chair-turn-right', onClick: () => move(chairTurn(editor.doc, chairRing, -1)) },
            ]}
            over={[{ icon: icons.flipV, label: t('Turn over'), title: t('Turned upside down (as Flip top–bottom): each group axial or equatorial as before, up for down; the same molecule'), testId: 'chair-over', onClick: over }]}
            flat={[{ icon: icons.ring, label: t('Flat with wedges'), title: t('A flat ring with wedges again'), testId: 'chair-flat',
              // (by way of its Haworth projection: the chair read as one, that one drawn flat)
              onClick: () => redrawAs(editor, (RDKit) => flatRing(RDKit, editor.doc, chairRing[0])) }]}
            related={[{ icon: icons.haworth, label: t('Haworth'), title: t('Its Haworth projection'), testId: 'chair-haworth', onClick: () => redrawAs(editor, (RDKit) => toHaworth(RDKit, editor.doc, chairRing[0])) }]} />
        );
      })()}
      {(() => {
        // a Haworth projection selected: turned round (another atom at the back right), turned over, or flat again;
        // each the same molecule (chem/toHaworth.js), one undo step
        const members = new Set(molecules.flat());
        const side = [...doc.bonds.values()].find((b) => b.stereo === 'perspective' && members.has(b.a) && members.has(b.b));
        if (!side) return null;
        // (its six-membered ring, if it is one: a pyranose has a chair, a furanose none)
        const ring6 = [...ringsOf(doc).values()].find((r) => r.length === 6 && r.includes(side.a) && r.includes(side.b)) ?? null;
        const redraw = async (turn) => {
          const RDKit = await getRDKit();
          const made = await toHaworth(RDKit, editor.doc, side.a, turn ? { turn } : {});
          if (made.error) editor.say(t('The Haworth projection could not be drawn so.'));
          // (turned: the ring moving there, its last step the drawing as worked out; one undo step)
          else if (turn && editor.animationsOn()) editor.animate(ringMotion(editor.doc, made, made.ring, turn), 650, { end: (doc2) => putMade(doc2, made) });
          else drawAnew(editor, made);
        };
        return (
          <ProjectionSection testId="haworth-section" title={t('Haworth projection')}
            turns={[
              { icon: icons.chairTurn, mirror: true, title: t('Each ring atom one place round, anticlockwise as seen from above'), testId: 'haworth-left', onClick: () => redraw('left') },
              { icon: icons.chairTurn, title: t('Each ring atom one place round, clockwise as seen from above'), testId: 'haworth-right', onClick: () => redraw('right') },
            ]}
            over={[{ icon: icons.flipV, label: t('Turn over'), title: t('Turned upside down: seen from below, the ring runs the other way round; the same molecule'), testId: 'haworth-over', onClick: () => redraw('over') }]}
            flat={[{ icon: icons.ring, label: t('Flat with wedges'), title: t('A flat ring with wedges again'), testId: 'haworth-flat', onClick: () => redraw(null) }]}
            related={ring6 ? [{ icon: icons.ringFlip, label: t('Chair'), title: t('Its chair, each group axial or equatorial as it is up or down'), testId: 'haworth-chair', onClick: () => redrawAs(editor, (RDKit) => ringToChair(RDKit, editor.doc, ring6)) }] : []} />
        );
      })()}
      {(() => {
        // cyclohexane seen along two bonds selected (the Newman tool's ring, newman.js): its ring flip (each group into
        // the other slot on its face, C3 and C6 changing sides; animated, one undo step), flat with wedges, its Haworth
        const members = new Set(molecules.flat());
        const ring = [...ringsOf(doc).values()].find((r) => r.length === 6 && r.every((id) => members.has(id)) && seenEndOn(doc, r));
        if (!ring) return null;
        const flip = () => {
          const made = ringFlip(editor.doc, ring);
          if (made.error) {
            editor.say(made.error === 'bridge' ? t('A group on the ring carbons between the two seen end on: this ring flip can\'t be drawn.')
              : t('This ring isn\'t drawn as the Newman template draws it: its ring flip can\'t be worked out.'));
            return;
          }
          if (editor.animationsOn()) editor.animate(made.at);
          else editor.change((doc2) => { for (const [id, [x, y]] of made.at(1)) Object.assign(doc2.atoms.get(id), { x, y }); });
        };
        return (
          <ProjectionSection testId="newman-ring-section" title={t('Newman projection')}
            turns={[{ icon: icons.ringFlip, label: t('Ring flip'), title: t('Ring flip: axial and equatorial swap, each group staying up or down'), testId: 'newman-ring-flip', onClick: flip }]}
            flat={[{ icon: icons.ring, label: t('Flat with wedges'), title: t('A flat ring with wedges again'), testId: 'newman-ring-flat', onClick: () => redrawAs(editor, (RDKit) => flatRing(RDKit, editor.doc, ring[0])) }]}
            related={[{ icon: icons.haworth, label: t('Haworth'), title: t('Its Haworth projection'), testId: 'newman-ring-haworth', onClick: () => redrawAs(editor, (RDKit) => toHaworth(RDKit, editor.doc, ring[0])) }]} />
        );
      })()}
      {newmans.length === 1 && (() => {
        const [axle] = newmans;
        const turns = backGroups(doc, axle) !== null;
        const dihedral = dihedralOf(doc, axle);
        return (
          <ProjectionSection testId="newman-section" title={t('Newman projection')}
            turns={(
              <>
            {[['front', t('Front')], ['back', t('Back')]].map(([side, name]) => (
              <div className="row" key={side}>
                <span className="name" title={t('From the top, clockwise')}>{name}</span>
                {groupsAround(doc, axle, side).map(({ atom }) => (ownGroup(doc, axle, atom)
                  ? <TextField key={`${axle.id}-${atom}`} value={groupText(doc, atom, (id) => scene.atoms.get(id)?.chem.hydrogens ?? 0)}
                    onCommit={(typed) => editor.change((d) => replaceGroup(d, d.bonds.get(axle.id), atom, typed.trim()))} title="H, CH3, OH, Cl, Ph…" placeholder="H" width={44} />
                  : <span key={`${axle.id}-${atom}`} className="small" title={t('Part of a ring: change it on the canvas')}>{t('ring')}</span>))}
              </div>
            ))}
            {turns && (
              <>
                <div className="row">
                  <span className="name" title={t('Between the first front and the first back group (the largest, H only if all are H)')}>{t('Dihedral')}</span>
                </div>
                <div className="row dihedrals">
                  {/* (the whole way round, as the slider: 300° the other gauche, −60°; 240° the other eclipsed; a row of
                  its own, six in the panel's width) */}
                  <Seg value={dihedral} options={[[0, '0°', t('eclipsed (syn)')], [60, '60°', t('gauche')], [120, '120°', t('eclipsed')], [180, '180°', t('anti')], [240, '240°', t('eclipsed')], [300, '300°', t('gauche')]]}
                    onChange={(d) => editor.change((doc2) => setDihedral(doc2, doc2.bonds.get(axle.id), d))} />
                </div>
                <label className="row slider" title={t('Turn the back carbon by any angle: a label that comes near a front one moves out along its bond')}>
                  <span className="name">{t('Back')}</span>
                  {/* (the dihedral as the buttons count it, each of their stops caught within 4°) */}
                  <input type="range" min={0} max={359} step={1} value={(() => { const d = dihedralDrawn(doc, axle); return d ? Math.round(meantAngle(d.raw, d.wide)) % 360 : 0; })()} data-testid="newman-turn"
                    onChange={(e) => {
                      slideStep(editor, e.currentTarget);
                      const bond = editor.doc.bonds.get(axle.id);
                      const now = dihedralDrawn(editor.doc, bond);
                      let value = Number(e.target.value);
                      const stop = Math.round(value / 60) * 60;
                      if (Math.abs(value - stop) <= 4) value = stop % 360;
                      setBackAngle(editor.doc, bond, drawnAngle(value, now?.wide ?? false));
                      editor.touched();
                    }}
                    onKeyUp={(e) => slideDone(e.currentTarget)} onPointerCancel={(e) => slideDone(e.currentTarget)} onBlur={(e) => slideDone(e.currentTarget)}
                    onPointerUp={(e) => { slideDone(e.currentTarget); e.currentTarget.blur(); }} /* (let go: Ctrl+Z and the keys back with the drawing) */ />
                  <span className="small value">{(() => { const d = dihedralDrawn(doc, axle); return d ? Math.round(meantAngle(d.raw, d.wide)) % 360 : 0; })()}°</span>
                </label>
              </>
            )}
              </>
            )}
            over={[{ icon: icons.newmanOther, label: t('From the other side'), title: t('Seen from the other side: as if you walked round the molecule, the back carbon now in front'), testId: 'newman-other-side',
              onClick: () => {
                  const turn = otherSide(editor.doc, editor.doc.bonds.get(axle.id));
                  if (!turn) return;
                  const over = (doc2) => turnHalf(doc2, turn.atoms, true, turn.centre);
                  if (!editor.animationsOn()) {
                    editor.change(over);
                    return;
                  }
                  // (turning, its two carbons part, and the bond is an ordinary one for a moment: as it ends, seen end
                  // on again, then turned over as a flip turns it, in the places the turn ended in)
                  // (the circle turning with it: bond.turning, the angle, drawn as an ellipse; scene.js)
                  editor.animate(turn.at, 900, { each: (doc2, t2) => {
                    for (const id of turn.bonds) if (doc2.bonds.has(id)) doc2.bonds.get(id).turning = turn.angleAt(t2);
                  }, end: (doc2) => {
                    for (const id of turn.bonds) {
                      if (!doc2.bonds.has(id)) continue;
                      delete doc2.bonds.get(id).turning;
                      doc2.bonds.get(id).newman = true;
                    }
                    over(doc2);
                    for (const [id, [x, y]] of turn.at(1)) if (doc2.atoms.has(id)) Object.assign(doc2.atoms.get(id), { x, y });
                  } });
                } }]}
            flat={[{ icon: icons.zigzag, label: t('Flat with wedges'), title: t('Drawn flat with wedges again, its main chain a zigzag'), testId: 'newman-flat', onClick: () => redrawAs(editor, (RDKit) => toZigzag(RDKit, editor.doc, axle.a)) }]}
            related={[{ icon: icons.sawhorse, label: t('Sawhorse'), title: t('Its sawhorse projection along the same bond, the same carbon in front'), testId: 'newman-sawhorse', onClick: () => redrawAs(editor, (RDKit) => toSawhorse(RDKit, editor.doc, axle.id, axle.a)) }]} />
        );
      })()}

      {(() => {
        // a sawhorse projection selected (the sawhorse tool's, marked on its bond: chem/toSawhorse.js): its back carbon
        // turned by a third (the three staggered ones), seen from the other end, flat again, or its Newman projection;
        // each drawn anew from its molecule, the same stereoisomer, one undo step
        const members = new Set(molecules.flat());
        const bond = [...doc.bonds.values()].find((b) => members.has(b.a) && members.has(b.b) && sawhorseOf(doc, b));
        if (!bond) return null;
        const { front, back, turn } = sawhorseOf(doc, bond);
        const again = (from, k) => redrawAs(editor, (RDKit) => toSawhorse(RDKit, editor.doc, bond.id, from, { turn: k }));
        return (
          <ProjectionSection testId="sawhorse-section" title={t('Sawhorse projection')}
            turns={[
              { icon: icons.chairTurn, mirror: true, title: t('The back carbon turned a third of the way round, anticlockwise'), testId: 'sawhorse-left', onClick: () => again(front, (turn + 1) % 3) },
              { icon: icons.chairTurn, title: t('The back carbon turned a third of the way round, clockwise'), testId: 'sawhorse-right', onClick: () => again(front, (turn + 2) % 3) },
            ]}
            over={[{ icon: icons.sawhorseOther, label: t('From the other side'), title: t('Seen from the other end: the back carbon now in front'), testId: 'sawhorse-other-side', onClick: () => again(back, 0) }]}
            flat={[{ icon: icons.zigzag, label: t('Flat with wedges'), title: t('Drawn flat with wedges again, its main chain a zigzag'), testId: 'sawhorse-flat', onClick: () => redrawAs(editor, (RDKit) => toZigzag(RDKit, editor.doc, front)) }]}
            related={[{ icon: icons.newman, label: t('Newman'), title: t('Its Newman projection along the same bond, the same carbon in front'), testId: 'sawhorse-newman', onClick: () => redrawAs(editor, (RDKit) => toNewman(RDKit, editor.doc, bond.id, front)) }]} />
        );
      })()}

      {texts.length > 0 && allowed('text') && (
        <section>
          <h3>{texts.length === 1 ? t('Text') : t('{n} texts', { n: texts.length })}</h3>
          <Tick name={t('Bold')} title={t('Bold text, for example a compound number')} value={texts.every((text) => text.bold) ? true : texts.some((text) => text.bold) ? undefined : false}
            onChange={(bold) => set(texts, { bold })} />
          {texts.every((text) => text.arrow != null && doc.arrows.has(text.arrow)) ? (
            <ArrowSide editor={editor} objects={texts} slotKey="slot" orderKey="order" />
          ) : doc.atoms.size > 0 && (
            // on a molecule's anchor (it moves and lines up with it), or free; a free text goes to the nearest molecule
            <div className="row" title={t('Where the text sits on its molecule: it moves and lines up with it. Or drag the text onto a molecule: its anchors show while you drag.')}>
              <span className="name">{t('On molecule')}</span>
              <Seg value={common(texts.map((text) => ({ v: text.anchor != null ? text.slot ?? 'below' : 'free' })), 'v')}
                options={[['below', '↓', t('below')], ['above', '↑', t('above')], ['left', '←', t('left (a count: 2 NaOH)')], ['right', '→', t('right')], ['free', t('free')]]}
                onChange={(slot) => editor.change(() => texts.forEach((text) => {
                  if (slot === 'free') {
                    for (const key of ['anchor', 'slot', 'drop', 'order']) delete text[key];
                    return;
                  }
                  // (onto another anchor: outermost there)
                  if (text.anchor == null || (text.slot ?? 'below') !== slot) delete text.order;
                  text.anchor ??= nearestAtom(doc, scene, text);
                  text.slot = slot;
                  delete text.drop;
                  delete text.arrow;
                }))} />
            </div>
          )}
        </section>
      )}

      {brackets.length > 0 && allowed('brackets') && (
        <section>
          <h3>{brackets.length === 1 ? t('Brackets') : t('{n} brackets', { n: brackets.length })}</h3>
          <div className="row">
            <span className="name">{t('Shape')}</span>
            <Seg value={common(brackets, 'shape')} options={[['square', '[ ]'], ['round', '( )']]} onChange={(shape) => set(brackets, { shape })} />
          </div>
          <div className="row">
            <span className="name">{t('Top right')}</span>
            <Seg value={common(brackets, 'sup')} options={[['', t('none')], ['‡', '‡', t('transition state')], ['+', '+'], ['−', '−']]} onChange={(sup) => set(brackets, { sup })} />
            {/* (a hyphen typed as the minus it is drawn as: the − above lit for it, 2- and 2− the same) */}
            <TextField value={common(brackets, 'sup')} onCommit={(sup) => set(brackets, { sup: sup.replace(/-/g, '−') })} title={t('Anything else: 2−, 3+, •')} placeholder="2−" />
          </div>
          <div className="row">
            <span className="name">{t('Bottom right')}</span>
            <Seg value={common(brackets, 'sub')} options={[['', t('none')], ['n', 'n', t('repeating unit')]]} onChange={(sub) => set(brackets, { sub })} />
            <TextField value={common(brackets, 'sub')} onCommit={(sub) => set(brackets, { sub })} title={t('Anything else: m, x, 2')} placeholder="m" />
          </div>
        </section>
      )}

      {models.length > 0 && allowed('turn-in-3d') && <ModelSection editor={editor} models={models} onTurn3D={onTurn3D} />}

      {/* (a 3D model's colours are its molecule's: no colour of its own) */}
      {/* (the highlight of atoms, bonds and texts under their colour, in one section) */}
      {/* (a ring's fill selected: its colour and pattern are a highlight's, in the Highlight part alone) */}
      {models.length + fills.length < editor.selection.size && allowed('colors') && (
        <ColourSection editor={editor} ids={painted} color={common(colors.filter((o) => painted.includes(o.id)), 'color')} orbitals={orbitals}>
          {(atoms.length > 0 || bonds.length > 0 || texts.length > 0 || fills.length > 0) && <HighlightSection editor={editor} objects={[...atoms, ...bonds, ...texts]} fills={allFills} />}
        </ColourSection>
      )}
      {models.length + fills.length === editor.selection.size && fills.length > 0 && allowed('colors') && (
        <section><HighlightSection editor={editor} objects={[]} fills={allFills} /></section>
      )}
      <section className="row">
        <button type="button" className="btn" onClick={() => editor.deleteSelection()} title={t('Delete (Del)')}>{icons.trash}<span className="label">{t('Delete')}</span></button>
        <span className="small" style={{ marginLeft: 'auto' }}>{t('{n} selected', { n: editor.selection.size })}</span>
      </section>
    </div>
  );
}
