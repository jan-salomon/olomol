// The select tool: click, Shift+click, a box or a lasso; moving, rotating, snapping texts and molecules onto anchors and arrows.
// (Part of the drawing tools: src/editor/tools.js puts them together.)
import { arcToOtherSide, bracketsOfMolecule, dropLooseCurves, forEachPoint, kindOf, mapBracket, mapText, orbitalAngle, setOrbitalAngle } from '../../model/doc.js';
import { fragments } from '../../model/graph.js';
import { anchorTargets, arrowFrame, arrowTargets, arrowVariants, layoutText, moleculeBox, putOnAnchor, putOnArrow } from '../../render/scene.js';
import { forkGeometry, isJunction, stemArrow, symmetricTail } from '../../render/fork.js';
import { atomNear, joinAtom, mergeLanded } from '../build.js';
import { groupChain, groupIds, groupToPick } from '../grouping.js';
import { idsInPolygon, idsInRect } from '../hit.js';
import { DEGREE, dragAngle, rectOf } from './shared.js';
import { snapReach, symmetricPreview } from './arrows.js';
import { turnOrbital } from './orbitals.js';
import { plusGapTargets } from '../../arrange/plusSides.js';

// --- select: click, shift-click, drag a box (or a lasso), move, rotate ---

// The rotation handle above the selection, in model coordinates, or null.
export function rotationHandle(ed) {
  const box = selectionBox(ed);
  if (!box || ed.movingIds().length < 2) return null;
  return { point: [(box.x1 + box.x2) / 2, box.y1 - 0.9], centre: [(box.x1 + box.x2) / 2, (box.y1 + box.y2) / 2], box };
}

export function selectionBox(ed) {
  const points = [];
  forEachPoint(ed.doc, ed.movingIds(), (object, [kx, ky]) => points.push([object[kx], object[ky]]));
  for (const id of ed.selected('texts')) {
    const t = ed.scene.texts.get(id);
    if (t) points.push([t.box.x1, t.box.y1], [t.box.x2, t.box.y2]);
  }
  // (a 3D model all of it, its balls, not its middle)
  for (const id of ed.selected('models')) {
    const box = ed.scene.models?.get(id)?.box;
    if (box) points.push([box.x1, box.y1], [box.x2, box.y2]);
  }
  if (!points.length) return null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x1: Math.min(...xs) - 0.3, y1: Math.min(...ys) - 0.3, x2: Math.max(...xs) + 0.3, y2: Math.max(...ys) + 0.3 };
}

// The boxes round all groups, as drawn (labels and texts included): Map group → { x1, y1, x2, y2, depth }, a group
// round others wider by a step for each level inside it, so that nested ones show as boxes in boxes. Worked out
// once for each drawing of the scene.
const boxesByScene = new WeakMap();
export function groupBoxes(ed) {
  const { scene, doc } = ed;
  if (!doc.groups?.size) return new Map();
  if (boxesByScene.has(scene)) return boxesByScene.get(scene);
  const height = (id, seen = new Set()) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    const inner = (doc.groups.get(id)?.members ?? []).filter((one) => doc.groups.has(one));
    return inner.length ? 1 + Math.max(...inner.map((one) => height(one, seen))) : 0;
  };
  const boxes = new Map();
  for (const id of doc.groups.keys()) {
    const points = [];
    const ids = idsOfGroup(ed, id);
    forEachPoint(doc, ids, (object, [kx, ky]) => points.push([object[kx], object[ky]]));
    for (const one of ids) {
      const text = scene.texts.get(one);
      if (text) points.push([text.box.x1, text.box.y1], [text.box.x2, text.box.y2]);
      const model = scene.models?.get(one)?.box;
      if (model) points.push([model.x1, model.y1], [model.x2, model.y2]);
      // (an atom's label as drawn: CH3 reaches beyond its atom)
      const atom = scene.atoms.get(one);
      for (const box of atom?.label?.boxes ?? []) points.push([atom.pos[0] + box.x1, atom.pos[1] + box.y1], [atom.pos[0] + box.x2, atom.pos[1] + box.y2]);
    }
    if (!points.length) continue;
    const depth = height(id);
    const room = 0.3 + 0.25 * depth;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    boxes.set(id, { x1: Math.min(...xs) - room, y1: Math.min(...ys) - room, x2: Math.max(...xs) + room, y2: Math.max(...ys) + room, depth });
  }
  boxesByScene.set(scene, boxes);
  return boxes;
}

// What a box (or lasso) being dragged takes: what lies in it; with Ctrl, the whole of the outermost group of
// each thing it takes (a group touched is a group taken). Shown while dragging, selected when let go.
function takenBy(ed, g) {
  const ids = g.mode === 'box' ? idsInRect(ed.scene, rectOf(g.start, g.point)) : idsInPolygon(ed.scene, g.path);
  if (!g.ctrl || !ed.doc.groups?.size) return ids;
  const outer = new Set(ids.map((id) => groupChain(ed.doc, id).at(-1)).filter((group) => group !== undefined));
  return [...new Set([...ids, ...[...outer].flatMap((group) => idsOfGroup(ed, group))])];
}

// A group selected, all of it, as Ctrl+click selects it (the panel's and the right-click menu's buttons)
export function selectGroup(ed, group) {
  ed.select(idsOfGroup(ed, group));
  ed.groupPick = group;
}

// The innermost group of something selected (the first that is in one), for "Select its group"; null: none
export function groupOfSelection(ed) {
  if (!ed.doc.groups?.size) return null;
  for (const id of ed.selection) {
    const [group] = groupChain(ed.doc, id);
    if (group !== undefined) return group;
  }
  return null;
}

// The group a Ctrl+click on object `id` would pick (null: none), and the group that is what is selected now
// (picked by Ctrl+click or made by Ctrl+G; null: the selection is not a group)
export const groupUnder = (ed, id) => groupToPick(ed, id, (one) => idsOfGroup(ed, one));
export function selectedGroup(ed) {
  const group = ed.groupPick;
  if (group == null || !ed.doc.groups?.has(group)) return null;
  const ids = idsOfGroup(ed, group);
  return ids.length === ed.selection.size && ids.every((one) => ed.selection.has(one)) ? group : null;
}

// A drag of whole molecules, none of their atoms to join another: the canvas slides their drawing as it
// was at the start ({ scene, keys (their layers in it), dx, dy }), not drawing them again at every step,
// which a large drawing can't keep up with (Canvas.jsx checks they are where the slide puts them)
function slideOf(ed, g) {
  if (g.landing.length) return null;
  const moving = new Set(g.ids);
  const { scene } = ed;
  const keys = new Set();
  for (const members of scene.frags) {
    const n = members.reduce((sum, id) => sum + moving.has(id), 0);
    if (n && n < members.length) return null; // (part of a molecule: its bonds to the rest stretch)
    if (n) keys.add(`m${members[0]}`);
  }
  return keys.size ? { scene, keys, dx: 0, dy: 0 } : null;
}

// The ends of the selected reaction arrows, for dragging: [{ id, end: 1 | 2, point }].
export function arrowHandles(ed) {
  const arcHandles = (id, entries) => entries.map((entry) => ed.scene.arrowArcs.get(`${id}|${entry.side}-${entry.way}`)).filter(Boolean)
    .map((arc) => ({ id, end: arc.key, arc: arc.key, point: arc.free, reachTo: Math.abs(arc.meetAt) }));
  const selected = new Set(ed.selected('arrows'));
  return [...ed.doc.arrows.values()].flatMap((a) => {
    // a selected arrow: its ends, and the free ends of its side arcs (dragged: how far the arc reaches);
    // a selected side arc: its free end
    // (and its middle: dragged off the line, the arrow bent along an arc; back onto it, straight again)
    if (selected.has(a.id)) {
      const ends = [{ id: a.id, end: 1, point: [a.x1, a.y1] }, { id: a.id, end: 2, point: [a.x2, a.y2] },
        ...(a.branches ?? []).map((point, k) => ({ id: a.id, end: 'branch', branch: k, point })),
        // (a forked one's fork: dragged, where it forks set by hand)
        ...(a.branches?.length ? [{ id: a.id, end: 'fork', point: forkGeometry(a).fork }] : []),
        // (a merging one's other tails, and where they join)
        ...(a.tails ?? []).map((point, k) => ({ id: a.id, end: 'tail', branch: k, point })),
        ...(a.tails?.length ? [{ id: a.id, end: 'join', point: forkGeometry(a).join }] : [])];
      // (a forked or merging arrow isn't bent: its branches and tails curve as they need)
      const middle = a.kind === 'dipole' || isJunction(a) ? [] : [{ id: a.id, end: 'bend', point: arrowFrame(a).mid }];
      return [...ends, ...middle, ...arcHandles(a.id, a.sides ?? [])];
    }
    return arcHandles(a.id, (a.sides ?? []).filter((entry) => ed.selection.has(entry.id)));
  });
}

export const select = {
  cursor: 'default',
  down(ed, g) {
    // the end of a selected reaction arrow: drag it to make the arrow longer, shorter or turn it
    const end = arrowHandles(ed).find((h) => Math.hypot(g.start[0] - h.point[0], g.start[1] - h.point[1]) < ed.fingerReach(0.25));
    if (end) {
      g.mode = 'arrowEnd';
      g.end = end;
      return;
    }
    const handle = rotationHandle(ed);
    if (handle && Math.hypot(g.start[0] - handle.point[0], g.start[1] - handle.point[1]) < ed.fingerReach(0.3)) {
      g.mode = 'rotate';
      g.centre = handle.centre;
      return;
    }
    if (g.ctrl && g.hit && groupChain(ed.doc, g.hit.id).length) {
      // Ctrl on something grouped: its innermost group picked on the press (so that a drag moves it), unless it
      // is selected already (then a drag moves what is selected; a click picks the group round it: click)
      g.mode = 'move';
      g.grouped = true;
      g.wasSelected = ed.selection.has(g.hit.id);
      if (!g.wasSelected) pickGroup(ed, g.hit, g.shift);
      return;
    }
    if (g.hit?.kind === 'curve') {
      // dragging a curved arrow bends it: the way of drawing it that passes nearest the pointer
      g.mode = 'bend';
      if (!g.shift) ed.select([g.hit.id]);
      g.variants = arrowVariants(ed.scene, g.hit.id);
      return;
    }
    if (g.hit?.kind === 'fill') {
      // a filled ring: the fill selected (its colour and pattern in the panel), unless its ring already is (part of
      // a selected molecule); dragged, its ring moves
      g.mode = 'move';
      const ring = ringOfFill(ed.doc, g.hit.id);
      if (!ed.selection.has(g.hit.id) && !ring.every((id) => ed.selection.has(id))) ed.select([g.hit.id], { add: g.shift });
      g.fill = g.hit.id;
      g.ring = ring;
      g.hit = { ...g.hit, id: ring[0] };
      return;
    }
    if (g.hit?.kind === 'orbital') {
      // an orbital's lobe: selected; dragged, the orbital turns on its atom
      g.mode = 'orbit';
      // (with Shift the click adds or takes it out, as an atom: not the press as well)
      if (!g.shift && !ed.selection.has(g.hit.id)) ed.select([g.hit.id]);
      return;
    }
    if (g.hit?.arcId != null) {
      // a reaction arrow's side arc: only it selected (Delete takes it off, what is at its end stays)
      g.mode = 'arc';
      ed.select([g.hit.arcId], { add: g.shift });
      return;
    }
    if (g.hit) {
      g.mode = 'move';
      if (!ed.selection.has(g.hit.id) && !g.shift) ed.select([g.hit.id]);
      return;
    }
    g.mode = ed.tool.lasso ? 'lasso' : 'box';
    g.path = [g.start];
  },
  drag(ed, g) {
    // a selected arrow's middle: dragged across it, the arrow bent; dragged along it, or with more than the arrow
    // selected, everything selected moved, as a drag on an arrow always did (the middle is where one takes an arrow)
    if (g.mode === 'arrowEnd' && g.end.end === 'bend' && !g.started) {
      const arrow = ed.doc.arrows.get(g.end.id);
      const [ax, ay] = [arrow.x2 - arrow.x1, arrow.y2 - arrow.y1];
      const [dx, dy] = [g.point[0] - g.start[0], g.point[1] - g.start[1]];
      const others = [...ed.selection].some((id) => id !== arrow.id);
      if (others || Math.abs(dx * ax + dy * ay) >= Math.abs(dx * ay - dy * ax)) {
        g.mode = 'move';
        g.hit = { kind: 'arrow', id: arrow.id };
      }
    }
    if (g.mode === 'arrowEnd') {
      if (!g.started) {
        ed.checkpoint();
        g.started = true;
      }
      const arrow = ed.doc.arrows.get(g.end.id);
      if (g.end.arc) {
        // a side arc's free end: as far along the arrow as the pointer is (its curve kept); across
        // the arrow, to the other side (what stands at its end with it)
        g.entry ??= (arrow.sides ?? []).find((e) => `${arrow.id}|${e.side}-${e.way}` === g.end.arc);
        const entry = g.entry;
        if (!entry) return;
        const frame = arrowFrame(arrow);
        const shaft = isJunction(arrow) ? stemArrow(arrow) : arrow; // (a forked or merging arrow's arcs on its stem)
        const length = Math.hypot(shaft.x2 - shaft.x1, shaft.y2 - shaft.y1) || 1;
        const u = [(shaft.x2 - shaft.x1) / length, (shaft.y2 - shaft.y1) / length];
        const [dx, dy] = [g.point[0] - frame.mid[0], g.point[1] - frame.mid[1]];
        const side = dx * frame.n[0] + dy * frame.n[1] >= 0 ? 'above' : 'below';
        if (side !== entry.side) arcToOtherSide(ed.doc, arrow, entry);
        // (where it meets the arrow, from the middle: as the scene last drew it)
        const drawn = ed.scene.arrowArcs.get(`${arrow.id}|${entry.side}-${entry.way}`);
        const offset = drawn?.id === entry.id ? Math.abs(drawn.meetAt) - entry.reach : 0;
        entry.reach = Math.round(snapReach(arrow.sides, entry, Math.min(5, Math.max(0.6, Math.abs(dx * u[0] + dy * u[1]) - offset))) * 100) / 100;
        delete arrow.lengthByHand; // (as long as its arcs need again)
        ed.touched();
        return;
      }
      // its middle: the arrow bent so that it passes the pointer (its ends stay); near the straight line (as near as a
      // place snaps to on the screen, or a few hundredths of its length): straight, so that it is easy to straighten
      if (g.end.end === 'bend') {
        const length = Math.hypot(arrow.x2 - arrow.x1, arrow.y2 - arrow.y1) || 1;
        const n = [-(arrow.y2 - arrow.y1) / length, (arrow.x2 - arrow.x1) / length];
        const off = (g.point[0] - (arrow.x1 + arrow.x2) / 2) * n[0] + (g.point[1] - (arrow.y1 + arrow.y2) / 2) * n[1];
        const bend = Math.max(-0.5, Math.min(0.5, off / length));
        if (Math.abs(off) * ed.view.scale < SNAP_PIXELS / 2 || Math.abs(bend) < 0.03) delete arrow.bend;
        else arrow.bend = Math.round(bend * 1000) / 1000;
        ed.touched();
        return;
      }
      // a forked or merging arrow's ends (any of its tails, any of its heads): where the pointer is, the Y shaped again
      // round them
      if (isJunction(arrow)) {
        if (g.end.end === 'fork' || g.end.end === 'join') {
          // (where it forks, or where its tails join: where the pointer is, its stem level or upright from its tail
          // (head) when nearly so; back near where olomol puts it, there again, not set)
          const key = g.end.end;
          const from = key === 'fork' ? [arrow.x1, arrow.y1] : [arrow.x2, arrow.y2];
          let point = [...g.point];
          const [dx, dy] = [point[0] - from[0], point[1] - from[1]];
          const reach = SNAP_PIXELS / 2 / ed.view.scale;
          if (Math.abs(dy) < reach && Math.abs(dx) > reach) point = [point[0], from[1]];
          else if (Math.abs(dx) < reach && Math.abs(dy) > reach) point = [from[0], point[1]];
          const auto = forkGeometry({ ...arrow, [key]: undefined })[key];
          if (Math.hypot(point[0] - auto[0], point[1] - auto[1]) < reach) delete arrow[key];
          else arrow[key] = point;
          ed.touched();
          return;
        }
        // (a head: where it makes the Y symmetric, the other head's mirror image, when it comes near; a tail of a
        // two-tailed one, the other tail's; Shift: freely)
        let point = [...g.point];
        const free = g.shift || ed.shiftHeld;
        if (g.end.end === 'tail' || (g.end.end === 1 && arrow.tails?.length)) {
          const mirror = free ? null : symmetricTail(arrow, g.end.end === 'tail' ? g.end.branch + 1 : 0, point, SNAP_PIXELS / ed.view.scale);
          if (mirror) {
            point = mirror.point;
            ed.preview = { kind: 'lines', faint: true, guide: true, lines: [mirror.line] };
          } else if (ed.preview?.guide) ed.preview = null;
        } else if (g.end.end !== 1 && arrow.branches?.length) {
          const k = g.end.end === 'branch' ? g.end.branch + 1 : 0;
          point = symmetricPreview(ed, arrow, k, point, free);
        }
        if (g.end.end === 'branch') arrow.branches[g.end.branch] = point;
        else if (g.end.end === 'tail') arrow.tails[g.end.branch] = point;
        else if (g.end.end === 1) [arrow.x1, arrow.y1] = point;
        else [arrow.x2, arrow.y2] = point;
        ed.touched();
        return;
      }
      // (made this long by hand: its own length now, and left so whatever its arcs need)
      delete arrow.ownLength;
      arrow.lengthByHand = true;
      const [fx, fy] = g.end.end === 1 ? [arrow.x2, arrow.y2] : [arrow.x1, arrow.y1]; // the other end stays
      let angle = Math.atan2(g.point[1] - fy, g.point[0] - fx);
      angle = dragAngle(ed, g, angle, 15);
      const length = Math.max(0.6, Math.hypot(g.point[0] - fx, g.point[1] - fy));
      const [x, y] = [fx + length * Math.cos(angle), fy + length * Math.sin(angle)];
      if (g.end.end === 1) [arrow.x1, arrow.y1] = [x, y];
      else [arrow.x2, arrow.y2] = [x, y];
      ed.touched();
    } else if (g.mode === 'orbit') {
      turnOrbital(ed, g, g.hit.id, g.hit.lobe);
    } else if (g.mode === 'bend') {
      const distance = (samples) => Math.min(...samples.map((p) => Math.hypot(p[0] - g.point[0], p[1] - g.point[1])));
      const nearest = g.variants.reduce((best, v) => (!best || distance(v.samples) < distance(best.samples) ? v : best), null);
      const curve = ed.doc.curves.get(g.hit.id);
      if (!nearest || !curve || (curve.variant ?? 0) === nearest.variant) return;
      if (!g.started) {
        ed.checkpoint();
        g.started = true;
      }
      curve.variant = nearest.variant;
      ed.touched();
    } else if (g.mode === 'move') {
      if (!g.started) {
        // (a fill dragged: its ring, as before the fill was selected)
        if (g.ring && !g.ring.every((id) => ed.selection.has(id))) ed.select(g.ring, { add: g.shift });
        if (!g.grouped && !ed.selection.has(g.hit.id)) ed.select([g.hit.id], { add: g.shift });
        ed.checkpoint();
        g.started = true;
        g.ids = ed.movingIds();
        g.original = [];
        forEachPoint(ed.doc, g.ids, (object, keys) => g.original.push([object, keys, object[keys[0]], object[keys[1]]]));
        // one or two atoms (an atom, a bond) join an atom they are dropped on
        const atoms = g.original.filter(([object]) => ed.doc.atoms.get(object.id) === object).map(([object]) => object);
        g.landing = atoms.length <= 2 ? atoms : [];
        // text dragged on its own comes off its anchor (a molecule's or an arrow's); let go near one, it snaps there
        Object.assign(g, takeOff(ed, g.ids, atoms.length));
        g.slide = slideOf(ed, g);
        g.guides = guidesOf(ed, g);
      }
      unpark(ed, g);
      let [dx, dy] = [g.point[0] - g.start[0], g.point[1] - g.start[1]];
      const moving = new Set(g.ids);
      for (const atom of g.landing) {
        const start = g.original.find(([object]) => object === atom);
        const target = atomNear(ed.doc, start[2] + dx, start[3] + dy, moving);
        if (target === undefined) continue;
        // snapped onto it: shown joined already
        [dx, dy] = [ed.doc.atoms.get(target).x - start[2], ed.doc.atoms.get(target).y - start[3]];
        g.parked = { atom, target, selected: ed.selection.has(atom.id) };
        break;
      }
      // (whole molecules: level with another molecule, or under one, when they come near; Shift or Alt: freely)
      const guideLines = g.guides && !g.parked && !g.shift && !g.alt && !ed.shiftHeld ? guide(ed, g.guides, (d) => { [dx, dy] = d; }, dx, dy) : [];
      for (const [object, [kx, ky], x, y] of g.original) [object[kx], object[ky]] = [x + dx, y + dy];
      // (bending a molecule: where its bonds to atoms that stay would be a bond long, at the molecule's angles; shown
      // faint, gone to on letting go; Alt: none)
      // (Shift held while dragging, or Alt where the desktop leaves it to the page: free, no target)
      g.bondTarget = !g.parked && !g.alt && !g.shift ? bondTarget(ed, g, moving, dx, dy) : null;
      if (g.bondTarget) ed.preview = { kind: 'lines', faint: true, bondSnap: true, lines: g.bondTarget.lines };
      else if (ed.preview?.bondSnap) ed.preview = null;
      if (g.slide) Object.assign(g.slide, { dx, dy });
      if (g.parked) park(ed, g.parked);
      // (a text dragged with Shift or Alt: no places shown, none taken; it stays where it is let go)
      if (g.texts.length === 1 && (g.shift || g.alt)) {
        g.snap = null;
        if (ed.preview?.kind === 'slots') ed.preview = null;
      } else if (g.texts.length === 1) snapText(ed, g, ed.doc.texts.get(g.texts[0]));
      else if (g.molecule && !g.parked) snapMolecule(ed, g);
      else g.snap = null;
      // (the guides it snapped to, where nothing else is shown: a place on an arrow first)
      if (guideLines.length && !g.snap && !g.bondTarget) ed.preview = { kind: 'lines', faint: true, guide: true, lines: guideLines };
      else if (ed.preview?.guide) ed.preview = null;
      ed.touched();
    } else if (g.mode === 'rotate') {
      if (!g.started) {
        ed.checkpoint();
        g.started = true;
        g.ids = ed.movingIds();
        g.original = [];
        forEachPoint(ed.doc, g.ids, (object, keys) => g.original.push([object, keys, object[keys[0]], object[keys[1]]]));
        const moving = new Set(g.ids);
        g.orbitals = [...ed.doc.orbitals.values()].filter((o) => moving.has(o.atom)).map((o) => [o, orbitalAngle(ed.doc, o)]);
        // (texts turn about their middles, upright; brackets drawn as boxes stay upright round what turns)
        g.texts = g.ids.filter((id) => ed.doc.texts.has(id) && ed.scene.texts.get(id)).map((id) => [ed.doc.texts.get(id), [ed.doc.texts.get(id).x, ed.doc.texts.get(id).y], { ...ed.scene.texts.get(id).box }]);
        g.boxes = g.ids.map((id) => ed.doc.brackets.get(id)).filter((b) => b && !b.atoms?.length).map((b) => [b, { x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 }]);
        // (3D models turn as they move round: about the line of sight, as much)
        g.models = g.ids.map((id) => ed.doc.models?.get(id)).filter(Boolean).map((m) => [m, m.rotation ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]]]);
      }
      const [cx, cy] = g.centre;
      let angle = Math.atan2(g.point[1] - cy, g.point[0] - cx) - Math.atan2(g.start[1] - cy, g.start[0] - cx);
      angle = dragAngle(ed, g, angle, 15);
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      for (const [object, [kx, ky], x, y] of g.original) {
        object[kx] = cx + (x - cx) * cos - (y - cy) * sin;
        object[ky] = cy + (x - cx) * sin + (y - cy) * cos;
      }
      for (const [orbital, before] of g.orbitals) setOrbitalAngle(ed.doc, orbital, before + angle);
      const turn = ([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos];
      for (const [text, at, box] of g.texts) mapText(text, at, box, turn);
      for (const [bracket, box] of g.boxes) mapBracket(bracket, box, turn);
      // (the page's y is down, a model's up: turned the other way round its z)
      const spin = [[cos, sin, 0], [-sin, cos, 0], [0, 0, 1]];
      for (const [model, before] of g.models) model.rotation = spin.map((row) => [0, 1, 2].map((j) => row[0] * before[0][j] + row[1] * before[1][j] + row[2] * before[2][j]));
      ed.preview = { kind: 'angle', centre: g.centre, text: `${Math.round(((angle / DEGREE) % 360 + 360) % 360)}°` };
      ed.touched();
    } else if (g.mode === 'box') {
      // (and what letting go would select, shown as it grows: `taking`)
      ed.preview = { kind: 'rect', ...rectOf(g.start, g.point), taking: takenBy(ed, g), adding: g.shift };
      ed.emit();
    } else if (g.mode === 'lasso') {
      g.path.push(g.point);
      ed.preview = { kind: 'lasso', points: g.path, taking: takenBy(ed, g), adding: g.shift };
      ed.emit();
    }
  },
  // Shift or Alt pressed or let go while dragging: the drag again, at once (a text's places hidden or shown)
  shift(ed, g) {
    if (g.moved && g.mode === 'move') select.drag(ed, g);
  },
  dragEnd(ed, g) {
    ed.preview = null;
    if (g.mode === 'move' && g.started) {
      // a molecule bent near a place where its bonds are a bond long at its angles: there
      if (g.bondTarget && !g.alt && !g.shift && !g.parked) {
        const [dx, dy] = g.bondTarget.move;
        for (const [object, [kx, ky], x, y] of g.original) [object[kx], object[ky]] = [x + dx, y + dy];
        if (g.slide) Object.assign(g.slide, { dx, dy });
      }
      // atoms dropped onto others join them (the one snapped on already is)
      const moved = ed.selectedAtoms();
      if (moved.length <= 2) mergeLanded(ed.doc, moved);
      if (g.parked) dropLooseCurves(ed.doc); // (an arrow on the bond between the two joined atoms: no bond left)
      // a text let go at an anchor, a molecule at an arrow: on it
      if (g.snap?.molecule) putOnArrow(ed.doc, g.snap, g.snap.molecule.map((id) => ed.doc.atoms.get(id)));
      else if (g.snap?.arrow != null) putOnArrow(ed.doc, g.snap, [ed.doc.texts.get(g.texts[0])]);
      else if (g.snap) putOnAnchor(ed.doc, g.snap, ed.doc.texts.get(g.texts[0]));
      ed.touched();
    } else if (g.mode === 'box' || g.mode === 'lasso') {
      ed.select(takenBy(ed, g), { add: g.shift });
    }
  },
  click(ed, g) {
    if (g.mode === 'rotate' || g.mode === 'arrowEnd' || g.mode === 'arc') return;
    if (g.grouped) {
      // Ctrl+click: the press picked the innermost group; on what was selected already, the group round it
      // (or, on a group just picked, the one round that)
      if (g.wasSelected) pickGroup(ed, g.hit, g.shift);
      return;
    }
    if (g.fill !== undefined) {
      // a filled ring clicked: the fill (a molecule selected already shrinks to it)
      if (!g.shift) ed.select([g.fill]);
      return;
    }
    // a third click, half a second after a double click at the same place: the group it is in (Ctrl+G; the innermost
    // round the molecule the double click took), else the reaction row (the browser sends no click for it, the drawing
    // having changed under the pointer)
    const double = ed.lastDouble;
    ed.lastDouble = null;
    // (a finger: further apart, a little later, as its double tap, Canvas.jsx DOUBLE_TAP)
    const finger = ed.pointerType === 'touch';
    if (g.hit && g.hit.kind !== 'text' && double && performance.now() - double.time < (finger ? 600 : 500)
      && Math.hypot(g.start[0] - double.point[0], g.start[1] - double.point[1]) * ed.view.scale < (finger ? 32 : 8)) {
      const [group] = groupChain(ed.doc, g.hit.id);
      if (group !== undefined) {
        if (g.shift) ed.select(idsOfGroup(ed, group), { add: true });
        else selectGroup(ed, group);
        return;
      }
      selectRow(ed, g.hit, { add: g.shift });
      return;
    }
    if (!g.hit) ed.clearSelection();
    else if (g.shift) {
      // (the same thing again at once is the second half of a Shift+double click, which adds the whole
      // molecule: not toggled back out, or the browser, seeing the drawing change, sends no double click)
      const now = performance.now();
      const again = ed.lastToggle?.id === g.hit.id && now - ed.lastToggle.time < 500;
      ed.lastToggle = { id: g.hit.id, time: now };
      if (!again) ed.toggleSelected(g.hit.id);
    } else ed.select([g.hit.id]);
  },
};

// What a move takes off the anchor or arrow it was placed on (else the place puts it back): a text moved on its
// own (no atoms moving with it: `atoms`, how many), from a molecule's anchor or an arrow, its sign in front too
// (− AlCl3: it came back on the next arrow); a whole molecule moved without its arrow. For a drag and the arrow
// keys alike. Returns { texts, molecule }.
export function takeOff(ed, ids, atoms) {
  const texts = atoms ? [] : ids.filter((id) => ed.doc.texts.has(id));
  for (const id of texts) {
    const text = ed.doc.texts.get(id);
    for (const key of ['anchor', 'slot', 'drop', 'arrow', 'order', 'arrowSign']) delete text[key];
  }
  const molecule = movedMolecule(ed, ids);
  for (const id of molecule ?? []) for (const key of ['arrow', 'arrowSlot', 'arrowSign', 'arrowOrder']) delete ed.doc.atoms.get(id)[key];
  return { texts, molecule };
}

// An atom dragged onto another, shown as joined to it while it is there (joinAtom: its bonds, curved arrows,
// texts, fills, orbitals moved to the other atom). `parked`: { atom, target }; how to undo it is kept in it for
// unpark.
function park(ed, parked) {
  parked.undo = joinAtom(ed.doc, parked.atom.id, parked.target);
}

// The parked atom back where it was dragged from (the pointer moved on).
function unpark(ed, g) {
  const parked = g.parked;
  if (!parked) return;
  parked.undo();
  if (parked.selected) ed.selection.add(parked.atom.id);
  g.parked = null;
}

// The atom of the molecule a hit is on (an atom, a bond's first atom, a
// filled ring's first atom), or null.
export function atomOfHit(doc, hit) {
  if (hit?.kind === 'atom') return hit.id;
  if (hit?.kind === 'bond') return doc.bonds.get(hit.id).a;
  if (hit?.kind === 'fill') return doc.fills.get(hit.id)?.atoms[0] ?? null;
  if (hit?.kind === 'orbital') return doc.orbitals.get(hit.id)?.atom ?? null;
  return null;
}

// A filled ring's atoms and bonds (what a drag on its fill moves).
function ringOfFill(doc, id) {
  const atoms = new Set(doc.fills.get(id)?.atoms ?? []);
  return [...atoms, ...[...doc.bonds.values()].filter((b) => atoms.has(b.a) && atoms.has(b.b) && b.kind !== 'link').map((b) => b.id)];
}

// While a text is dragged: the anchors of the molecules and arrows near it,
// and the one it would snap to (g.snap: { atom | arrow, slot, box }) if it
// is let go now.
const SNAP_REACH = 0.8;
function snapText(ed, g, text) {
  const box = layoutText(text).box;
  showTargets(ed, g, box, [...anchorTargets(ed.scene, text), ...arrowTargets(ed.scene, box, text.id)]);
}

// The near targets shown, the nearest within reach chosen. (On an arrow:
// the outermost place of each side shown; a place inside a stack, when
// chosen, as a line in the gap it goes into: a stack put in another order.)
function showTargets(ed, g, box, targets) {
  const [cx, cy] = [(box.x1 + box.x2) / 2, (box.y1 + box.y2) / 2];
  // (a place inside a stack is aimed at by its line)
  const point = (t) => (t.line ? [(t.line[0] + t.line[2]) / 2, (t.line[1] + t.line[3]) / 2] : [(t.box.x1 + t.box.x2) / 2, (t.box.y1 + t.box.y2) / 2]);
  const distance = (t) => Math.hypot(point(t)[0] - cx, point(t)[1] - cy);
  const near = targets.map((t) => ({ ...t, d: distance(t) })).filter((t) => t.d < 3);
  const best = near.reduce((b, t) => (!b || t.d < b.d ? t : b), null);
  g.snap = best && best.d < SNAP_REACH ? best : null;
  const shown = near.filter((t) => t.stack === undefined || t.index === t.stack.length);
  ed.preview = near.length ? { kind: 'slots', boxes: shown.map((t) => t.box), chosen: g.snap?.line ? null : g.snap?.box ?? null, line: g.snap?.line ?? null } : null;
}

// A text just typed (in `doc`, being changed) where a molecule's or an
// arrow's next place for text is goes there, as if dragged there: a name
// typed under a molecule is its name, so Align and the grid keep the two
// together. "Where": at least 40 % of the text within that place, give or
// take a line up and down and a little to the sides (typed without the
// places shown, it is rarely on the line); of several, the one with most.
const TYPED_REACH = [0.3, 0.6];
export function putTypedText(ed, doc, text) {
  const box = layoutText(text).box;
  const [rx, ry] = TYPED_REACH;
  const within = (b) => Math.max(0, Math.min(box.x2, b.x2 + rx) - Math.max(box.x1, b.x1 - rx)) * Math.max(0, Math.min(box.y2, b.y2 + ry) - Math.max(box.y1, b.y1 - ry))
    / ((box.x2 - box.x1) * (box.y2 - box.y1));
  const best = [...anchorTargets(ed.scene, text), ...arrowTargets(ed.scene, box, text.id)]
    .filter((target) => target.index === target.stack.length)
    .map((target) => ({ target, share: within(target.box) }))
    .reduce((b, c) => (c.share >= 0.4 && (!b || c.share > b.share) ? c : b), null);
  if (!best) return;
  if (best.target.arrow != null) putOnArrow(doc, best.target, [text]);
  else putOnAnchor(doc, best.target, text);
}

// The atoms of the one whole molecule being moved, if that is all that
// moves (with the texts on its anchors): it can go on an arrow.
function movedMolecule(ed, ids) {
  const moving = new Set(ids);
  if ([...moving].some((id) => ed.doc.arrows.has(id))) return null;
  const touched = fragments(ed.doc).filter((members) => members.some((id) => moving.has(id)));
  if (touched.length !== 1 || !touched[0].every((id) => moving.has(id))) return null;
  return touched[0];
}

// Moving whole molecules (every molecule the move touches all of it), reaction arrows or "+" signs: where the one taken
// (under the pointer) has its middle (a molecule's atoms', an arrow's, a sign's), and where every other one has its,
// for guides; or null
const GUIDE_PX = 9; // how near (on the screen) a molecule's middle comes to another's level or upright line to snap there
const middleOf = (doc, members) => {
  const xs = members.map((id) => doc.atoms.get(id).x);
  const ys = members.map((id) => doc.atoms.get(id).y);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
function guidesOf(ed, g) {
  const { doc } = ed;
  const moving = new Set(g.ids);
  const frags = fragments(doc);
  const touched = frags.filter((members) => members.some((id) => moving.has(id)));
  if (touched.some((members) => !members.every((id) => moving.has(id)))) return null;
  // (an arrow by its middle; a forked one by its stem's: it lines up by its stem)
  const arrowMiddle = (a) => (isJunction(a) ? arrowFrame(a).mid : [(a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2]);
  let from = null;
  if (g.hit?.kind === 'arrow' && moving.has(g.hit.id)) from = arrowMiddle(doc.arrows.get(g.hit.id));
  else if (g.hit?.kind === 'plus' && moving.has(g.hit.id)) from = [doc.pluses.get(g.hit.id).x, doc.pluses.get(g.hit.id).y];
  else if (touched.length) {
    const hitAtom = g.hit?.kind === 'atom' ? g.hit.id : g.hit?.kind === 'bond' ? doc.bonds.get(g.hit.id)?.a : null;
    from = middleOf(doc, touched.find((members) => members.includes(hitAtom)) ?? touched[0]);
  }
  if (!from) return null;
  const others = [
    ...frags.filter((members) => !members.some((id) => moving.has(id))).map((members) => middleOf(doc, members)),
    ...[...doc.arrows.values()].filter((a) => !moving.has(a.id) && a.kind !== 'dipole').map(arrowMiddle),
    ...[...doc.pluses.values()].filter((p) => !moving.has(p.id)).map((p) => [p.x, p.y]),
  ];
  // (a molecule next to a plus with a molecule on its other side: as far from the plus as that one, on its line)
  const gaps = touched.length === 1 && g.hit?.kind !== 'arrow' && g.hit?.kind !== 'plus' ? plusGapTargets(doc, ed.scene, moving, from) : [];
  return others.length || gaps.length ? { from, others, gaps } : null;
}
// The move (dx, dy) snapped: the taken molecule's middle level with another's, or under one, when within GUIDE_PX;
// `set` given the move snapped. Returns the guides ([x1, y1, x2, y2]).
function guide(ed, { from, others, gaps = [] }, set, dx, dy) {
  let [x, y] = [from[0] + dx, from[1] + dy];
  const near = (v, w) => Math.abs(v - w) * ed.view.scale < GUIDE_PX;
  // (next to a plus: the same gap from it as the molecule on its other side, on that one's line; before the rest)
  const gap = gaps.filter((t) => near(t.at[0], x) && near(t.at[1], y)).sort((p, q) => Math.hypot(p.at[0] - x, p.at[1] - y) - Math.hypot(q.at[0] - x, q.at[1] - y))[0];
  if (gap) {
    set([gap.at[0] - from[0], gap.at[1] - from[1]]);
    return [gap.line];
  }
  const sameX = others.filter((p) => near(p[0], x)).sort((p, q) => Math.abs(p[0] - x) - Math.abs(q[0] - x))[0];
  const sameY = others.filter((p) => near(p[1], y)).sort((p, q) => Math.abs(p[1] - y) - Math.abs(q[1] - y))[0];
  if (sameX) x = sameX[0];
  if (sameY) y = sameY[1];
  set([x - from[0], y - from[1]]);
  const lines = [];
  // (each guide through everything on that line already, not only the one snapped to: within a pixel and a bit, so
  // that what is aligned shows as aligned)
  const on = (k, v) => [...others.filter((p) => Math.abs(p[k] - v) * ed.view.scale < 1.5), [x, y]];
  if (sameX) {
    const column = on(0, x).map((p) => p[1]);
    lines.push([x, Math.min(...column) - 1, x, Math.max(...column) + 1]);
  }
  if (sameY) {
    const row = on(1, y).map((p) => p[0]);
    lines.push([Math.min(...row) - 1, y, Math.max(...row) + 1, y]);
  }
  return lines;
}

// While a whole molecule is dragged: the places on the arrows near it.
function snapMolecule(ed, g) {
  const scene = ed.scene;
  const members = g.molecule;
  const first = ed.doc.atoms.get(members[0]);
  const info = scene.atoms.get(members[0]);
  if (!info) return;
  // (the scene is from before this step of the drag: shifted to where the molecule is now)
  const [dx, dy] = [first.x - info.pos[0], first.y - info.pos[1]];
  const boxes = [moleculeBox(members, scene.atoms), ...[...scene.texts.values()].filter((t) => members.includes(t.text.anchor)).map((t) => t.box)];
  const box = { x1: Math.min(...boxes.map((b) => b.x1)) + dx, y1: Math.min(...boxes.map((b) => b.y1)) + dy, x2: Math.max(...boxes.map((b) => b.x2)) + dx, y2: Math.max(...boxes.map((b) => b.y2)) + dy };
  showTargets(ed, g, box, arrowTargets(scene, box, members).map((t) => ({ ...t, molecule: members })));
}

// Double click on a reaction arrow: it with what is on it.
// A reaction arrow with what is on it (the molecules and texts over and under it, the texts on those)
export function arrowIds(doc, id) {
  const atoms = new Set(fragments(doc).filter((members) => members.some((a) => doc.atoms.get(a).arrow === id)).flat());
  const bonds = [...doc.bonds.values()].filter((b) => atoms.has(b.a)).map((b) => b.id);
  const texts = [...doc.texts.values()].filter((text) => text.arrow === id || atoms.has(text.anchor)).map((text) => text.id);
  return [id, ...atoms, ...bonds, ...texts];
}
function selectArrow(ed, id, add = false) {
  ed.select(arrowIds(ed.doc, id), { add });
  return true;
}

// Double click with the select tool: the whole molecule, with its curved
// arrows, the dipole arrows on it, the brackets round it and the text on
// its anchors; `add` (Shift): added to what is selected.
export function selectMolecule(ed, hit, { add = false } = {}) {
  if (hit.kind === 'arrow') return selectArrow(ed, hit.id, add);
  const start = atomOfHit(ed.doc, hit);
  if (start === null) return false;
  ed.select(moleculeIds(ed, fragments(ed.doc).find((members) => members.includes(start))), { add });
  return true;
}

// A molecule (its atoms, `members`) with what belongs to it: its bonds, curved arrows and orbitals, the dipole
// arrows on it, the brackets round it, the texts on its anchors
export function moleculeIds(ed, members) {
  const atoms = new Set(members);
  const bonds = [...ed.doc.bonds.values()].filter((b) => atoms.has(b.a)).map((b) => b.id);
  const endAtom = (end) => end.atom ?? (end.orbital !== undefined ? ed.doc.orbitals.get(end.orbital)?.atom : ed.doc.bonds.get(end.bond).a);
  const curves = [...ed.doc.curves.values()].filter((c) => atoms.has(endAtom(c.from)) && atoms.has(endAtom(c.to))).map((c) => c.id);
  const orbitals = [...ed.doc.orbitals.values()].filter((o) => atoms.has(o.atom)).map((o) => o.id);
  const overlaps = [...ed.doc.overlaps.values()].filter((o) => orbitals.includes(o.a) && orbitals.includes(o.b)).map((o) => o.id);
  const points = [...atoms].map((id) => [ed.doc.atoms.get(id).x, ed.doc.atoms.get(id).y]);
  const near = (x, y, reach) => points.some(([px, py]) => Math.hypot(px - x, py - y) <= reach);
  const dipoles = [...ed.doc.arrows.values()].filter((a) => a.kind === 'dipole' && near((a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2, 1.2)).map((a) => a.id);
  const brackets = bracketsOfMolecule(ed.doc, atoms);
  const texts = [...ed.doc.texts.values()].filter((text) => atoms.has(text.anchor)).map((text) => text.id);
  return [...atoms, ...bonds, ...curves, ...dipoles, ...brackets, ...texts, ...orbitals, ...overlaps];
}

// Ctrl+click (and the press of a Ctrl+drag) with the select tool: the group round what was clicked, as
// grouping.js picks it (the innermost; again, the one round it). Whether there was one.
export const idsOfGroup = (ed, group) => groupIds(ed, group, { moleculeIds, arrowIds });
function pickGroup(ed, hit, add) {
  const group = groupToPick(ed, hit.id, (one) => idsOfGroup(ed, one));
  if (group === null) return false;
  ed.select(idsOfGroup(ed, group), { add });
  ed.groupPick = group;
  return true;
}

// The molecules joined to these (atom ids) by curved arrows or orbitals' dashed lines, and those joined to them in
// turn (a mechanism: the nucleophile, the substrate, the leaving group), as a double click takes each, with those
// arrows and lines.
function linkedIds(ed, atomIds) {
  const { doc } = ed;
  const frags = fragments(doc);
  const fragOf = new Map(frags.flatMap((members, k) => members.map((id) => [id, k])));
  const endAtoms = (end) => [end.atom, end.newBond, end.orbital !== undefined ? doc.orbitals.get(end.orbital)?.atom : undefined,
    ...(end.bond !== undefined ? [doc.bonds.get(end.bond)?.a] : [])].filter((id) => id !== undefined && doc.atoms.has(id));
  const links = [...doc.curves.values()].map((curve) => [...endAtoms(curve.from), ...endAtoms(curve.to)])
    .concat([...(doc.overlaps?.values() ?? [])].map((o) => [o.a, o.b].map((id) => doc.orbitals.get(id)?.atom).filter((id) => id !== undefined)));
  const taken = new Set(atomIds.map((id) => fragOf.get(id)).filter((k) => k !== undefined));
  for (let more = true; more;) {
    more = false;
    for (const atoms of links) {
      const ks = atoms.map((id) => fragOf.get(id));
      if (ks.some((k) => taken.has(k)) && ks.some((k) => !taken.has(k))) {
        ks.forEach((k) => taken.add(k));
        more = true;
      }
    }
  }
  return moleculeIds(ed, [...taken].flatMap((k) => frags[k]));
}

// Ctrl+A, step by step, as the clicks take more: part of a molecule selected, its whole molecule (a double click's,
// every molecule the selection has atoms of) and its 3D model, or a 3D model selected, with its molecule; these whole already, the molecules curved arrows join them to (a
// mechanism); those too, their reaction rows (a triple click's); those too, everything. Nothing selected: everything
// at once.
export function growSelection(ed) {
  const before = new Set(ed.selection);
  if (!before.size) {
    ed.selectAll();
    return;
  }
  const grown = (ids) => [...ids].some((id) => !before.has(id));
  // (a text on a molecule's anchor, its name or number, counts as its molecule: Ctrl+A on a name takes the molecule
  // first, then on as from the molecule)
  const anchors = [...before].map((id) => ed.doc.texts.get(id)?.anchor).filter((id) => id != null && ed.doc.atoms.has(id));
  // (a 3D model on the canvas and its molecule go together: the model selected, its molecule first; the molecule
  // selected, its model with it)
  const models = [...(ed.doc.models?.values() ?? [])];
  const ofModels = [...before].filter((id) => ed.doc.models?.has(id)).flatMap((id) => ed.doc.models.get(id).atoms.filter((a) => ed.doc.atoms.has(a)));
  const touched = new Set([...ed.selectedAtoms(), ...anchors, ...ofModels]);
  const molecules = fragments(ed.doc).filter((members) => members.some((id) => touched.has(id)));
  const inThem = new Set(molecules.flat());
  const whole = [...molecules.flatMap((members) => moleculeIds(ed, members)), ...models.filter((m) => m.atoms.some((a) => inThem.has(a))).map((m) => m.id)];
  if (grown(whole)) {
    ed.select([...before, ...whole]);
    return;
  }
  const linked = touched.size ? linkedIds(ed, [...touched]) : [];
  if (grown(linked)) {
    ed.select([...before, ...linked]);
    return;
  }
  // (each selected thing's row: a molecule's through one of its atoms, an arrow's, a sign's, a free text's)
  const SINGULAR = { atoms: 'atom', bonds: 'bond', arrows: 'arrow', pluses: 'plus', texts: 'text' };
  for (const id of before) {
    const kind = SINGULAR[kindOf(ed.doc, id)];
    if (kind) selectRow(ed, { kind, id }, { add: true });
  }
  if (grown(ed.selection)) return;
  ed.selectAll();
}

// Triple click with the select tool: the reaction row of what was clicked, everything that crosses the
// horizontal line through its middle (an arrow's: its own): molecules whole, "+" signs, reaction arrows with what
// is on them, texts standing free, and what belongs to each as a double click takes it; the curved arrows between
// them too. A scheme of several rows: one row of it, to move or align on its own. `add` (Shift): added.
export function selectRow(ed, hit, { add = false } = {}) {
  const { doc } = ed;
  const scene = ed.scene;
  const molecules = fragments(doc).filter((members) => members.every((id) => doc.atoms.get(id).arrow == null));
  const span = (members) => {
    const ys = members.map((id) => doc.atoms.get(id).y);
    return [Math.min(...ys), Math.max(...ys)];
  };
  const textBox = (id) => scene.texts.get(id)?.box;
  const reaction = (arrow) => arrow.kind !== 'dipole';
  // the line: through the middle of what was clicked
  let line = null;
  const start = atomOfHit(doc, hit);
  if (start !== null) {
    const [top, bottom] = span(fragments(doc).find((members) => members.includes(start)));
    line = (top + bottom) / 2;
  } else if (hit.kind === 'arrow' && doc.arrows.has(hit.id)) {
    const arrow = doc.arrows.get(hit.id);
    line = (arrow.y1 + arrow.y2) / 2;
  } else if (hit.kind === 'plus' && doc.pluses.has(hit.id)) {
    line = doc.pluses.get(hit.id).y;
  } else if (hit.kind === 'text' && textBox(hit.id)) {
    const box = textBox(hit.id);
    line = (box.y1 + box.y2) / 2;
  }
  if (line === null) return false;
  const ROOM = 0.5; // (a label or a charge reaches about half a bond beyond its atom)
  const crosses = (top, bottom, room = ROOM) => top - room <= line && line <= bottom + room;
  const ids = [];
  for (const members of molecules) if (crosses(...span(members))) ids.push(...moleculeIds(ed, members));
  for (const arrow of doc.arrows.values()) {
    if (reaction(arrow) && crosses(Math.min(arrow.y1, arrow.y2), Math.max(arrow.y1, arrow.y2), 0.3)) ids.push(...arrowIds(doc, arrow.id));
  }
  for (const plus of doc.pluses.values()) if (crosses(plus.y, plus.y, 0.3)) ids.push(plus.id);
  for (const text of doc.texts.values()) {
    const box = textBox(text.id);
    if (box && text.anchor == null && text.arrow == null && crosses(box.y1, box.y2, 0)) ids.push(text.id);
  }
  // curved arrows from one molecule of the row to another
  const atoms = new Set(ids.filter((id) => doc.atoms.has(id)));
  const endAtom = (end) => end.atom ?? (end.orbital !== undefined ? doc.orbitals.get(end.orbital)?.atom : doc.bonds.get(end.bond)?.a);
  for (const curve of doc.curves.values()) if (atoms.has(endAtom(curve.from)) && atoms.has(endAtom(curve.to))) ids.push(curve.id);
  // the dashed lines between their orbitals; brackets in the row round its molecules (resonance forms with their
  // arrow: no one molecule's bracket, so not taken with one)
  const orbitals = new Set(ids.filter((id) => doc.orbitals?.has(id)));
  for (const overlap of doc.overlaps?.values() ?? []) if (orbitals.has(overlap.a) && orbitals.has(overlap.b)) ids.push(overlap.id);
  for (const b of doc.brackets.values()) {
    const inside = (a) => a.x > Math.min(b.x1, b.x2) && a.x < Math.max(b.x1, b.x2) && a.y > Math.min(b.y1, b.y2) && a.y < Math.max(b.y1, b.y2);
    if (crosses(Math.min(b.y1, b.y2), Math.max(b.y1, b.y2), 0) && [...atoms].some((id) => inside(doc.atoms.get(id)))) ids.push(b.id);
  }
  ed.select([...new Set(ids)], { add });
  return true;
}

// --- atoms moved: where their bonds to atoms that stay would be right ---

const SNAP_PIXELS = 20; // how near (on the screen) a place must be to be shown and gone to
const GRID = 30 * DEGREE;
const KEPT = 0.001; // a bond this near its length (in bond lengths), or its angle this near a step (radians): right

// Where the atoms being dragged (moved by dx, dy) would put their bonds to atoms that stay (a molecule bent, not moved
// whole) a bond long, at the molecule's own angles: 30° steps from the other bonds of the atom that stays (a turned
// chain keeps its angles; an atom with no other bond: the page's 30° steps). One bond, or two at once (a ring atom
// between its neighbours: where both are a bond long). Only within SNAP_PIXELS, and not where an atom is already; the
// place that sets the most bonds right wins, then the nearest. Returns { move: [dx, dy], lines: the bonds there } or
// null. The atoms are not moved: the tool shows the bonds faint and goes there on letting go.
function bondTarget(ed, g, moving, dx, dy) {
  const { doc } = ed;
  const links = [];
  for (const bond of doc.bonds.values()) {
    if (bond.kind === 'link') continue;
    const [a, b] = [moving.has(bond.a), moving.has(bond.b)];
    if (a === b) continue;
    links.push(a ? { m: bond.a, f: bond.b } : { m: bond.b, f: bond.a });
  }
  if (!links.length || links.length > 4) return null;
  const start = new Map(g.original.filter(([o]) => doc.atoms.get(o.id) === o).map(([o, , x, y]) => [o.id, [x, y]]));
  // (the molecule's own bond length: its bonds' median, as drawn before the drag)
  if (g.bondLength === undefined) {
    const place = (id) => start.get(id) ?? [doc.atoms.get(id).x, doc.atoms.get(id).y];
    const lengths = [...doc.bonds.values()].filter((b) => !b.kind).map((b) => Math.hypot(place(b.a)[0] - place(b.b)[0], place(b.a)[1] - place(b.b)[1])).filter((d) => d > 0.3).sort((p, q) => p - q);
    g.bondLength = lengths.length ? lengths[Math.floor(lengths.length / 2)] : 1;
  }
  const L = g.bondLength;
  const fixed = (id) => [doc.atoms.get(id).x, doc.atoms.get(id).y];
  // each atom that stays: the angles its bonds may take (from its other bonds, to atoms that stay)
  const steps = new Map();
  const stepsAt = (id) => {
    if (steps.has(id)) return steps.get(id);
    const [fx, fy] = fixed(id);
    const own = [...doc.bonds.values()].filter((b) => !b.kind && (b.a === id || b.b === id) && !moving.has(b.a === id ? b.b : b.a))
      .map((b) => { const [ox, oy] = fixed(b.a === id ? b.b : b.a); return Math.atan2(oy - fy, ox - fx); });
    const out = (own.length ? own : [0]).flatMap((a) => Array.from({ length: 12 }, (_, k) => a + k * GRID));
    steps.set(id, out);
    return out;
  };
  const off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const at = (link, [ddx, ddy]) => [start.get(link.m)[0] + ddx, start.get(link.m)[1] + ddy];
  // how right a move sets the bonds: 2 for a bond long at a step, 1 for a bond long
  const right = (move) => links.reduce((n, link) => {
    const [x, y] = at(link, move);
    const [fx, fy] = fixed(link.f);
    if (Math.abs(Math.hypot(x - fx, y - fy) - L) >= KEPT * L) return n;
    const angle = Math.atan2(y - fy, x - fx);
    return n + (stepsAt(link.f).some((s) => off(angle, s) < KEPT) ? 2 : 1);
  }, 0);
  const candidates = [];
  for (const link of links) {
    const [x, y] = at(link, [dx, dy]);
    const [fx, fy] = fixed(link.f);
    const now = Math.atan2(y - fy, x - fx);
    const step = stepsAt(link.f).reduce((best, s) => (off(now, s) < off(now, best) ? s : best));
    for (const angle of [step, now]) candidates.push([dx + fx + L * Math.cos(angle) - x, dy + fy + L * Math.sin(angle) - y]);
  }
  // two bonds: where both are a bond long (the two circles' crossings)
  if (links.length === 2 && links[0].m === links[1].m) {
    const [p, q] = [fixed(links[0].f), fixed(links[1].f)];
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d > 1e-6 && d < 2 * L) {
      const h = Math.sqrt(L * L - (d / 2) ** 2);
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const n = [-(q[1] - p[1]) / d, (q[0] - p[0]) / d];
      const [x, y] = at(links[0], [dx, dy]);
      for (const s of [1, -1]) candidates.push([dx + mid[0] + s * h * n[0] - x, dy + mid[1] + s * h * n[1] - y]);
    }
  }
  // (not onto an atom that is there already)
  const taken = (move) => links.some((link) => {
    const [x, y] = at(link, move);
    return [...doc.atoms.values()].some((a) => !moving.has(a.id) && Math.hypot(a.x - x, a.y - y) < 0.3 * L);
  });
  const reach = SNAP_PIXELS / ed.view.scale;
  const now = right([dx, dy]);
  let best = null;
  for (const move of candidates) {
    const shift = Math.hypot(move[0] - dx, move[1] - dy);
    if (shift > reach || shift < 1e-9) continue;
    const score = right(move);
    if (score <= now || taken(move)) continue;
    if (!best || score > best.score || (score === best.score && shift < best.shift)) best = { move, score, shift };
  }
  if (!best) return null;
  return { move: best.move, lines: links.map((link) => [...fixed(link.f), ...at(link, best.move)]) };
}
