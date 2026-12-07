// The tools that draw a molecule's main chain anew (the top bar's projections, with the chairs' tools):
//
// The Fischer projection tool. Clicked on a vertical chain of crossings: read as a Fischer projection (its
// horizontal bonds towards you, its vertical ones away: its stereo counts), clicked again a drawing again.
// Clicked on a molecule drawn otherwise, with wedges: drawn as its Fischer projection (chem/chains.js), as Ring
// flip makes a chair of a flat ring. Pointed at, a chain of crossings lights up its spine (in full when read as
// one, paler when a click would read it), and another molecule shows its Fischer projection see-through
// (Canvas.jsx). Nothing is read into a drawing unless clicked (chem/fischer.js).
//
// The zigzag tool. Clicked on a molecule (a Fischer projection too): its main chain drawn as a zigzag, C1 on the
// left, with the wedges that keep its R/S; pointed at, the zigzag see-through.
import { fischerSpine, readAsFischer } from '../../chem/fischer.js';
import { moleculeAt, toFischer, toZigzag } from '../../chem/chains.js';
import { toNewman } from '../../chem/toNewman.js';
import { toHaworth } from '../../chem/toHaworth.js';
import { sawhorseOf, toSawhorse } from '../../chem/toSawhorse.js';
import { isEndOn, newmanDoc } from '../../chem/newman.js';
import { fischerDoc, haworthDoc } from '../../chem/projections.js';
import { placeExample } from './stamps.js';
import { getRDKit } from '../../io/rdkit.js';
import { t } from '../../i18n/i18n.js';
import { copyObjects, deleteObjects, dropLooseCurves, emptyDoc } from '../../model/doc.js';

const lit = (ed, hit) => {
  const spine = hit ? fischerSpine(ed.doc, hit) : null;
  return spine && !spine.sideways ? { kind: 'fischer', bonds: spine.bonds, pale: !spine.read } : null;
};

const atomOf = (ed, hit) => (hit?.kind === 'atom' ? hit.id : hit?.kind === 'bond' ? ed.doc.bonds.get(hit.id)?.a : null);

// The molecule at `id` drawn anew by `convert` (chem/chains.js), once worked out (RDKit), for this drawing as it is now.
// Kept for each atom pointed at, not each molecule: what is drawn depends on the atom (the Haworth tool's ring is the
// one at it: a glycoside's other ring is another answer; the Fischer and zigzag tools' chain starts near it)
function drawnOf(ed, id, convert) {
  const key = `${ed.tool.name}|${ed.docVersion}`;
  if (ed.tool.made?.key !== key) ed.tool.made = { key, byAtom: new Map() };
  const made = ed.tool.made.byAtom;
  if (!made.has(id)) {
    const doc = ed.doc;
    const version = ed.docVersion;
    made.set(id, getRDKit().then(async (RDKit) => {
      if (ed.docVersion !== version) return { error: 'changed' };
      try {
        return await convert(RDKit, doc, id);
      } catch (error) {
        console.error(`[${ed.tool.name}]`, error);
        return { error: 'failed' };
      }
    }));
  }
  return made.get(id);
}

// The see-through molecule as it would be drawn, the molecule washed out under it, and a word above it
function ghost(ed, made, note) {
  const part = emptyDoc();
  copyObjects(made.doc, made.atoms, 0, 0, part);
  part.texts.clear();
  const atoms = [...part.atoms.values()];
  const xs = atoms.map((a) => a.x);
  const ys = atoms.map((a) => a.y);
  const moving = new Set([...made.atoms, ...made.removed]);
  const bonds = [...ed.doc.bonds.values()].filter((b) => moving.has(b.a) && moving.has(b.b)).map((b) => b.id);
  const middle = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  return { kind: 'place', doc: part, at: middle, tint: true, turning: [...made.atoms.filter((id) => ed.doc.atoms.has(id)), ...made.removed, ...bonds],
    note: { at: [middle[0], Math.min(...ys) - 0.55], text: note } };
}

// The molecule as worked out put into the drawing, as one undo step: its atoms where they go, hydrogens drawn on or
// left out, the atoms of an end group gone into its label
export function drawAnew(ed, made) {
  ed.preview = null;
  ed.tool.pointed = null;
  ed.change((doc) => putMade(doc, made));
}

// The molecule as worked out written into `doc` (drawAnew's change; an animation's last step, its places already so)
export function putMade(doc, made) {
  const kept = new Set(made.atoms);
  // the atoms gone (into a label, or hydrogens left out): as Delete takes them, with what was on them (a
  // text anchored there to another atom of the molecule, an orbital, a curved arrow from them)
  deleteObjects(doc, made.removed.filter((atom) => doc.atoms.has(atom)));
  // the bonds in the molecule as worked out; its bonds to anything else (a One compound link) as they were
  for (const [bid, bond] of doc.bonds) if (kept.has(bond.a) && kept.has(bond.b)) doc.bonds.delete(bid);
  for (const atom of made.atoms) doc.atoms.set(atom, structuredClone(made.doc.atoms.get(atom)));
  for (const bond of made.doc.bonds.values()) if (kept.has(bond.a) && kept.has(bond.b)) doc.bonds.set(bond.id, structuredClone(bond));
  doc.nextId = Math.max(doc.nextId, made.doc.nextId);
  // (a curved arrow on a bond the new drawing hasn't: gone, not pointing at nothing)
  dropLooseCurves(doc);
  // (drawn anew as a projection: no longer a view from 3D, its depth (and its mist) gone; a sawhorse is one, its own)
  for (const id of made.atoms) if (doc.atoms.has(id)) delete doc.atoms.get(id).seenLength; // (drawn anew)
  // (a sawhorse projection only as the sawhorse tool draws it: drawn otherwise, no longer marked as one)
  if (!made.sawhorse) for (const bond of doc.bonds.values()) if (kept.has(bond.a) && kept.has(bond.b)) delete bond.sawhorse;
  if (!made.sawhorse) {
    for (const id of made.atoms) if (doc.atoms.has(id)) delete doc.atoms.get(id).z;
    for (const bond of doc.bonds.values()) if (kept.has(bond.a) && kept.has(bond.b)) delete bond.z;
  }
}

// A tool that draws the molecule clicked anew: `convert` (chem/chains.js), `note` above its see-through preview,
// `done` said when drawn, `refused` what is said for each error, `first` a click that does something else
// (the Fischer tool's on a chain of crossings: true if it did)
// `example`: what a click on the empty canvas puts there (placeExample; convert: then drawn by the tool)
function redrawingTool({ convert, note, done, refused, first = null, hovered = null, example = null }) {
  return {
    cursor: 'pointer',
    hover(ed, point, hit) {
      const own = hovered?.(ed, hit) ?? null;
      const id = atomOf(ed, hit);
      ed.tool.pointed = own || id == null ? null : `${id}|${ed.docVersion}`;
      ed.preview = own;
      if (!own && id != null && ed.doc.atoms.has(id)) {
        const pointed = ed.tool.pointed;
        drawnOf(ed, id, convert).then((made) => {
          if (ed.tool.pointed !== pointed || made.error) return;
          ed.preview = ghost(ed, made, note(made));
          ed.emit();
        }, () => {});
      }
      ed.emit();
    },
    click(ed, g) {
      if (first?.(ed, g)) return;
      let id = atomOf(ed, g.hit);
      if (id == null || !ed.doc.atoms.has(id)) {
        const placed = !g.hit && example ? placeExample(ed, example, g.start) : null;
        if (placed === null) ed.say(refused.nothing());
        if (!placed || !example.convert) return;
        id = placed.find((x) => ed.doc.atoms.has(x));
      }
      // drawn anew once worked out (RDKit may still be loading); not if the drawing has changed meanwhile
      const version = ed.docVersion;
      drawnOf(ed, id, convert).then((made) => {
        if (ed.docVersion !== version) return;
        if (made.error) {
          const said = (refused[made.error] ?? refused.failed)(made);
          if (said) ed.say(said);
          return;
        }
        drawAnew(ed, made);
        // (refused, a part switched off or an atom locked: that said, not this)
        if (!ed.lastRefused) ed.say(done(made));
      }, () => ed.say(refused.rdkit()));
    },
  };
}

const short = () => t('This molecule has no chain to draw.');

export const fischerTool = redrawingTool({
  convert: toFischer,
  example: { make: () => fischerDoc({ top: 'CH3', rows: [['H', 'H']], bottom: 'CH3' }), said: () => t('An example: click a molecule of yours to draw it this way.') },
  note: () => t('click: drawn as a Fischer projection'),
  done: (made) => t('Drawn as a Fischer projection: {n} centres, the horizontal bonds towards you, the vertical ones away.', { n: made.centres.length }),
  refused: {
    nothing: () => t('No crossings and no wedges here: draw the stereocentres with wedges and click, the Fischer projection is drawn; or draw the crossings yourself and click them.'),
    none: () => t('No crossings and no wedges here: draw the stereocentres with wedges and click, the Fischer projection is drawn; or draw the crossings yourself and click them.'),
    achiral: () => t('This molecule has no stereocentre: its Fischer projection would show nothing a drawing doesn\'t.'),
    open: ({ n }) => t('{n} stereocentres have no wedge: a Fischer projection would give each a side. Draw their wedges first.', { n }),
    ring: () => t('A Fischer projection is of an open chain: the main chain of this molecule is a ring.'),
    shape: () => t('This chain can\'t be drawn as a Fischer projection: it has a double bond in it, or a carbon with more than two groups.'),
    stereo: () => t('Its Fischer projection would not be the same stereoisomer, so it isn\'t drawn.'),
    short,
    changed: () => '',
    failed: () => t('The Fischer projection could not be worked out.'),
    rdkit: () => t('RDKit could not be loaded: it keeps the R/S when a molecule is drawn another way.'),
  },
  hovered: lit,
  // a chain of crossings: read as a Fischer projection; one read as one already (the tool's own result clicked
  // again, as with every projection tool): drawn flat with wedges, its main chain a zigzag, the same stereoisomer
  first(ed, g) {
    const spine = g.hit ? fischerSpine(ed.doc, g.hit) : null;
    if (!spine) return false;
    if (spine.sideways) ed.say(t('This chain lies on its side: a Fischer projection stands upright, its chain vertical. Turn it first.'));
    else if (spine.read) {
      const version = ed.docVersion;
      getRDKit().then((RDKit) => toZigzag(RDKit, ed.doc, spine.centres[0])).then((made) => {
        if (ed.docVersion !== version) return;
        if (made.error) ed.say(FLAT_REFUSED(made));
        else {
          drawAnew(ed, made);
          if (!ed.lastRefused) ed.say(t('Drawn flat with wedges again.'));
        }
      }, () => ed.say(t('It could not be drawn flat again: Redraw draws it flat.')));
    } else {
      const { changed } = ed.change((doc) => readAsFischer(doc, spine.centres, true));
      if (!ed.lastRefused) ed.say(t('Read as a Fischer projection: {n} centres, the horizontal bonds towards you, the vertical ones away.', { n: changed }));
    }
    ed.preview = lit(ed, g.hit);
    ed.emit();
    return true;
  },
});

export const zigzagTool = redrawingTool({
  convert: toZigzag,
  example: { make: () => newmanDoc(['CH3', 'H', 'H'], ['CH3', 'H', 'H'], 180), convert: true },
  // (a main chain that is a ring: that ring drawn flat with wedges, toZigzag)
  note: (made) => (made?.flat ? t('click: a flat ring with wedges') : t('click: its main chain drawn as a zigzag')),
  done: (made) => (made.flat ? t('Drawn as a flat ring with wedges: what was up a wedge, what was down a hashed wedge.') : t('Its main chain drawn as a zigzag, C1 on the left.')),
  refused: {
    nothing: () => t('Click a molecule: its main chain is drawn as a zigzag, a ring as a flat ring with wedges.'),
    ring: () => t('A zigzag is of an open chain: the main chain of this molecule is a ring.'),
    shape: () => t('This chain can\'t be drawn as a zigzag: a carbon in it has more than two groups.'),
    stereo: () => t('Its zigzag would not be the same stereoisomer (a Z double bond in its chain, say), so it isn\'t drawn.'),
    short,
    changed: () => '',
    failed: () => t('The zigzag could not be worked out.'),
    rdkit: () => t('RDKit could not be loaded: it keeps the R/S when a molecule is drawn another way.'),
  },
});

// The Newman projection tool. Clicked on a single bond: the molecule drawn as its Newman projection along it, the
// end nearer the click in front, staggered with the largest groups anti (chem/toNewman.js); pointed at, the
// projection see-through, the bond lit. The panel then turns the back carbon.
const NEWMAN_REFUSED = {
  nothing: () => t('Click a single bond: the molecule is drawn as its Newman projection along it, the end nearer the click in front.'),
  bond: () => t('A Newman projection looks along a single bond between two atoms with three groups each: not along a double bond, nor next to one.'),
  ring: () => t('This bond is in a ring that isn\'t drawn as a chair: make it a chair first (Ring flip on the ring), then look along its bond.'),
  fused: () => t('This ring is fused to another: a Newman projection along it can\'t be drawn.'),
  spiro: () => t('This ring shares one atom with another ring (a spiro ring): a Newman projection along it can\'t be drawn.'),
  ringEnd: () => t('One end of this bond is in a ring: its ring can\'t be put round a Newman projection. Choose a bond outside the ring.'),
  already: () => t('This bond is seen end on already: the panel turns its back carbon.'),
  open: ({ n }) => t('{n} stereocentres have no wedge: a Newman projection would give each a side. Draw their wedges first.', { n }),
  stereo: () => t('Its Newman projection would not be the same stereoisomer, so it isn\'t drawn.'),
  changed: () => '',
  failed: () => t('The Newman projection could not be worked out.'),
  rdkit: () => t('RDKit could not be loaded: it keeps the R/S when a molecule is drawn another way.'),
};

// The bond under the pointer and its end nearer the pointer (the one in front)
function lookingAlong(ed, point, hit) {
  // (a Newman projection's middle, where its two carbons are one over the other: the bond seen end on, the front one
  // in front)
  if (hit?.kind === 'atom') {
    const bond = [...ed.doc.bonds.values()].find((b) => (b.a === hit.id || b.b === hit.id) && isEndOn(ed.doc, b));
    return bond ? { bond: bond.id, front: bond.a } : null;
  }
  if (hit?.kind !== 'bond') return null;
  const bond = ed.doc.bonds.get(hit.id);
  if (!bond) return null;
  const [a, b] = [ed.doc.atoms.get(bond.a), ed.doc.atoms.get(bond.b)];
  const near = Math.hypot(point[0] - a.x, point[1] - a.y) <= Math.hypot(point[0] - b.x, point[1] - b.y) ? bond.a : bond.b;
  return { bond: bond.id, front: near };
}

// The Newman projection along `along`, once worked out (RDKit), for this drawing as it is now
// A tool that draws the molecule anew looking along the bond clicked (the end nearer the click in front): `convert`
// (RDKit, doc, bond, front), `note` above its see-through preview, `done` said when drawn, `refused` what is said for
// each error. The Newman projection and the sawhorse.
// Clicked on its own result again (the bond seen along: `own`), a projection tool draws the molecule flat with wedges,
// its main chain a zigzag (toZigzag), as the Haworth tool draws its own flat again; another bond of it: the projection
// along that one.
function alongBondTool({ name, convert: project, own, note, done, refused, example = null }) {
  const convert = async (RDKit, doc, bond, front) => {
    if (own(doc, doc.bonds.get(bond))) return Object.assign(await toZigzag(RDKit, doc, front), { flat: true });
    // (another bond of a molecule that is a projection already, along one of its bonds: by way of it drawn flat, as
    // a projection is read back and drawn again along another bond only from a plain drawing)
    const molecule = new Set(moleculeAt(doc, front));
    const projected = [...doc.bonds.values()].some((b) => molecule.has(b.a) && (isEndOn(doc, b) || sawhorseOf(doc, b)));
    if (projected) {
      const flat = await toZigzag(RDKit, doc, front);
      if (!flat.error) {
        const made = await project(RDKit, flat.doc, bond, front);
        return made.error ? made : { ...made, removed: [...new Set([...(flat.removed ?? []), ...(made.removed ?? [])])] };
      }
    }
    return project(RDKit, doc, bond, front);
  };
  const madeOf = (ed, along) => {
    const key = `${name}|${along.bond}|${along.front}|${ed.docVersion}`;
    if (ed.tool.made?.key !== key) {
      const doc = ed.doc;
      const version = ed.docVersion;
      ed.tool.made = { key, made: getRDKit().then(async (RDKit) => {
        if (ed.docVersion !== version) return { error: 'changed' };
        try {
          return await convert(RDKit, doc, along.bond, along.front);
        } catch (error) {
          console.error(`[${name}]`, error);
          return { error: 'failed' };
        }
      }) };
    }
    return ed.tool.made.made;
  };
  return {
    cursor: 'pointer',
    hover(ed, point, hit) {
      const along = lookingAlong(ed, point, hit);
      ed.tool.pointed = along ? `${along.bond}|${along.front}|${ed.docVersion}` : null;
      ed.preview = null;
      if (along) {
        const pointed = ed.tool.pointed;
        madeOf(ed, along).then((made) => {
          if (ed.tool.pointed !== pointed || made.error) return;
          ed.preview = ghost(ed, made, made.flat ? t('click: drawn flat with wedges') : note(made));
          ed.emit();
        }, () => {});
      }
      ed.emit();
    },
    click(ed, g) {
      let along = lookingAlong(ed, g.start, g.hit);
      if (!along) {
        const put = !g.hit && example ? placeExample(ed, example, g.start) : null;
        if (put === null) ed.say(refused.nothing());
        if (!put || !example.convert) return;
        const placed = new Set(put);
        // (the example's bond seen end on: along it)
        const bond = [...ed.doc.bonds.values()].find((b) => placed.has(b.a) && placed.has(b.b) && isEndOn(ed.doc, b));
        if (!bond) return;
        along = { bond: bond.id, front: bond.a };
      }
      const version = ed.docVersion;
      madeOf(ed, along).then((made) => {
        if (ed.docVersion !== version) return;
        if (made.error) {
          const said = own(ed.doc, ed.doc.bonds.get(along.bond)) ? FLAT_REFUSED(made) : (refused[made.error] ?? refused.failed)(made);
          if (said) ed.say(said);
          return;
        }
        drawAnew(ed, made);
        if (!ed.lastRefused) ed.say(made.flat ? t('Drawn flat with wedges again.') : done(made));
      }, () => ed.say(refused.rdkit()));
    },
  };
}

// (a projection drawn flat again: a chain as a zigzag, a ring of five or six as a flat ring; another ring by Redraw)
const FLAT_REFUSED = (made) => (made.error === 'ring' ? t('Only a chain or a ring of five or six is drawn flat again here: Redraw draws this ring flat.') : t('It could not be drawn flat again: Redraw draws it flat.'));

export const newmanTool = alongBondTool({
  name: 'newman',
  example: { make: () => newmanDoc(['CH3', 'H', 'H'], ['CH3', 'H', 'H'], 180), said: () => t('An example: click a molecule of yours to draw it this way.') },
  convert: toNewman,
  own: (doc, bond) => Boolean(bond && isEndOn(doc, bond)),
  note: () => t('click: its Newman projection, this end in front'),
  done: (made) => (made.ring ? t('The ring seen along this bond and the one parallel to it: each group axial or equatorial as in the chair; Ring flip flips it.')
    : t('Drawn as its Newman projection, staggered, the largest groups anti: the panel turns the back carbon.')),
  refused: NEWMAN_REFUSED,
});

// The sawhorse tool: the bond clicked seen from above and to the side, the nearer end in front (chem/toSawhorse.js)
export const sawhorseTool = alongBondTool({
  name: 'sawhorse',
  example: { make: () => newmanDoc(['CH3', 'H', 'H'], ['CH3', 'H', 'H'], 180), convert: true },
  convert: toSawhorse,
  own: (doc, bond) => Boolean(sawhorseOf(doc, bond)),
  note: () => t('click: its sawhorse projection, this end in front'),
  done: () => t('Drawn as its sawhorse projection: this end in front, staggered, the largest groups anti.'),
  refused: {
    ...NEWMAN_REFUSED,
    nothing: () => t('Click a single bond: the molecule is drawn as its sawhorse projection along it, the end nearer the click in front.'),
    bond: () => t('A sawhorse projection looks along a single bond between two atoms with three groups each: not along a double bond, nor next to one.'),
    ring: () => t('This bond is in a ring: a sawhorse projection is of a bond outside rings.'),
    stereo: () => t('Its sawhorse projection would not be the same stereoisomer, so it isn\'t drawn.'),
    failed: () => t('The sawhorse projection could not be worked out.'),
    rdkit: () => t('RDKit could not be loaded: it keeps the R/S when a molecule is drawn another way.'),
  },
});

// The Haworth projection tool. Clicked on a ring of five or six (a flat one with wedges, a chair, a ring seen in a
// Newman projection): drawn as its Haworth projection, a ring O at the back right, each group up or down
// (chem/toHaworth.js); clicked on a Haworth projection: a flat ring with wedges again. Pointed at, the result see-through.
export const haworthTool = redrawingTool({
  convert: toHaworth,
  example: { make: () => haworthDoc({ ring: 'cyclohexane' }), said: () => t('An example: click a molecule of yours to draw it this way.') },
  note: (made) => (made?.flat ? t('click: a flat ring with wedges') : t('click: its Haworth projection')),
  done: (made) => (made.flat ? t('Drawn as a flat ring with wedges: what was up a wedge, what was down a hashed wedge.')
    : t('Drawn as its Haworth projection: each group up or down, the ring O at the back right. Click it again: a flat ring with wedges.')),
  refused: {
    nothing: () => t('Click a ring: it is drawn as its Haworth projection; click a Haworth projection: a flat ring with wedges.'),
    noRing: () => t('A Haworth projection is of a ring of five or six atoms: this molecule has none.'),
    double: () => t('A Haworth projection is of a ring of single bonds: this ring has a double bond in it or on it.'),
    fused: () => t('This ring is fused to another: a Haworth projection of it can\'t be drawn.'),
    crowded: () => t('A ring atom here has more than two groups: a Haworth projection has room for one up and one down.'),
    open: ({ n }) => t('{n} stereocentres have no wedge: a Haworth projection would give each a side. Draw their wedges first.', { n }),
    stereo: () => t('Its Haworth projection would not be the same stereoisomer, so it isn\'t drawn.'),
    unclear: () => t('Drawn this way, this molecule would have bonds crossing or atoms on top of each other, so it isn\'t drawn.'),
    changed: () => '',
    failed: () => t('The Haworth projection could not be worked out.'),
    rdkit: () => t('RDKit could not be loaded: it keeps the R/S when a molecule is drawn another way.'),
  },
});
