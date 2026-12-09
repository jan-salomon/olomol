// Reaction arrows with their side arcs, "+" signs and text.
// (Part of the drawing tools: src/editor/tools.js puts them together.)
import { addArrow, addPlus, emptyDoc } from '../../model/doc.js';
import { lineUpAtPlus } from '../../arrange/plusSides.js';
import { arrowFrame, textAlign } from '../../render/scene.js';
import { FORK_KINDS, headsOf, isJunction, stemArrow, symmetricHead, tailsOf } from '../../render/fork.js';
import { dragAngle } from './shared.js';

// --- reaction arrows, "+", text, colour ---

// --- side arcs of reaction arrows (NAD⁺ → NADH): drawn with the reaction arrow tool, from the
// canvas to an arrow's middle (its anchor: an arc going in) or from there out (one going out) ---

const ANCHOR_REACH = 0.45; // how near an arrow's middle a drag starts or ends to make a side arc

// An arrow as the side arcs see it: a forked one's stem (fork.js), else the arrow
const shaft = (arrow) => (isJunction(arrow) ? stemArrow(arrow) : arrow);
// where a reaction arrow's side arcs meet it, its anchor: its middle (a forked one's stem's)
const middleOf = (arrow) => (isJunction(arrow) ? arrowFrame(arrow).mid : [(arrow.x1 + arrow.x2) / 2, (arrow.y1 + arrow.y2) / 2]);

// What the tool can do at an arrow, one rule each: what a press or a drag there does (anchorAt, tailAt, headAt) and the
// marks shown where it can (arrowTargets) both by these, so they never disagree.
// (the tool's kind draws side arcs; an arrow of this kind takes them: a dipole or multistep arrow none)
const drawsArcs = (ed) => ['forward', 'equilibrium', 'retro', undefined].includes(ed.tool.kind);
const takesArcs = (arrow) => arrow.kind !== 'dipole' && arrow.kind !== 'multistep';
// (a drag from its tail: another head, with a tool that draws arrows that branch, on one that does)
const branchesFrom = (ed, arrow) => FORK_KINDS.includes(ed.tool.kind ?? 'forward') && FORK_KINDS.includes(arrow.kind ?? 'forward');
// (an arrow of `kind` drawn into its head: another tail, both of a kind that branches, the same one)
const mergesInto = (kind, arrow) => FORK_KINDS.includes(kind ?? 'forward') && (arrow.kind ?? 'forward') === (kind ?? 'forward');

// The reaction arrow whose middle is near `point` (not `skip`, one being drawn), or null.
function anchorAt(ed, point, skip = null) {
  for (const arrow of ed.doc.arrows.values()) {
    if (arrow.id === skip || !takesArcs(arrow)) continue;
    const [mx, my] = middleOf(arrow);
    if (Math.hypot(mx - point[0], my - point[1]) < ed.fingerReach(ANCHOR_REACH)) return arrow.id;
  }
  return null;
}

// --- branches: a drag from a reaction arrow's tail, its start, draws another head for it (one reaction, several
// products: a smooth Y, fork.js) ---

// A head of a forked arrow being dragged to `point` (`k`: 0 its own, then its branches'): near where it makes the Y
// symmetric (a two-headed one: the other head's mirror image), or where it stands straight below, above or level
// with the tail (that branch then straight on from the stem), within SYMMETRIC_PX on the screen (Shift: freely), the
// point there, the nearest such; the line it lines up on shown as a guide. Else the point as it is, and the
// symmetric Y shown see-through where it would be (preview). Returns the point.
const SYMMETRIC_PX = 14;
export function symmetricPreview(ed, arrow, k, point, free) {
  const mirror = free ? null : symmetricHead(arrow, k, point, Infinity);
  const near = (p) => Math.hypot(p[0] - point[0], p[1] - point[1]) * ed.view.scale;
  const [tx, ty] = [arrow.x1, arrow.y1];
  const far = Math.hypot(point[0] - tx, point[1] - ty) + 0.5;
  const straight = free ? [] : [
    { point: [tx, point[1]], line: [tx, ty - Math.sign(point[1] - ty) * 0.5, tx, ty + Math.sign(point[1] - ty) * far] },
    { point: [point[0], ty], line: [tx - Math.sign(point[0] - tx) * 0.5, ty, tx + Math.sign(point[0] - tx) * far, ty] },
  ];
  const best = [...(mirror ? [mirror] : []), ...straight].filter((c) => near(c.point) < SYMMETRIC_PX).sort((p, q) => near(p.point) - near(q.point))[0];
  if (best) {
    ed.preview = { kind: 'lines', faint: true, guide: true, lines: [best.line] };
    return best.point;
  }
  if (mirror) {
    // (a copy of it with that head at the mirror image, see-through, in place)
    const doc = emptyDoc();
    const ghost = structuredClone(arrow);
    if (k === 0) [ghost.x2, ghost.y2] = mirror.point;
    else ghost.branches[k - 1] = [...mirror.point];
    delete ghost.sides;
    doc.arrows.set(ghost.id, ghost);
    ed.preview = { kind: 'place', doc, tint: true, middle: [0, 0], at: [0, 0], guide: true };
  } else if (ed.preview?.guide) ed.preview = null;
  return point;
}
const TAIL_REACH = 0.3;
// the arrow whose tail (one of its tails, a merging one's) is near `point` (one that branches: a reaction arrow, an
// equilibrium), with a tool that draws those, or null
function tailAt(ed, point) {
  if (!FORK_KINDS.includes(ed.tool.kind ?? 'forward')) return null;
  for (const arrow of ed.doc.arrows.values()) {
    if (branchesFrom(ed, arrow) && tailsOf(arrow).some(([x, y]) => Math.hypot(x - point[0], y - point[1]) < ed.fingerReach(TAIL_REACH))) return arrow.id;
  }
  return null;
}

// --- tails: a reaction arrow drawn into another's head (one of its heads) joins it as another tail: one reaction,
// several reactants (A + B → C, a Y the other way round: fork.js); into a forked one's, an X ---
const HEAD_REACH = 0.4;
// the arrow of the same kind (a reaction arrow, an equilibrium) one of whose heads is near `point`, not `skip`, and not
// near `start` (an arrow drawn from there: no tail of it), or null
function headAt(ed, point, start, kind, skip) {
  if (!FORK_KINDS.includes(kind ?? 'forward')) return null;
  for (const arrow of ed.doc.arrows.values()) {
    if (arrow.id === skip || !mergesInto(kind, arrow)) continue;
    const head = headsOf(arrow).find(([x, y]) => Math.hypot(x - point[0], y - point[1]) < ed.fingerReach(HEAD_REACH));
    if (head && Math.hypot(head[0] - start[0], head[1] - start[1]) >= 0.6) return arrow.id;
  }
  return null;
}

// A side arc of `arrow` towards `point` (above or below it, as far along it as the point is),
// as long as an arc it has already when it is about as long (symmetric; further: as dragged).
// `sides`: the arrow's arcs before this one (the one on the same side first to match).
const ARC_SNAP = 0.3;
function arcToward(arrow, point, way, sides) {
  const frame = arrowFrame(arrow);
  const s = shaft(arrow);
  const length = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) || 1;
  const u = [(s.x2 - s.x1) / length, (s.y2 - s.y1) / length];
  const [dx, dy] = [point[0] - frame.mid[0], point[1] - frame.mid[1]];
  const side = dx * frame.n[0] + dy * frame.n[1] >= 0 ? 'above' : 'below';
  const reach = snapReach(sides, { side, way }, Math.min(5, Math.max(0.6, Math.abs(dx * u[0] + dy * u[1]))));
  return { side, way, reach: Math.round(reach * 100) / 100 };
}

// `reach` for the arc `entry` (side, way), or the reach of another of the arrow's arcs when it is
// about as long (symmetric), one on the same side first: when an arc is drawn and when it is dragged.
export function snapReach(sides, entry, reach) {
  const others = sides.filter((e) => !(e.side === entry.side && e.way === entry.way)).sort((p, q) => Number(q.side === entry.side) - Number(p.side === entry.side));
  return others.find((e) => Math.abs(e.reach - reach) < ARC_SNAP)?.reach ?? reach;
}

// The arrow's side arcs with `entry` (one going in or out on each side: it replaces the one
// there, keeping its id; a new one gets one of its own).
function withArc(doc, sides, entry) {
  const old = sides.find((e) => e.side === entry.side && e.way === entry.way);
  return [...sides.filter((e) => e !== old), { ...entry, id: old?.id ?? doc.nextId++ }];
}

// Where a drag of the tool can start or end on the arrows there (Canvas.jsx: Targets, shown while the tool is on: all
// of them on a touch screen, those near the pointer with a mouse): [{ at ([x, y] in the drawing), kind }]. Before a
// drag: each arrow's tails ('tail': a drag from one, another product), its heads ('head': a drag into one, another
// reactant, a merging arrow), each where the tool draws its kind (a reaction arrow, an equilibrium), and, for the
// kinds that take side arcs, its middle ('middle': a side arc). While a new arrow is drawn (`g`, the gesture): where
// its head can end, those heads and middles, the one it ends at now `on`; drawing a branch or a side arc, none.
export function arrowTargets(ed, g = ed.gesture?.moved ? ed.gesture : null) {
  if (g && (g.branchOf != null || g.from != null)) return [];
  const kind = g?.drawn?.kind ?? ed.tool.kind;
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const targets = [];
  for (const arrow of ed.doc.arrows.values()) {
    if (g && arrow.id === g.drawn?.id) continue;
    if (!g && branchesFrom(ed, arrow)) targets.push(...tailsOf(arrow).map((at) => ({ at, kind: 'tail' })));
    if (mergesInto(kind, arrow)) {
      // (a merge drawn now: its head the one it ends at; not the head the drawing started from)
      const heads = headsOf(arrow).filter((h) => !g || near(h, g.start) >= 0.6);
      const onHead = g && g.mergeInto === arrow.id ? heads.reduce((best, h) => (!best || near(h, g.point) < near(best, g.point) ? h : best), null) : null;
      targets.push(...heads.map((at) => ({ at, kind: 'head', on: at === onHead })));
    }
    if (drawsArcs(ed) && takesArcs(arrow)) targets.push({ at: middleOf(arrow), kind: 'middle', on: Boolean(g) && g.into === arrow.id });
  }
  return targets;
}

// The side arc a click on an arrow's middle puts on it: on the side of the arrow the click is (on the line: above),
// going out of it (`into`, Shift: going in), as long as a standard one (0.4 of the arrow, 0.6 to 1.2), or as one it
// has already when about as long.
function clickedArc(arrow, point, into) {
  const frame = arrowFrame(arrow);
  const across = (point[0] - frame.mid[0]) * frame.n[0] + (point[1] - frame.mid[1]) * frame.n[1];
  const side = across >= -0.03 ? 'above' : 'below';
  const way = into ? 'in' : 'out';
  const s = shaft(arrow);
  const length = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
  const reach = snapReach(arrow.sides ?? [], { side, way }, Math.min(1.2, Math.max(0.6, 0.4 * length)));
  return { side, way, reach: Math.round(reach * 100) / 100 };
}

// A click's arrow: as long as a standard one of its kind
const clickLength = (kind) => ({ dipole: 0.8, multistep: 3, same: 1.2 }[kind] ?? 2);

// The see-through copy under the pointer of what a click puts down there (an arrow of the standard length starting
// at the pointer, pointing right, Shift: left; a "+" sign), made once for each kind and way. (Kept here, not on
// ed.tool, which the rail compares field by field to light its button.)
const floats = new Map(); // key -> its drawing
function floating(ed, point, key, make) {
  if (!floats.has(key)) {
    const doc = emptyDoc();
    make(doc);
    floats.set(key, doc);
  }
  ed.preview = { kind: 'place', doc: floats.get(key), at: point, middle: [0, 0] };
  ed.emit();
}
// the side arc previewed last, with the tool it was for (a new tool: shown afresh)
let arcShown = { tool: null, key: null };

export const rxn = {
  cursor: 'crosshair',
  // (the anchor of an arrow near the pointer, to draw a side arc from or to; with a tool that draws them, the arc a
  // click there would put on it, see-through in blue)
  hover(ed, point) {
    // (on a reaction arrow's tail: the ring there, a drag from it a branch)
    const tail = tailAt(ed, point);
    if (tail !== null) {
      const ends = tailsOf(ed.doc.arrows.get(tail));
      const at = ends.reduce((best, p) => (Math.hypot(p[0] - point[0], p[1] - point[1]) < Math.hypot(best[0] - point[0], best[1] - point[1]) ? p : best), ends[0]);
      arcShown = { tool: ed.tool, key: null };
      ed.preview = { kind: 'anchor', id: tail, at };
      ed.emit();
      return;
    }
    const id = anchorAt(ed, point);
    const arrow = id === null ? null : ed.doc.arrows.get(id);
    const arc = arrow && drawsArcs(ed) ? clickedArc(arrow, point, ed.shiftHeld) : null;
    const key = arrow ? `${id}|${arc ? `${arc.side}|${arc.way}|${arc.reach}` : ''}|${ed.docVersion}` : null;
    // (nowhere near an arrow's middle: the arrow a click would put down, floating under the pointer)
    if (!arrow) {
      arcShown = { tool: ed.tool, key: null };
      const way = ed.shiftHeld ? -1 : 1;
      floating(ed, point, `${ed.tool.kind}|${way}`, (doc) => addArrow(doc, 0, 0, way * clickLength(ed.tool.kind), 0, ed.tool.kind));
      return;
    }
    if (arcShown.tool === ed.tool && key === arcShown.key) return;
    arcShown = { tool: ed.tool, key };
    {
      const at = middleOf(arrow);
      ed.preview = { kind: 'anchor', id, at };
      if (arc) {
        // (a copy of the arrow with only that arc: its id the arrow's, so that the arc takes its place)
        const doc = emptyDoc();
        const sides = (arrow.sides ?? []).filter((e) => e.side === arc.side && e.way === arc.way).map((e) => ({ ...arc, id: e.id }));
        doc.arrows.set(arrow.id, { ...structuredClone(arrow), sides: sides.length ? sides : [{ ...arc, id: -1 }] });
        Object.assign(ed.preview, { kind: 'place', doc, tint: true, middle: at, anchor: at });
      }
    }
    ed.emit();
  },
  // a click: one of the standard length, pointing right; Shift+click: pointing left (from where it was clicked). On an
  // arrow's middle (its anchor, the tool drawing arrows that take them): a side arc of the standard size there, going
  // out (Shift: going in), as the preview showed
  click(ed, g) {
    const target = drawsArcs(ed) ? anchorAt(ed, g.start) : null;
    if (target !== null) {
      ed.change((doc) => {
        const arrow = doc.arrows.get(target);
        arrow.sides = withArc(doc, arrow.sides ?? [], clickedArc(arrow, g.start, g.shift));
        delete arrow.lengthByHand;
      });
      arcShown = { tool: null, key: null };
      return;
    }
    const length = clickLength(ed.tool.kind);
    const way = g.shift ? -1 : 1;
    ed.change((doc) => addArrow(doc, g.start[0], g.start[1], g.start[0] + way * length, g.start[1], ed.tool.kind));
  },
  drag(ed, g) {
    if (!g.started) {
      ed.checkpoint();
      g.started = true;
      ed.preview = null; // (the floating arrow: this one is drawn instead)
      // from an arrow's tail: a branch, another head of it (its bend gone: a forked arrow's branches curve)
      g.branchOf = tailAt(ed, g.start);
      if (g.branchOf !== null) {
        const arrow = ed.doc.arrows.get(g.branchOf);
        arrow.branches = [...(arrow.branches ?? []), [...g.point]];
        delete arrow.bend;
        g.branch = arrow.branches.length - 1;
      }
      // from an arrow's middle: an arc going out of it
      g.from = g.branchOf === null && drawsArcs(ed) ? anchorAt(ed, g.start) : null;
      if (g.from !== null) g.before = structuredClone(ed.doc.arrows.get(g.from).sides ?? []);
      else if (g.branchOf === null) g.drawn = addArrow(ed.doc, g.start[0], g.start[1], g.start[0], g.start[1], ed.tool.kind);
    }
    if (g.branchOf !== null) {
      // (the second branch: where it makes the Y symmetric, the first head's mirror image, when it comes near; Shift:
      // freely)
      const arrow = ed.doc.arrows.get(g.branchOf);
      arrow.branches[g.branch] = [...g.point];
      arrow.branches[g.branch] = symmetricPreview(ed, arrow, g.branch + 1, g.point, g.shift || ed.shiftHeld);
      ed.touched();
      return;
    }
    if (g.from !== null) {
      const arrow = ed.doc.arrows.get(g.from);
      arrow.sides = withArc(ed.doc, g.before, arcToward(arrow, g.point, 'out', g.before));
      delete arrow.lengthByHand;
      ed.touched();
      return;
    }
    // a new arrow, or (ending at another arrow's middle) an arc going in there instead
    const target = drawsArcs(ed) ? anchorAt(ed, g.point, g.drawn.id) : null;
    // (ending at another reaction arrow's head: a tail of that one, from where this one started; taken back when it
    // goes on)
    const merge = target === null ? headAt(ed, g.point, g.start, g.drawn.kind, g.drawn.id) : null;
    if (g.mergeInto != null && g.mergeInto !== merge) {
      Object.assign(ed.doc.arrows.get(g.mergeInto), g.mergeBefore);
      for (const key of ['tails', 'join', 'bend']) if (g.mergeBefore[key] === undefined) delete ed.doc.arrows.get(g.mergeInto)[key];
      g.mergeInto = null;
    }
    if (g.into != null && g.into !== target) {
      ed.doc.arrows.get(g.into).sides = g.intoBefore;
      g.into = null;
    }
    if (target !== null) {
      ed.doc.arrows.delete(g.drawn.id);
      if (g.into == null) [g.into, g.intoBefore] = [target, structuredClone(ed.doc.arrows.get(target).sides ?? [])];
      const arrow = ed.doc.arrows.get(target);
      arrow.sides = withArc(ed.doc, g.intoBefore, arcToward(arrow, g.start, 'in', g.intoBefore));
      delete arrow.lengthByHand;
      ed.touched();
      return;
    }
    if (merge !== null) {
      ed.doc.arrows.delete(g.drawn.id);
      const arrow = ed.doc.arrows.get(merge);
      if (g.mergeInto == null) [g.mergeInto, g.mergeBefore] = [merge, structuredClone({ tails: arrow.tails, join: arrow.join, bend: arrow.bend })];
      arrow.tails = [...(g.mergeBefore.tails ?? []), [...g.start]];
      delete arrow.join;
      delete arrow.bend; // (a Y isn't bent: its tails curve in as they need)
      ed.touched();
      return;
    }
    ed.doc.arrows.set(g.drawn.id, g.drawn);
    const arrow = g.drawn;
    let angle = Math.atan2(g.point[1] - g.start[1], g.point[0] - g.start[0]);
    angle = dragAngle(ed, g, angle, 15);
    const length = Math.max(0.5, Math.hypot(g.point[0] - g.start[0], g.point[1] - g.start[1]));
    [arrow.x2, arrow.y2] = [g.start[0] + length * Math.cos(angle), g.start[1] + length * Math.sin(angle)];
    ed.touched();
  },
  // (a branch hardly drawn out of a tail, the arrow's own or a merging one's other: none)
  dragEnd(ed, g) {
    if (ed.preview?.guide) ed.preview = null;
    if (g.branchOf == null) return;
    const arrow = ed.doc.arrows.get(g.branchOf);
    const head = arrow?.branches?.[g.branch];
    const from = arrow && Math.min(...tailsOf(arrow).map(([x, y]) => Math.hypot(head?.[0] - x, head?.[1] - y)));
    if (!head || from >= 0.6) return;
    arrow.branches.splice(g.branch, 1);
    if (!arrow.branches.length) delete arrow.branches;
    ed.touched();
  },
};

export const plus = {
  cursor: 'crosshair',
  hover(ed, point) {
    floating(ed, point, 'plus', (doc) => addPlus(doc, 0, 0));
  },
  // (put between two molecules, A + B: the three lined up on one line; next to one, the plus on its line)
  click(ed, g) {
    const scene = ed.scene;
    ed.change((doc) => lineUpAtPlus(doc, scene, addPlus(doc, g.start[0], g.start[1]).id));
  },
};

// A text opened for writing (the text tool's click, a double click): where it is drawn (on a molecule's anchor or a
// reaction arrow, not where the file has it), its box, so that the field's text stands on it, centred or from the
// right as it is. A text made bold all of it (the panel's Bold) comes in bold, its lines in *{…}, so that the
// field shows it so and B can take it off (it stayed bold, B off, whatever was done).
export function editText(ed, t) {
  const shown = ed.scene.texts.get(t.id);
  const [x, y] = shown?.at ?? [t.x, t.y];
  const value = t.bold ? t.text.split('\n').map((line) => (line ? `*{${line}}` : line)).join('\n') : t.text;
  ed.editing = { id: t.id, x, y, box: shown?.box, value, align: t.align, auto: textAlign(t), size: t.size, family: t.family, bold: Boolean(t.bold) };
}

export const text = {
  cursor: 'text',
  click(ed, g) {
    if (g.hit?.kind === 'text') {
      editText(ed, ed.doc.texts.get(g.hit.id));
    } else {
      ed.editing = { id: null, x: g.start[0], y: g.start[1] + 0.18, value: '', auto: 'left' };
    }
    ed.emit();
  },
};

// Sets the colour of objects (null: back to the default).
