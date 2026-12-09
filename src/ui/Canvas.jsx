// The drawing area: the drawing itself (SVG from render/svg.js), and on top
// of it what the editor wants to show: selection, hover, tool previews,
// and in debug mode how labels, electrons and arrows were placed.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { arrowHandles, editText, groupBoxes, groupUnder, putTypedText, selectedGroup, selectMolecule, TOOLS, rotationHandle, selectionBox } from '../editor/tools.js';
import { arrowFrame, buildScene, DEFAULT_SETTINGS } from '../render/scene.js';
import { isJunction } from '../render/fork.js';
import { nodeKey, toolGraph } from '../editor/tools/graph.js';
import { arrowTargets } from '../editor/tools/arrows.js';
import { curveTargets } from '../editor/tools/curves.js';
import { COARSE } from './pointer.js';
import { imeLog } from './imeLog.js';
import { lobePath } from '../render/orbitals.js';
import { FONTS, STYLE } from '../render/style.js';
import { bondsByAtom, freeIds, moveObjects, otherEnd } from '../model/doc.js';
import { readChair } from '../chem/ringFlip.js';
import { fischerSpines } from '../chem/fischer.js';
import { moleculeAt } from '../chem/chains.js';
import { NEWMAN_RADIUS } from '../chem/newman.js';
import { formulaWords } from '../chem/formulaText.js';
import { sceneLayers, sceneMarkup } from '../render/svg.js';
import { dragTurn } from './Turn3D.jsx';
import { multiply } from '../layout/threeD.js';
import { t } from '../i18n/i18n.js';
import { drawnOffset, formatPart, markupOf, modelOf, offsetsIn, readModel, select, selectionIn, togglePart, writeModel } from './richText.js';
import DebugLayer from './DebugLayer.jsx';
import { icons } from './icons.jsx';

const f = (v) => +v.toFixed(3);

// A small + (on the place something dragged goes to).
const plusAt = ([x, y], r) => <path className="slot-plus" d={`M${x - r} ${y}H${x + r}M${x} ${y - r}V${y + r}`} />;

// Halos: what is selected or under the pointer (blended into the drawing);
// with `turning`, instead, the part a bond would turn over, washed out
// towards the canvas (its turned copy, in blue, goes over it).
function Halos({ editor, scene, turning: washed = false }) {
  // (arranging by hand: the graph over the drawing shows what is picked, the selection not)
  if (editor.tool.name === 'graph') return null;
  const items = [];
  const halo = (id, className) => {
    const atom = scene.atoms.get(id);
    // a Newman projection's back carbon: its circle
    if (atom && scene.newmanBacks?.has(id)) {
      items.push(<circle key={`${className}${id}`} className={className} cx={atom.pos[0]} cy={atom.pos[1]} r={NEWMAN_RADIUS} style={{ fill: 'none' }} strokeWidth={0.2} />);
      return;
    }
    // its front carbon: only the hub (the ring round it is the bond's)
    if (atom && scene.newmanFronts?.has(id) && !atom.label) {
      items.push(<circle key={`${className}${id}`} className={className} cx={atom.pos[0]} cy={atom.pos[1]} r={0.12} stroke="none" />);
      return;
    }
    if (atom) {
      items.push(<circle key={`${className}${id}`} className={className} cx={atom.pos[0]} cy={atom.pos[1]} r={atom.label ? 0.36 : 0.26} stroke="none" />);
      return;
    }
    const bond = scene.bonds.get(id);
    // the bond seen end on: the ring between the front carbon and the circle (where a click takes it)
    if (bond && scene.newmanAxles?.has(id)) {
      const centre = scene.atoms.get(bond.a).pos;
      items.push(<circle key={`${className}${id}`} className={className} cx={centre[0]} cy={centre[1]} r={0.2} style={{ fill: 'none' }} strokeWidth={0.15} />);
      return;
    }
    if (bond) {
      // (where the scene has them, not the document: a slide shows the scene it started with)
      const [p, q] = [scene.atoms.get(bond.a).pos, scene.atoms.get(bond.b).pos];
      items.push(<line key={`${className}${id}`} className={className} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} strokeWidth={0.34} strokeLinecap="round" />);
      return;
    }
    const arrow = scene.arrows.get(id);
    if (arrow) {
      const [x1, y1, x2, y2] = arrow.ends;
      if (arrow.polylines) arrow.polylines.forEach((points, k) => items.push(<polyline key={`${className}${id}-${k}`} className={className} points={points.map((p) => p.join(',')).join(' ')} style={{ fill: 'none' }} strokeWidth={0.4} strokeLinecap="round" strokeLinejoin="round" />));
      else if (arrow.samples) items.push(<polyline key={`${className}${id}`} className={className} points={arrow.samples.map((p) => p.join(',')).join(' ')} style={{ fill: 'none' }} strokeWidth={0.4} strokeLinecap="round" strokeLinejoin="round" />);
      else items.push(<line key={`${className}${id}`} className={className} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={0.4} strokeLinecap="round" />);
      // its side arcs with it
      for (const arc of arrow.arcs ?? []) items.push(<path key={`${className}${id}-${arc.id}`} className={className} d={arc.d} style={{ fill: 'none' }} strokeWidth={0.3} strokeLinecap="round" />);
      return;
    }
    // a side arc on its own
    const arc = [...(scene.arrowArcs?.values() ?? [])].find((x) => x.id === id);
    if (arc) {
      items.push(<path key={`${className}${id}`} className={className} d={arc.d} style={{ fill: 'none' }} strokeWidth={0.3} strokeLinecap="round" />);
      return;
    }
    const curve = scene.curves.get(id);
    if (curve) {
      items.push(<path key={`${className}${id}`} className={className} d={curve.d} style={{ fill: 'none' }} strokeWidth={0.26} strokeLinecap="round" />);
      return;
    }
    const plus = scene.pluses.get(id);
    if (plus) {
      items.push(<circle key={`${className}${id}`} className={className} cx={plus.at[0]} cy={plus.at[1]} r={0.42} stroke="none" />);
      return;
    }
    const bracket = scene.brackets.get(id);
    if (bracket) {
      for (const [k, d] of bracket.paths.entries()) items.push(<path key={`${className}${id}-${k}`} className={className} d={d} style={{ fill: 'none' }} strokeWidth={0.3} strokeLinecap="round" strokeLinejoin="round" />);
      return;
    }
    // an orbital: its lobes, widened; the dashed line between two
    const orbital = scene.orbitals?.get(id);
    if (orbital) {
      for (const [k, lobe] of orbital.lobes.entries()) items.push(<path key={`${className}${id}-${k}`} className={className} d={lobePath(lobe, (v) => v)} strokeWidth={0.2} strokeLinejoin="round" />);
      return;
    }
    const overlap = scene.overlaps?.get(id);
    if (overlap) {
      const [p, q] = overlap.line;
      items.push(<line key={`${className}${id}`} className={className} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} strokeWidth={0.26} strokeLinecap="round" />);
      return;
    }
    const fill = scene.fills.find((f) => f.fill.id === id);
    if (fill) {
      items.push(<polygon key={`${className}${id}`} className={className} points={fill.polygon.map((p) => `${f(p[0])},${f(p[1])}`).join(' ')} stroke="none" />);
      return;
    }
    const text = scene.texts.get(id);
    if (text) {
      const b = text.box;
      items.push(<rect key={`${className}${id}`} className={className} x={b.x1 - 0.08} y={b.y1 - 0.06} width={b.x2 - b.x1 + 0.16} height={b.y2 - b.y1 + 0.12} rx={0.12} stroke="none" />);
      return;
    }
    const model = scene.models?.get(id);
    if (model) {
      const b = model.box;
      items.push(<rect key={`${className}${id}`} className={className} x={b.x1} y={b.y1} width={b.x2 - b.x1} height={b.y2 - b.y1} rx={0.2} style={{ fill: 'none' }} strokeWidth={0.12} />);
    }
  };
  // turning over a bond: what turns, washed out (its copy shows where it goes), and the axle in
  // the copy's blue over it
  const flip = editor.preview?.turning;
  if (washed) {
    if (!flip) return null;
    for (const id of flip) halo(id, 'halo wash');
    const wash = items.splice(0);
    halo(editor.preview.axle, 'halo axle');
    return (
      <>
        <g className="halos washed">{wash}</g>
        <g className="halos axle">{items}</g>
      </>
    );
  }
  // One group with one opacity, so overlapping halos never add up: what is under the pointer
  // (paler) first, the selection over it, so where they meet only the selection shows.
  // Making a bond horizontal: the bond under the pointer in the flip's blue, over the selection.
  const snapping = editor.tool.name === 'snapBond' && editor.hover?.kind === 'bond';
  // (a ring read as a chair under the pointer shows in its own colour, ChairUnder, instead of the pointer's blue)
  // (a Fischer projection's spine doesn't: its atoms are drawn on one by one, so the one pointed at shows; with the
  // Fischer tool, a click takes the whole projection, so the spine alone)
  // (a text being written in: none, the field over it shows it as chosen, with a glow of its own)
  const writing = editor.editing?.id;
  // a box or lasso being dragged: what letting go would select, paler; what is selected now only if it stays
  // (Shift adds)
  const taking = editor.preview?.taking;
  if (taking) {
    for (const id of taking) if (!(editor.preview.adding && editor.selection.has(id))) halo(id, 'halo hover');
    if (editor.preview.adding) for (const id of editor.selection) halo(id, 'halo');
    return <g className="halos" data-testid="box-taking">{items}</g>;
  }
  if (editor.hover && editor.hover.id !== writing && !editor.selection.has(editor.hover.id) && editor.tool.name !== 'text' && !flip && !snapping && !pointedChair(editor, scene) && !(editor.tool.name === 'fischer' && pointedSpine(editor, scene))) halo(editor.hover.id, 'halo hover');
  for (const id of editor.selection) if (id !== writing) halo(id, 'halo');
  if (snapping) {
    const selected = items.splice(0);
    halo(editor.hover.id, 'halo axle');
    return (
      <>
        <g className="halos">{selected}</g>
        <g className="halos axle">{items}</g>
      </>
    );
  }
  return <g className="halos">{items}</g>;
}

// Atoms with more bonds than they can have: a dashed red ring round each
// (on screen only; a colour alone looked like cobalt's or oxygen's).
function ErrorRings({ scene }) {
  const rings = [];
  for (const [id, info] of scene.atoms) {
    if (info.chem.error) rings.push(<circle key={id} className="error-ring" cx={info.pos[0]} cy={info.pos[1]} r={info.label ? 0.42 : 0.3} />);
  }
  return rings.length ? <g>{rings}</g> : null;
}

// Curved arrows whose start has no electrons to give any more (an edit took them: scene.js, curveProblem): the
// arrow broken into dashes (gaps cut in the canvas colour, so it keeps its own colour, red arrows too) and a
// dashed red ring round where it starts, as an atom with too many bonds is ringed (on screen only; the panel
// says why)
function BrokenArrows({ scene }) {
  const marks = [];
  for (const [id, drawn] of scene.curves) {
    if (!drawn.problem) continue;
    marks.push(<path key={`c${id}`} className="error-curve" d={drawn.d} />);
    if (drawn.barb) marks.push(<path key={`b${id}`} className="error-curve" d={drawn.barb} />);
    marks.push(<circle key={`t${id}`} className="error-ring" cx={drawn.shape.p0[0]} cy={drawn.shape.p0[1]} r={0.16} />);
  }
  return marks.length ? <g data-testid="broken-arrows">{marks}</g> : null;
}

// 3D models out of date (their molecule changed since they were built): a dashed frame round each, on the canvas
// only (not in pictures and files), till Update in the panel builds it again
function StaleModels({ scene }) {
  const frames = [];
  for (const [id, { box, stale }] of scene.models ?? []) {
    if (stale) frames.push(<rect key={id} className="stale-model" x={box.x1} y={box.y1} width={box.x2 - box.x1} height={box.y2 - box.y1} rx={0.2} data-testid="stale-model" />);
  }
  return frames.length ? <g>{frames}</g> : null;
}

// Names kept up to date (text.liveName, editor/liveNames.js): a dotted line under each, on the canvas only, so
// that one can tell them from text typed in
function LiveNames({ scene }) {
  const lines = [];
  for (const [id, { text, box }] of scene.texts) {
    if (text.liveName && box) lines.push(<line key={id} className="live-name" x1={box.x1} y1={box.y2 + 0.07} x2={box.x2} y2={box.y2 + 0.07} data-testid="live-name" />);
  }
  return lines.length ? <g>{lines}</g> : null;
}

// Rings read as chairs (drawn as the templates draw them or by hand, readChair), per scene: Map (each of their
// atoms and bonds -> the ring's bonds). Pointed at or an atom of one dragged, the ring lights up in the chairs'
// colour instead of the pointer's blue: nothing is drawn on the canvas for it otherwise.
const chairsOf = new WeakMap();
function chairBonds(doc, scene) {
  if (chairsOf.has(scene)) return chairsOf.get(scene);
  const byAtom = bondsByAtom(doc);
  const chairs = new Map();
  for (const ring of scene.rings) {
    if (ring.length !== 6 || !ring.every((id) => doc.atoms.has(id)) || readChair(doc, ring, byAtom).error) continue;
    const bonds = ring.map((id, i) => byAtom.get(id).find((b) => otherEnd(b, id) === ring[(i + 1) % 6])?.id).filter((id) => id != null);
    for (const id of [...ring, ...bonds]) chairs.set(id, bonds);
  }
  chairsOf.set(scene, chairs);
  return chairs;
}

// The bonds of the chair pointed at, or an atom of which is dragged (null: none): not while a bond is turned
// over or made straight, nor with the text tool.
function pointedChair(editor, scene) {
  // (a flat ring the ring flip tool would make a chair of: lit as one)
  if (editor.tool.name === 'ringFlip' && editor.preview?.lit) return editor.preview.lit;
  if (editor.tool.name === 'text' || editor.preview?.turning || (editor.tool.name === 'snapBond' && editor.hover?.kind === 'bond')) return null;
  const gesture = editor.gesture;
  const pointed = gesture?.moved && gesture.hit?.kind === 'atom' ? gesture.hit.id : editor.hover?.id;
  return pointed == null ? null : chairBonds(editor.doc, scene).get(pointed) ?? null;
}

// Fischer projections (their centres marked: chem/fischer.js), per scene: Map (each of their atoms, the groups
// on them and their bonds -> the spine's bonds). Pointed at, the spine lights up in the chairs' colour: nothing
// on the canvas says otherwise that a cross is read as a Fischer projection.
const spinesOf = new WeakMap();
function spineBonds(doc, scene) {
  if (!spinesOf.has(scene)) spinesOf.set(scene, fischerSpines(doc));
  return spinesOf.get(scene);
}

// The spine lit, { bonds, pale } (null: none): with the Fischer tool, the one a click would read (pale) or reads;
// else a Fischer projection pointed at, not while something is dragged
function pointedSpine(editor, scene) {
  if (editor.tool.name === 'fischer') return editor.preview?.kind === 'fischer' ? editor.preview : null;
  if (editor.tool.name === 'text' || editor.preview?.turning || editor.gesture?.moved) return null;
  const pointed = editor.hover?.id;
  const bonds = pointed == null ? null : spineBonds(editor.doc, scene).get(pointed);
  return bonds ? { bonds, pale: false } : null;
}

// The chair pointed at: its ring in a pastel green-teal, opaque, under the whole drawing, its highlights and ring
// fills too (a highlight, or a mark an embedding page put on an atom, stays whole over it). A Fischer projection's
// spine the same (paler: what the Fischer tool would read).
function ChairUnder({ editor, scene, scale }) {
  const chair = pointedChair(editor, scene);
  const spine = pointedSpine(editor, scene);
  // (the Fischer or zigzag tool over a molecule: how it would be drawn, see-through, a word above it)
  const note = ['fischer', 'zigzag'].includes(editor.tool.name) && editor.preview?.kind === 'place' ? editor.preview.note : null;
  if (!chair && !spine && !note) return null;
  const lines = (bonds) => bonds.map((id) => {
    const bond = scene.bonds.get(id);
    if (!bond) return null;
    const [p, q] = [scene.atoms.get(bond.bond.a).pos, scene.atoms.get(bond.bond.b).pos];
    return <line key={id} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} />;
  });
  return (
    <g className="chair-under" transform={`scale(${scale})`} strokeWidth={STYLE.highlightWidth + 0.06} strokeLinecap="round" data-testid="chair-under">
      {chair && lines(chair)}
      {spine && <g className="spine" opacity={spine.pale ? 0.6 : 1} data-testid="fischer-spine" data-pale={spine.pale ? 'true' : 'false'}>{lines(spine.bonds)}</g>}
      {spine && <SpineNote editor={editor} scene={scene} spine={spine} />}
      {note && <text className="chair-note" x={note.at[0]} y={note.at[1]} fontSize={0.3} textAnchor="middle" data-testid="fischer-note">{note.text}</text>}
    </g>
  );
}

// Above a Fischer projection's spine, pointed at: that it is read as one (so one look says it; with the Fischer
// tool, what a click does)
function SpineNote({ editor, scene, spine }) {
  // (above the whole molecule, its groups too: not on a label at the top)
  const first = scene.bonds.get(spine.bonds[0])?.bond.a;
  if (first == null) return null;
  const points = moleculeAt(editor.doc, first).map((id) => scene.atoms.get(id)?.pos).filter(Boolean);
  const top = [scene.atoms.get(first).pos[0], Math.min(...points.map((p) => p[1]))];
  const tool = editor.tool.name === 'fischer';
  const text = spine.pale ? t('Plain lines · click: Fischer projection') : tool ? t('Fischer projection · click: plain lines') : t('Fischer projection');
  return <text className="chair-note" x={top[0]} y={top[1] - 0.5} fontSize={0.3} textAnchor="middle" data-testid="fischer-note">{text}</text>;
}

// The links that keep molecules together: dashed, on screen only, when
// Settings shows them or both their atoms are selected.
function Links({ editor, scene }) {
  const lines = [];
  for (const { bond } of scene.bonds.values()) {
    if (bond.kind !== 'link' || !(scene.settings.showLinks || (editor.selection.has(bond.a) && editor.selection.has(bond.b)))) continue;
    const [p, q] = [scene.atoms.get(bond.a), scene.atoms.get(bond.b)];
    const length = Math.hypot(q.pos[0] - p.pos[0], q.pos[1] - p.pos[1]) || 1;
    const [ux, uy] = [(q.pos[0] - p.pos[0]) / length, (q.pos[1] - p.pos[1]) / length];
    const [cutP, cutQ] = [p.label ? 0.32 : 0.1, q.label ? 0.32 : 0.1];
    if (cutP + cutQ >= length) continue;
    lines.push(<line key={bond.id} className="link-line" x1={p.pos[0] + ux * cutP} y1={p.pos[1] + uy * cutP} x2={q.pos[0] - ux * cutQ} y2={q.pos[1] - uy * cutQ} />);
  }
  return lines.length ? <g>{lines}</g> : null;
}

// While a text or molecule is dragged: the places it could go (anchors,
// arrows) and the one it snaps to, with a +; under the drawing, so what
// is dragged stays in sight.
function Places({ preview, scale }) {
  if (preview?.kind !== 'slots') return null;
  const px = 1 / scale;
  return (
    <g>
      {preview.boxes.map((b, k) => <rect key={k} className="slot" x={b.x1} y={b.y1} width={b.x2 - b.x1} height={b.y2 - b.y1} rx={3 * px} />)}
      {/* the chosen place: blue, with a + (a block, or a bar in a gap of a stack on an arrow) */}
      {preview.chosen && <rect className="slot-bar" x={preview.chosen.x1} y={preview.chosen.y1} width={preview.chosen.x2 - preview.chosen.x1} height={preview.chosen.y2 - preview.chosen.y1} rx={3 * px} />}
      {preview.chosen && plusAt([(preview.chosen.x1 + preview.chosen.x2) / 2, (preview.chosen.y1 + preview.chosen.y2) / 2], 6 * px)}
      {preview.line && (() => {
        // a place inside a stack on an arrow: a thin bar in the gap, with a +
        const [x1, y1, x2, y2] = preview.line;
        const [cx, cy, length] = [(x1 + x2) / 2, (y1 + y2) / 2, Math.hypot(x2 - x1, y2 - y1)];
        return (
          <g>
            <rect className="slot-bar" transform={`translate(${cx} ${cy}) rotate(${(Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI})`}
              x={-length / 2} y={-8 * px} width={length} height={16 * px} rx={3 * px} />
            {plusAt([cx, cy], 5 * px)}
          </g>
        );
      })()}
    </g>
  );
}

// While a curved arrow is drawn: a faint line from where its electrons are to each atom they could make a new
// bond with, a dot in its middle to drop the arrow on (stronger in the pointer's direction; the one the arrow
// would end on, strongest). The lines stop short of the atoms.
function NewBonds({ gaps, px }) {
  if (!gaps?.length) return null;
  return (
    <g className="new-bonds">
      {gaps.map(({ p, q, mid, strong, active }, k) => {
        const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const cut = Math.min(0.3, length / 4) / length;
        const [x1, y1, x2, y2] = [p[0] + (q[0] - p[0]) * cut, p[1] + (q[1] - p[1]) * cut, q[0] - (q[0] - p[0]) * cut, q[1] - (q[1] - p[1]) * cut];
        return (
          <g key={k} className={active ? 'active' : strong ? 'strong' : undefined}>
            <line x1={f(x1)} y1={f(y1)} x2={f(x2)} y2={f(y2)} />
            <circle cx={f(mid[0])} cy={f(mid[1])} r={(active ? 6 : 4) * px} />
          </g>
        );
      })}
    </g>
  );
}

// Arranging a scheme by hand (the graph tool): its molecules as handles, its arrows as lines from molecule to molecule,
// the one under the pointer lit; what a molecule snaps to: the preview's guides
function GraphOverlay({ editor, scale }) {
  if (editor.tool.name !== 'graph') return null;
  const hand = toolGraph(editor);
  if (!hand) return null;
  const { nodes, edges } = hand.overlay();
  const px = 1 / scale;
  return (
    <g className="hand-graph" data-testid="hand-graph">
      {edges.map(([p, q], k) => <line key={`e${k}`} className="edge" x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} />)}
      {nodes.map(({ at, box }, k) => (
        <g key={`n${k}`} className={`node${editor.tool.over === k || editor.gesture?.node === k ? ' on' : ''}${editor.tool.picked?.has(nodeKey(hand.graph.nodes[k])) ? ' picked' : ''}`}>
          <rect x={box.minX - 4 * px} y={box.minY - 4 * px} width={box.maxX - box.minX + 8 * px} height={box.maxY - box.minY + 8 * px} rx={8 * px} />
          <circle cx={at[0]} cy={at[1]} r={6 * px} />
        </g>
      ))}
    </g>
  );
}

// The touch layout (pointer.js): what a mouse finds by hovering, shown while the tool is on, faint (a finger has no
// hover): where a curved arrow can start, or end once its start is tapped; a reaction arrow's tail and middle
// A finger's double tap (Canvas: onPointerUp): two taps this soon and this near, in screen px; a third as near soon
// after: the reaction row (select.js)
const DOUBLE_TAP = { ms: 400, px: 32 };
// Two fingers tapped twice (undo): each tap down this short, ms, the second this soon after the first
const TWO_TAP = { hold: 300, between: 450 };

// (a mouse: the reaction arrow tool's targets this near the pointer, px; a finger can't hover: all of them)
const TARGETS_NEAR = 150;
// a diamond round `p`, `r` across: an arrow's middle (where side arcs go, where it bends)
const diamond = (p, r) => `${f(p[0])},${f(p[1] - r)} ${f(p[0] + r)},${f(p[1])} ${f(p[0])},${f(p[1] + r)} ${f(p[0] - r)},${f(p[1])}`;

function Targets({ editor, scale }) {
  const px = 1 / scale;
  // (the reaction arrow tool: before a drag and while it draws, where it can start or end: arrowTargets)
  if (editor.tool.name === 'rxn') {
    const from = editor.gesture?.moved ? editor.gesture.point : editor.pointer;
    const targets = arrowTargets(editor).filter(({ at }) => COARSE || (from && Math.hypot(at[0] - from[0], at[1] - from[1]) * scale < TARGETS_NEAR));
    return (
      <g className="touch-targets" data-testid="touch-targets">
        {targets.map(({ at, kind, on }, k) => (kind === 'middle'
          ? <polygon key={k} className={`mid${on ? ' on' : ''}`} points={diamond(at, 7 * px)} />
          : <circle key={k} className={`${kind}${on ? ' on' : ''}`} cx={at[0]} cy={at[1]} r={7 * px} />))}
      </g>
    );
  }
  if (!COARSE || editor.gesture?.moved) return null;
  if (editor.tool.name === 'curve') {
    const { atoms, bonds, gaps } = curveTargets(editor);
    return (
      <g className="touch-targets" data-testid="touch-targets">
        {atoms.map((p, k) => <circle key={`a${k}`} cx={p[0]} cy={p[1]} r={13 * px} />)}
        {bonds.map((p, k) => <circle key={`b${k}`} cx={p[0]} cy={p[1]} r={7 * px} />)}
        {gaps.map((p, k) => <circle key={`g${k}`} className="gap" cx={p[0]} cy={p[1]} r={5 * px} />)}
      </g>
    );
  }
  return null;
}

function Preview({ preview, scale }) {
  if (!preview) return null;
  const px = 1 / scale;
  switch (preview.kind) {
    case 'rect':
      return <rect className={`rubber${preview.erase ? ' erase' : ''}`} x={preview.x1} y={preview.y1} width={preview.x2 - preview.x1} height={preview.y2 - preview.y1} rx={4 * px} />;
    case 'lasso':
      return <polygon className="rubber" points={preview.points.map((p) => `${f(p[0])},${f(p[1])}`).join(' ')} />;
    case 'curve':
      return (
        <>
        <NewBonds gaps={preview.gaps} px={px} />
        <g className="curve-preview">
          <path d={preview.d} fill="none" strokeWidth={0.05} strokeLinecap="round" />
          {preview.barb
            ? <path d={preview.barb} fill="none" strokeWidth={0.05} strokeLinecap="round" strokeLinejoin="round" />
            : <polygon points={preview.head.map((p) => `${f(p[0])},${f(p[1])}`).join(' ')} strokeWidth={0.012} />}
        </g>
        </>
      );
    case 'slots':
      return null; // (drawn under the drawing: Places)
    case 'anchor':
      // a reaction arrow's middle: drag from it (an arc going out) or to it (one going in)
      return <circle className="anchor" cx={preview.at[0]} cy={preview.at[1]} r={7 * px} />;
    case 'place':
      // (the side arc a click on an arrow's middle would put there: the ghost, Ghost; the middle marked too)
      return preview.anchor ? <circle className="anchor" cx={preview.anchor[0]} cy={preview.anchor[1]} r={7 * px} /> : null;
    case 'lines':
      return (
        <g className={`ghost${preview.faint ? ' faint' : ''}`}>
          {preview.lines.map(([x1, y1, x2, y2], k) => <line key={k} x1={x1} y1={y1} x2={x2} y2={y2} />)}
        </g>
      );
    case 'ghost': {
      const polygon = <polygon className="ghost" points={preview.polygon.map((p) => `${f(p[0])},${f(p[1])}`).join(' ')} />;
      if (!preview.bond) return polygon;
      // a ring hung on an atom: the bond it hangs by too
      const [x1, y1, x2, y2] = preview.bond;
      return <>{polygon}<g className="ghost"><line x1={x1} y1={y1} x2={x2} y2={y2} /></g></>;
    }
    case 'overlap': {
      // a lobe dragged onto another orbital: the dashed line it will draw between them
      if (!preview.line) return null;
      const [p, q] = preview.line;
      return <line className="curve-preview" x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} strokeWidth={0.05} strokeDasharray="0.1 0.08" strokeLinecap="round" />;
    }
    case 'pull': {
      const [p, q] = [preview.from, preview.to];
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const n = [-(q[1] - p[1]) * 0.3, (q[0] - p[0]) * 0.3];
      return (
        <>
          <NewBonds gaps={preview.gaps} px={px} />
          <path className="pull" d={`M${f(p[0])} ${f(p[1])} Q${f(mid[0] + n[0])} ${f(mid[1] + n[1])} ${f(q[0])} ${f(q[1])}`} />
        </>
      );
    }
    default:
      return null;
  }
}

// A see-through copy of a template under the pointer, in screen pixels;
// `tint`: all in blue (where a part turned over a bond goes). Drawn in the drawing's settings and style (`settings`,
// `style`: charges circled, lone pairs as bars, its line widths), as it will look once put down.
const ghosts = new WeakMap(); // template drawing -> { scale, markup }
const TINT = { light: '#1f5fe0', dark: '#6f9dff' }; // a saturated blue of the theme (--turned in app.css)
function Ghost({ preview, view, dark, settings: given = DEFAULT_SETTINGS, style = null }) {
  if (!preview.at) return null; // (nowhere yet: shown once the pointer comes over the canvas)
  let ghost = ghosts.get(preview.doc);
  const look = JSON.stringify([given, style]);
  if (!ghost || ghost.scale !== view.scale || ghost.dark !== dark || ghost.look !== look) {
    const doc = structuredClone(preview.doc);
    if (style) doc.style = structuredClone(style);
    else delete doc.style;
    const xs = [...doc.atoms.values()].map((a) => a.x);
    const ys = [...doc.atoms.values()].map((a) => a.y);
    // (`middle`: where the click puts it, given by the tool placing it; else the atoms' middle, which the turning
    // previews give `at` by)
    const [cx, cy] = preview.middle ?? (xs.length ? [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2] : [0, 0]);
    moveObjects(doc, [...doc.atoms.keys(), ...freeIds(doc)], -cx, -cy); // (with an arrow: a ring flip's other chair beside)
    const settings = preview.tint ? { ...given, colorMode: 'mono', ink: TINT[dark ? 'dark' : 'light'] } : given;
    if (preview.tint) for (const object of [...doc.atoms.values(), ...doc.bonds.values()]) object.color = null;
    ghost = { scale: view.scale, dark, look, markup: sceneMarkup(buildScene(doc, settings), view.scale, { dark: dark && !preview.tint }) };
    ghosts.set(preview.doc, ghost);
  }
  const [x, y] = [preview.at[0] * view.scale + view.tx, preview.at[1] * view.scale + view.ty];
  return <g className={`ghost-copy${preview.tint ? ' tinted' : ''}`} transform={`translate(${f(x)} ${f(y)})`} dangerouslySetInnerHTML={{ __html: ghost.markup }} />;
}

// Previews in screen pixels (counts, angles), drawn outside the zoomed group.
function ScreenPreview({ preview, view, dark, settings, style }) {
  if (preview?.kind === 'place') return <Ghost preview={preview} view={view} dark={dark} settings={settings} style={style} />;
  // a count or an angle; or a hint beside a curved arrow being drawn ("Shift: to a new bond")
  const badge = preview?.kind === 'badge' ? preview : preview?.kind === 'angle' ? { at: preview.centre, text: preview.text } : preview?.hint;
  if (!badge) return null;
  const [x, y] = [badge.at[0] * view.scale + view.tx, badge.at[1] * view.scale + view.ty];
  const width = 10 + badge.text.length * 7;
  return (
    <g className={`badge${preview.hint === badge ? ' hint' : ''}`} transform={`translate(${f(x)} ${f(y)})`} data-testid={preview.hint === badge ? 'new-bond-hint' : undefined}>
      <rect x={preview.hint === badge ? 0 : -width / 2} y={-10} width={width} height={20} rx={10} />
      <text textAnchor={preview.hint === badge ? 'start' : 'middle'} x={preview.hint === badge ? 8 : 0} y={4}>{badge.text}</text>
    </g>
  );
}

function SelectionFrame({ editor, scale }) {
  if (editor.tool.name !== 'select' || (editor.gesture && editor.gesture.mode !== 'arrowEnd')) return null;
  const px = 1 / scale;
  // the ends of selected reaction arrows can be dragged
  // (its middle a diamond: dragged across, it bends; a forked or merging one's stem's middle, where its side arcs go,
  // shown so, not dragged)
  const ends = [...arrowHandles(editor).map(({ id, end, branch, point }) => (end === 'bend'
    ? <polygon key={`${id}-bend`} className="handle mid" points={diamond(point, 6 * px)} />
    : <circle key={`${id}-${end}-${branch ?? ''}`} className="handle" cx={point[0]} cy={point[1]} r={5 * px} />)),
  ...(editor.gesture ? [] : editor.selected('arrows').map((id) => editor.doc.arrows.get(id)).filter((a) => a && isJunction(a))
    .map((a) => <polygon key={`${a.id}-stem`} className="handle mid fixed" points={diamond(arrowFrame(a).mid, 5 * px)} />))];
  const box = selectionBox(editor);
  if (!box || editor.selection.size < 2 || editor.gesture) return <g>{ends}</g>;
  const handle = rotationHandle(editor);
  // (a group selected: its outline stands for the selection's box, GroupOutlines; the handle's stalk reaches it)
  const group = selectedGroup(editor);
  const top = group === null ? box.y1 : groupBoxes(editor).get(group)?.y1 ?? box.y1;
  return (
    <g>
      {ends}
      {group === null && <rect className="sel-box" x={box.x1} y={box.y1} width={box.x2 - box.x1} height={box.y2 - box.y1} rx={6 * px} />}
      {handle && (
        <>
          <line className="sel-box" x1={handle.point[0]} y1={handle.point[1] + 6 * px} x2={handle.point[0]} y2={Math.max(top, handle.point[1] + 6 * px)} />
          <circle className="handle" cx={handle.point[0]} cy={handle.point[1]} r={6 * px} />
        </>
      )}
    </g>
  );
}

// Groups seen (grouping.js): while Ctrl is held with the select tool, every group outlined, boxes in boxes where
// they are nested, the one a Ctrl+click would pick (under the pointer) stronger; and the group that is what is
// selected (picked by Ctrl+click, just made by Ctrl+G) outlined while it is
function GroupOutlines({ editor, scale }) {
  if (editor.tool.name !== 'select' || editor.gesture || !editor.doc.groups?.size) return null;
  const showing = editor.ctrlHeld;
  const chosen = selectedGroup(editor);
  if (!showing && chosen === null) return null;
  const boxes = groupBoxes(editor);
  const under = showing && editor.hover ? groupUnder(editor, editor.hover.id) : null;
  const shown = showing ? [...boxes.keys()] : [chosen];
  return (
    <g data-testid="group-outlines">
      {shown.filter((id) => boxes.has(id)).sort((a, b) => boxes.get(b).depth - boxes.get(a).depth).map((id) => {
        const box = boxes.get(id);
        const kind = id === under ? ' under' : id === chosen ? ' chosen' : '';
        return <rect key={id} className={`group-box${kind}`} x={box.x1} y={box.y1} width={box.x2 - box.x1} height={box.y2 - box.y1} rx={8 / scale}
          data-testid={id === under ? 'group-outline' : id === chosen ? 'group-chosen' : undefined} />;
      })}
    </g>
  );
}

// Characters a chemist types that a keyboard hasn't, in groups (the
// characters menu of the text window), and the alignments of a text's lines.
const CHARACTERS = [
  [() => t('Greek letters'), 'αβγδεζηθικλμνξπρστυφχψω'],
  [() => t('Capital Greek letters'), 'ΓΔΘΛΞΠΣΦΨΩ'],
  [() => t('Arrows'), '→←↔⇌⇄↑↓'],
  [() => t('Signs'), '°±×·•‡−′″≈≠≤≥∞‰'],
];
const ALIGNS = { left: 'alignLeft', center: 'alignCentre', right: 'alignRight' }; // (the menu: from the left at the bottom, on its button)
const plainTyping = { shift: 0, bold: false, italic: false };
const CHARACTERS_HEIGHT = 340; // (about: the characters menu, for whether it fits under the window)

// Writing a text: what is typed stays plain. The window above it, one row:
// Formula formats the selection (or, with nothing selected, all of it) as
// a formula (H2SO4, CO32−, [SiF6]2−), Plain takes all formatting off; x₂,
// x², B and I (Ctrl+, Ctrl+. Ctrl+B Ctrl+I) change the selection, or with
// nothing selected what is typed next; the alignment of its lines and the
// characters (°, Greek letters, arrows) open small menus. Kept as markup in
// the drawing (richText.js).
function TextEditor({ editor }) {
  const ref = useRef(null);
  const [typing, setTyping] = useState(plainTyping); // how what is typed next is formatted
  const [align, setAlign] = useState(null); // as set here (null: as it was)
  const [menu, setMenu] = useState(null); // the open menu: 'align', 'characters' or none
  const [upwards, setUpwards] = useState(false); // the characters menu over the window (no room under it, above the bottom bar)
  const [size, setSize] = useState(1); // the text's size, a factor of the style's text size
  const [family, setFamily] = useState(null); // 'sans', 'serif', or null: the style's
  const editing = editor.editing;
  // The text tools clear of the panels and bars (the selection's panel on the right, the bars) and inside the window:
  // over the field if there is room, else under it; moved sideways off a panel in the way. { dx (px from where they
  // would stand), y (their top, px) }, or null before they are measured.
  const toolsRef = useRef(null);
  const [toolsPlace, setToolsPlace] = useState(null);
  useLayoutEffect(() => {
    const tools = toolsRef.current;
    const field = ref.current;
    if (!tools || !field) return;
    const t = tools.getBoundingClientRect();
    const f = field.getBoundingClientRect();
    const [w, h] = [t.width, t.height];
    const base = t.left - (toolsPlace?.dx ?? 0);
    const panels = [...document.querySelectorAll('.inspector, .topbar, .topright, .rail, .dock')]
      .map((element) => element.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const GAP = 8;
    const fit = (y) => {
      let x = base;
      for (let round = 0; round < 3; round++) {
        const inWay = panels.find((p) => x < p.right + GAP && x + w > p.left - GAP && y < p.bottom && y + h > p.top);
        if (!inWay) break;
        // beside it, on the side towards the window's middle first; the other side if that one has no room
        const [before, after] = [inWay.left - GAP - w, inWay.right + GAP];
        const fits = (at) => at >= GAP && at + w <= window.innerWidth - GAP;
        const first = (inWay.left + inWay.right) / 2 > x + w / 2 ? before : after;
        x = fits(first) ? first : fits(first === before ? after : before) ? (first === before ? after : before) : first;
      }
      x = Math.max(GAP, Math.min(window.innerWidth - GAP - w, x));
      const clear = y >= GAP && y + h <= window.innerHeight - GAP && !panels.some((p) => x < p.right && x + w > p.left && y < p.bottom && y + h > p.top);
      return { x, y, clear };
    };
    const above = fit(f.top - 6 - h);
    const chosen = above.clear ? above : [fit(f.bottom + 6)].find((below) => below.clear) ?? above;
    const next = { dx: chosen.x - base, y: chosen.y };
    if (!toolsPlace || Math.abs(next.dx - toolsPlace.dx) > 0.5 || Math.abs(next.y - toolsPlace.y) > 0.5) setToolsPlace(next);
  });
  useEffect(() => {
    if (!editing || !ref.current) return;
    const model = modelOf(editing.value ?? '');
    writeModel(ref.current, model);
    ref.current.focus();
    select(ref.current, model.length);
    setTyping(plainTyping);
    setAlign(null);
    setMenu(null);
    setSize(editing.size > 0 ? editing.size : 1);
    setFamily(editing.family ?? null);
  }, [editing]);
  // The on-screen keyboard come up (the page made shorter: index.html, interactive-widget): the text typed kept in
  // sight above it and the bottom bar, the drawing moved up as far as needed
  useEffect(() => {
    if (!editing) return undefined;
    const keepInSight = () => {
      const box = ref.current?.getBoundingClientRect();
      const dock = document.querySelector('.dock')?.getBoundingClientRect();
      if (!box) return;
      const limit = (dock && dock.height ? dock.top : window.innerHeight) - 12;
      if (box.bottom > limit) editor.setView({ ty: editor.view.ty - (box.bottom - limit) });
    };
    window.addEventListener('resize', keepInSight);
    return () => window.removeEventListener('resize', keepInSight);
  }, [editing]);
  // typing: plain characters, put in by the model (not into a neighbouring <sub>);
  // the browser's own beforeinput (React's onBeforeInput is another event)
  const insertRef = useRef(null);
  const commitRef = useRef(null);
  const typingRef = useRef(typing);
  typingRef.current = typing;
  const composing = useRef(null); // a word an on-screen keyboard is composing: { start, before, marks: [{ at, typing }] }
  const putComposedRef = useRef(null);
  const typeHereRef = useRef(null);
  const afterWord = useRef(null); // what x₂, x², B, I said halfway through a composed word: typed so once it ends
  // (the caret away a moment after a format tapped in the touch layout, toggle: { timer, finish }; a key or a typed
  // character meanwhile ends the moment first, so that it goes where the caret was, not to the start)
  const parked = useRef(null);
  const unpark = () => {
    const away = parked.current;
    if (!away) return;
    clearTimeout(away.timer);
    away.finish();
  };
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const typed = (e) => {
      if (e.inputType !== 'insertCompositionText') unpark();
      // (an on-screen keyboard's Enter, sent as an input, not as a key: as Enter, the text finished; its line break,
      // as Shift+Enter, a new line)
      if (e.inputType === 'insertParagraph') {
        e.preventDefault();
        commitRef.current?.();
        return;
      }
      if (e.inputType === 'insertLineBreak') {
        e.preventDefault();
        insertRef.current?.('\n');
        return;
      }
      if (e.inputType !== 'insertText' || !e.data) return;
      e.preventDefault();
      insertRef.current?.(e.data, true);
    };
    // An on-screen keyboard (Gboard) types a word by composing it: the browser writes it in itself, its beforeinput
    // can't be taken, and the field mustn't be written while it lasts (the keyboard loses the word). It may take up
    // the word before the caret again (typing on after it without a space), and write all of it in anew. So: where
    // the word it composes starts and what was there, with its formatting (the first beforeinput's target range);
    // once it is put in (compositionend, or the text finished first), what was there keeps its formatting and what
    // was typed gets what x₂, x², B, I said as it was typed (composing.marks: a button tapped halfway through the
    // word, x then x² then 2, formats from there on), not what the browser gave it (the format beside it).
    const started = () => {
      afterWord.current = null;
      composing.current = { start: null, before: [], marks: [{ at: 0, typing: typingRef.current }] };
    };
    const composed = (e) => {
      if (e.inputType !== 'insertCompositionText') return;
      if (!composing.current) started();
      const word = composing.current;
      if (word.start !== null) return;
      const range = offsetsIn(element, e.getTargetRanges?.()[0]) ?? selectionIn(element) ?? { start: readModel(element).length, end: readModel(element).length };
      word.start = range.start;
      word.before = readModel(element).slice(range.start, range.end);
    };
    const ended = () => {
      const word = composing.current;
      composing.current = null;
      const how = afterWord.current;
      afterWord.current = null;
      const finish = () => {
        if (!element.isConnected) return; // (the text finished meanwhile: commit put the word in)
        if (word) putComposedRef.current?.(word);
        if (word?.later) {
          writeModel(element, readModel(element));
          select(element, word.end);
        }
        if (how) typeHereRef.current?.(how);
        imeLog(`word put in${how ? ', typing on formatted' : ''}`);
      };
      // (a format tapped mid-word, toggle: the caret left elsewhere a moment, so that the keyboard sees it moved)
      if (word?.later) setTimeout(finish, 60);
      else finish();
    };
    // (a key of a keyboard, a tablet's: the caret back first, before the key does what it does there; not an
    // on-screen keyboard's composing, 229, which the caret's moment away is for, nor a modifier alone)
    const keyed = (e) => {
      if (e.isComposing || e.keyCode === 229 || ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Unidentified'].includes(e.key)) return;
      unpark();
      // (Backspace or ← right after an empty run of typeHere: the run gone first, so that the key acts on the
      // character before it, not on the invisible space; what is typed next keeps its format, typingRef)
      if (e.key === 'Backspace' || e.key === 'ArrowLeft') {
        const selection = window.getSelection();
        const node = selection?.anchorNode;
        if (selection?.isCollapsed && node?.nodeType === Node.TEXT_NODE && node.textContent[selection.anchorOffset - 1] === '\u200b') {
          const at = selectionIn(element)?.start;
          writeModel(element, readModel(element));
          if (at !== undefined) select(element, at);
        }
      }
    };
    element.addEventListener('keydown', keyed);
    element.addEventListener('beforeinput', composed);
    element.addEventListener('beforeinput', typed);
    element.addEventListener('compositionstart', started);
    element.addEventListener('compositionend', ended);
    return () => {
      element.removeEventListener('keydown', keyed);
      element.removeEventListener('beforeinput', composed);
      element.removeEventListener('beforeinput', typed);
      element.removeEventListener('compositionstart', started);
      element.removeEventListener('compositionend', ended);
    };
  }, [editing]);
  if (!editing) return null;
  const { scale, tx, ty } = editor.view;
  const shownAlign = align ?? editing.align ?? editing.auto ?? 'left';
  // the model changed here: drawn again, the selection (or caret) put back
  const redraw = (next, start, end = start) => {
    writeModel(ref.current, next);
    select(ref.current, start, end);
  };
  // a word the keyboard composed, put in: formatted (see composing above)
  const putComposed = (word) => {
    if (word.start === null) return;
    const model = readModel(ref.current);
    const end = word.end ?? selectionIn(ref.current)?.end ?? model.length;
    if (end <= word.start) return;
    const toggled = word.marks.filter((mark) => mark.at > 0);
    const formatOf = (k) => word.marks.reduce((now, mark) => (k >= mark.at ? mark.typing : now), word.marks[0].typing);
    let changed = false;
    const next = model.map((c, i) => {
      const k = i - word.start;
      if (k < 0 || i >= end || c.ch === '\n') return c;
      // (what was there and is again, no button tapped before it: as it was)
      const old = word.before[k];
      const want = old && old.ch === c.ch && toggled.every((mark) => k < mark.at) ? old : { ch: c.ch, ...formatOf(k) };
      if (Object.keys(plainTyping).some((key) => (c[key] || false) !== (want[key] || false))) changed = true;
      return { ...c, ...plainTyping, ...want, ch: c.ch };
    });
    if (changed) redraw(next, end);
  };
  putComposedRef.current = putComposed;
  // typed text (formatted as the buttons say) and pasted text (plain)
  const insert = (text, typed = false) => {
    const current = readModel(ref.current); // (deleting is the browser's own: read what is there)
    const range = selectionIn(ref.current) ?? { start: current.length, end: current.length };
    const added = [...text.replace(/\r/g, '')].map((ch) => ({ ch, ...(typed && ch !== '\n' ? typingRef.current : plainTyping) }));
    redraw([...current.slice(0, range.start), ...added, ...current.slice(range.end)], range.start + added.length);
  };
  insertRef.current = insert;
  // the selection (still selected after), or with nothing selected all of it (the caret where it was)
  const format = (how) => {
    const model = readModel(ref.current);
    const range = selectionIn(ref.current);
    if (range && range.end > range.start) redraw(formatPart(model, range.start, range.end, how), range.start, range.end);
    else redraw(formatPart(model, 0, model.length, how), range?.start ?? model.length);
  };
  // x₂, x², B, I: the selection given it (again: taken off), or what is typed next
  const toggle = (kind) => {
    const range = selectionIn(ref.current);
    if (range && range.end > range.start) {
      redraw(togglePart(readModel(ref.current), range.start, range.end, kind), range.start, range.end);
    } else {
      const now = typingRef.current;
      const next = kind === 'sub' || kind === 'sup' ? { ...now, shift: now.shift === kind ? 0 : kind } : { ...now, [kind]: !now[kind] };
      typingRef.current = next;
      setTyping(next);
      if (!COARSE || !range) {
        if (composing.current && range && composing.current.start !== null) composing.current.marks.push({ at: Math.max(0, range.start - composing.current.start), typing: next });
        return;
      }
      // The touch layout: what is typed next drawn in its format as it is typed. An on-screen keyboard (Gboard) types
      // a word by composing it, which the field mustn't be written into, and remembers the last word it typed, which
      // it takes up again when typing goes on there (written over the empty run of typeHere: that word in twice). So
      // the caret moved away and back (as a tap elsewhere would): the browser tells the keyboard, which ends the word
      // it is composing (compositionend: the word put in, formatted as composing.marks say) and forgets its last one;
      // then the caret put in an empty run of the new format (typeHere). Not by taking the focus away and giving it
      // back: the keyboard isn't told, and keeps its word.
      const back = range.start;
      const word = composing.current;
      if (word) {
        if (word.start !== null) word.marks.push({ at: Math.max(0, back - word.start), typing: next });
        word.end = back;
        word.later = true;
        afterWord.current = next;
        imeLog(`${kind} tapped mid-word`);
      } else {
        writeModel(ref.current, readModel(ref.current)); // (an empty run of an earlier tap gone: the offsets as drawn)
        imeLog(`${kind} tapped`);
      }
      unpark(); // (an earlier tap's moment ended first: two taps in a row)
      select(ref.current, 0);
      const finish = () => {
        parked.current = null;
        const element = ref.current;
        if (!element?.isConnected) return;
        if (!word) {
          select(element, back);
          typeHere(next);
        } else if (composing.current === word) {
          // (the word not ended after all: it goes on, formatted once it is; the caret by the field as drawn, an empty
          // run's zero-width space in it counted)
          select(element, drawnOffset(element, back));
          delete word.end;
          delete word.later;
          if (afterWord.current === next) afterWord.current = null;
          imeLog('the word goes on (no compositionend)');
        }
      };
      parked.current = { finish, timer: setTimeout(finish, 60) };
    }
  };
  // What is typed next shown in its format as it is typed: the caret put inside an empty run of that format (a
  // zero-width space, not a character of the model: richText.js), so that a word a keyboard composes, which the
  // browser writes in itself where the caret is, is drawn so from its first letter (else as the text beside it,
  // formatted only once the word is put in). The touch layout's only: keys of a keyboard come as beforeinput, insert
  // formats them, and no empty run is left behind for a selection to land in.
  const typeHere = (how) => {
    const model = readModel(ref.current);
    const at = selectionIn(ref.current)?.start ?? model.length;
    writeModel(ref.current, [...model.slice(0, at), { ch: '\u200b', ...how }, ...model.slice(at)]);
    select(ref.current, at + 1);
  };
  typeHereRef.current = typeHere;
  // A text finished with no indices of its own, its words that read as formulas (H2SO4, NH4+: chem/formulaText.js)
  // written as formulas, a step of its own (Ctrl+Z: as typed). Not when only its formatting was taken off (Plain):
  // its characters the same as before.
  const autoFormula = (id, text, before) => {
    const model = modelOf(text);
    const chars = model.map((c) => c.ch).join('');
    if (model.some((c) => c.shift) || chars === before) return;
    const words = formulaWords(chars);
    if (!words.length) return;
    const formatted = words.reduceRight((m, { start, end }) => formatPart(m, start, end, 'chem'), model);
    editor.change((doc) => {
      if (doc.texts.has(id)) doc.texts.get(id).text = markupOf(formatted);
    });
    editor.say(t('{words}: written as a formula (Ctrl+Z: as typed)', { words: words.map(({ start, end }) => chars.slice(start, end)).join(', ') }));
  };
  const commit = () => {
    // (finished while the keyboard still composed a word, Enter or a tap elsewhere: that word formatted first)
    if (composing.current) {
      putComposed(composing.current);
      composing.current = null;
    }
    const text = markupOf(readModel(ref.current)).replace(/\s+$/, '');
    const newAlign = align ?? editing.align;
    // (its size and font: kept only where not the style's)
    const look = { size: Math.abs(size - 1) > 1e-6 ? size : undefined, family: family ?? undefined };
    const lookChanged = look.size !== (editing.size > 0 && editing.size !== 1 ? editing.size : undefined) || look.family !== (editing.family ?? undefined);
    editor.editing = null;
    if (editing.id !== null) {
      if (!text) editor.change((doc) => doc.texts.delete(editing.id));
      else if (text !== editing.value || newAlign !== editing.align || lookChanged) {
        let unnamed = false; // (a live name typed over: plain text from now on, said so)
        editor.change((doc) => {
          const changed = doc.texts.get(editing.id);
          if (changed.liveName && text !== editing.value) {
            delete changed.liveName;
            unnamed = true;
          }
          changed.text = text;
          if (editing.bold) delete changed.bold; // (its bold is in the text now: editText)
          if (newAlign) changed.align = newAlign;
          for (const key of ['size', 'family']) {
            if (look[key] === undefined) delete changed[key];
            else changed[key] = look[key];
          }
        });
        if (unnamed) editor.say(t('The name is plain text now: it no longer follows its molecule.'), 'info', 8000, [{ label: t('Undo'), run: () => editor.undo() }]);
        else autoFormula(editing.id, text, modelOf(editing.value ?? '').map((c) => c.ch).join(''));
      } else editor.emit();
    } else if (text) {
      let made = null;
      editor.change((doc) => {
        const id = doc.nextId++;
        made = id;
        doc.texts.set(id, { id, x: editing.x, y: editing.y, text, color: null, ...(newAlign && { align: newAlign }), ...(look.size && { size: look.size }), ...(look.family && { family: look.family }) });
        putTypedText(editor, doc, doc.texts.get(id)); // (typed where a molecule's or an arrow's text goes: put there)
      });
      if (made !== null) autoFormula(made, text, null);
    } else {
      editor.emit();
    }
  };
  commitRef.current = commit;
  const fontPx = Math.max(12, STYLE.textFont * size * scale);
  // the size in points as the drawing's style has its texts (a factor of them kept: they follow the style)
  const stylePt = STYLE.textFont * STYLE.exportScale * 0.75;
  const shownPt = Math.round(stylePt * size * 2) / 2;
  // the field's text on the drawn text, as it is aligned: from its left edge, by its middle (a short centred text,
  // on an arrow or under a molecule, stood off to the right in the wider field) or from its right edge; the field
  // grows that way as one types (its padding and border: 9 px)
  const box = editing.box;
  const [edge, shift, pad] = {
    left: [box ? box.x1 : editing.x, 0, -9],
    center: [box ? (box.x1 + box.x2) / 2 : editing.x, -50, 0],
    right: [box ? box.x2 : editing.x, -100, 9],
  }[shownAlign] ?? [editing.x, 0, -9];
  const [left, top] = [edge * scale + tx + pad, editing.y * scale + ty - fontPx * 1.15];
  // (a press on the window keeps the selection and the editor open)
  const keep = (e) => e.preventDefault();
  const button = (kind, label, title, on) => (
    <button type="button" className={`btn${on ? ' on' : ''}`} onClick={() => toggle(kind)} data-testid={`text-${kind}`} title={title}>{label}</button>
  );
  return (
    <>
      <div ref={toolsRef} className="glass text-tools" onMouseDown={keep}
        style={toolsPlace ? { left, top: toolsPlace.y, transform: `translate(calc(${shift}% + ${toolsPlace.dx}px), 0)` } : { left, top: top - 6, transform: `translate(${shift}%, -100%)` }}>
        <button type="button" className="btn" onClick={() => format('chem')} data-testid="text-chem"
          title={t('Format as a chemical formula, the selected part or with nothing selected all of it: digits after letters as subscripts, a charge at the end as a superscript (H2SO4, CO32-, [SiF6]2-; also CO_3^2-). For the rest, x₂ and x²')}>
          <span>H<sub>2</sub>O</span><span className="label">{t('Formula')}</span>
        </button>
        <button type="button" className="btn" onClick={() => format('plain')} data-testid="text-plain"
          title={t('Take the formatting off, the selected part or with nothing selected all of it')}>
          <span className="label">{t('Plain')}</span>
        </button>
        <span className="sep" />
        {button('sub', <span>x<sub>2</sub></span>, t('Subscript (Ctrl+,): the selected part, or what you type next'), typing.shift === 'sub')}
        {button('sup', <span>x<sup>2</sup></span>, t('Superscript (Ctrl+.): the selected part, or what you type next'), typing.shift === 'sup')}
        {button('bold', <b>B</b>, t('Bold (Ctrl+B): the selected part, or what you type next'), typing.bold)}
        {button('italic', <i className="serif">I</i>, t('Italic (Ctrl+I): the selected part, or what you type next'), typing.italic)}
        {/* (a new line: Shift+Enter, which an on-screen keyboard can't type; Enter finishes the text) */}
        <button type="button" className="btn" onClick={() => insert('\n')} data-testid="text-newline" title={t('New line (Shift+Enter)')}>↵</button>
        <span className="sep" />
        {/* the whole text's font and size (the style's unless set here): Aa in the font it is, a click the other */}
        <button type="button" className="btn" data-testid={(family ?? STYLE.family) === 'serif' ? 'text-sans' : 'text-serif'}
          title={(family ?? STYLE.family) === 'serif' ? t('Serif font (Times New Roman); click: sans-serif (Arial)') : t('Sans-serif font (Arial); click: serif (Times New Roman)')}
          onClick={() => {
            const next = (family ?? STYLE.family) === 'serif' ? 'sans' : 'serif';
            setFamily(next === STYLE.family ? null : next);
          }}><span style={{ fontFamily: FONTS[family ?? STYLE.family] }}>Aa</span></button>
        <input className="text-size" type="number" min={2} max={72} step={0.5} value={shownPt} data-testid="text-size"
          title={t('Size in points (as the drawing style has its texts: {pt} pt)', { pt: Math.round(stylePt * 2) / 2 })}
          onMouseDown={(e) => e.stopPropagation()}
          onBlur={(e) => {
            // (from the size to elsewhere than the text or its window: the text done, as a click elsewhere does)
            if (e.relatedTarget === ref.current || toolsRef.current?.contains(e.relatedTarget)) return;
            commit();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              ref.current?.focus();
            }
          }}
          onChange={(e) => {
            const pt = Number(e.target.value);
            if (pt > 0) setSize(Math.min(8, Math.max(0.2, pt / stylePt)));
          }} />
        <span className="sep" />
        <div className="menu-holder">
          <button type="button" className={`btn align-button${menu === 'align' ? ' toggled' : ''}`} onClick={() => setMenu(menu === 'align' ? null : 'align')} data-testid="text-align"
            title={t('Lines: from the left, centred or from the right')}>
            {icons[ALIGNS[shownAlign]]}<span className="caret">▾</span>
          </button>
          {menu === 'align' && (
            <div className="glass text-menu align-menu">
              {Object.entries(ALIGNS).reverse().map(([value, icon]) => (
                <button key={value} type="button" className={`btn${shownAlign === value ? ' toggled' : ''}`} data-testid={`text-align-${value}`}
                  title={{ left: t('Lines from the left'), center: t('Lines centred'), right: t('Lines from the right') }[value]}
                  onClick={() => {
                    setAlign(value);
                    setMenu(null);
                  }}>
                  {icons[icon]}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="menu-holder">
          <button type="button" className={`btn${menu === 'characters' ? ' toggled' : ''}`} data-testid="text-characters"
            onClick={(e) => {
              const below = document.querySelector('.dock')?.getBoundingClientRect().top ?? window.innerHeight;
              setUpwards(e.currentTarget.getBoundingClientRect().bottom + CHARACTERS_HEIGHT > below);
              setMenu(menu === 'characters' ? null : 'characters');
            }}
            title={t('Characters: Greek letters, arrows, °, ±, ‡ …')}>
            <span>αΔ°</span><span className="caret">▾</span>
          </button>
          {menu === 'characters' && (
            <div className={`glass text-menu characters-menu${upwards ? ' upwards' : ''}`}>
              {CHARACTERS.map(([group, chars]) => (
                <div key={chars} className="group">
                  <div className="group-name">{group()}</div>
                  <div className="chars">
                    {[...chars].map((ch) => (
                      <button key={ch} type="button" className="btn char" onClick={() => insert(ch, true)} title={ch} data-testid={`text-char-${ch}`}>{ch}</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <div
        ref={ref}
        className="text-editor"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        data-testid="text-editor"
        data-placeholder={t('Text; Formula for H2SO4, x₂ and x² by hand')}
        // (the touch layout: no suggestions nor corrections from the on-screen keyboard, which then types letters
        // as they are, not words it composes and rewrites; a formula isn't a word to correct anyway)
        {...(COARSE && { spellCheck: false, autoCorrect: 'off', autoCapitalize: 'off', autoComplete: 'off' })}
        style={{ left, top, fontSize: fontPx, fontFamily: FONTS[family ?? STYLE.family], textAlign: shownAlign, ...(shift && { transform: `translateX(${shift}%)` }) }}
        onBlur={(e) => {
          // (the size field or a button of the window: the text stays open)
          if (toolsRef.current?.contains(e.relatedTarget)) return;
          commit();
        }}
        onPaste={(e) => {
          e.preventDefault();
          insert(e.clipboardData.getData('text/plain'));
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          const keys = { ',': 'sub', '.': 'sup', b: 'bold', i: 'italic' };
          if ((e.ctrlKey || e.metaKey) && keys[e.key.toLowerCase()]) {
            e.preventDefault();
            toggle(keys[e.key.toLowerCase()]);
          } else if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            commit();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            insert('\n');
          } else if (e.key === 'Escape') {
            // a menu closed first; then the text kept, as Enter does (Ctrl+Z takes it back)
            if (menu) setMenu(null);
            else commit();
          }
        }}
      />
    </>
  );
}


// Are the slid molecules' atoms where the slide puts them (nothing else moved them: a snap, an arrow)?
function slid(slide, scene) {
  for (const key of slide.keys) {
    for (const id of slide.scene.frags.find((members) => `m${members[0]}` === key) ?? []) {
      // (each atom's pos as the scene was built: scene.pos() reads the document as it is now)
      const [p, q] = [slide.scene.atoms.get(id).pos, scene.atoms.get(id)?.pos];
      if (!q || Math.abs(q[0] - p[0] - slide.dx) > 1e-9 || Math.abs(q[1] - p[1] - slide.dy) > 1e-9) return false;
    }
  }
  return true;
}

export default function Canvas({ editor, dark, onContextMenu }) {
  const host = useRef(null);
  const pan = useRef(null);
  const space = useRef(false);
  const spaceTap = useRef(null);
  const turning = useRef(null); // (presenting: a 3D model being turned by a drag) // (Space pressed: when, and whether a drag panned meanwhile)
  // Touch. One pointer at a time draws, pans or turns (`owner`): another is left out (a palm while the pen draws).
  // Two fingers move and zoom the view (`pinch`), what the first had begun undone; the finger left after them
  // draws nothing until all are lifted. A finger held still opens the right-click menu (`press`).
  const owner = useRef(null); // the pointerId whose gesture runs
  const touches = useRef(new Map()); // the fingers on the canvas: pointerId → [clientX, clientY]
  const pinch = useRef(null); // { ids, mid (px in the canvas), dist, view, mode: pan or zoom once told } as they began; over: one lifted
  const press = useRef(null); // { id, x, y, timer, opened }
  const lastTwoTap = useRef(0); // when two fingers last tapped together (twice soon: undo)
  const lastTap = useRef(null); // { time, x, y }: a finger's last tap, for a double tap told here (onPointerUp)
  const ownDouble = useRef(0); // when a double tap was last told here (the browser's dblclick after it: left out)
  const dismissed = useRef(new Set()); // fingers and pens whose touch closed a menu (Menus.jsx: closedMenu): that alone, nothing drawn
  const pinchFrame = useRef(0); // the next frame's pinch step, asked for (the fingers' moves come one by one)
  useEffect(() => () => {
    clearTimeout(press.current?.timer);
    cancelAnimationFrame(pinchFrame.current);
  }, []);
  const scene = editor.scene;
  const { scale, tx, ty } = editor.view;
  // whole molecules dragged: their layers and halos as drawn at the start, slid (one transform, nothing
  // drawn again), as long as the drawing has them where the slide puts them
  const slide = editor.gesture?.slide ?? null;
  const frozen = useMemo(() => slide && {
    layers: new Map(sceneLayers(slide.scene, scale, { dark })),
    halos: <Halos editor={editor} scene={slide.scene} />,
    washed: <Halos editor={editor} scene={slide.scene} turning />,
  }, [slide, scale, dark, editor]);
  const sliding = slide && slid(slide, scene) ? slide : null;
  const shift = sliding && `translate(${f(sliding.dx * scale)} ${f(sliding.dy * scale)})`;
  // the drawing in screen pixels (only moved, not magnified: sharp text),
  // in layers: a change redraws only the layers it changed (not those slid)
  const writingId = editor.editing?.id ?? null;
  const layers = useMemo(() => sceneLayers(scene, scale, { dark, skip: sliding?.keys, hideText: writingId }), [scene, scale, dark, sliding, writingId]);

  useEffect(() => {
    // Space held: a drag pans. Space tapped (let go without a drag, soon): the select tool; tapped again, with the
    // select tool: box or lasso, in turn (as most drawing programs; Esc does it too, in its steps)
    const typing = () => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable || Boolean(editor.editing);
    const down = (e) => {
      if (e.code === 'Space' && !typing()) {
        space.current = true;
        if (!e.repeat) spaceTap.current = { at: performance.now(), panned: false };
        if (host.current) host.current.style.cursor = 'grab';
      }
    };
    const up = (e) => {
      if (e.code === 'Space') {
        space.current = false;
        if (host.current) host.current.style.cursor = '';
        const tap = spaceTap.current;
        spaceTap.current = null;
        if (!tap || tap.panned || performance.now() - tap.at > 600 || typing()) return;
        if (editor.tool.name !== 'select') editor.setTool({ name: 'select' });
        else editor.setTool(editor.tool.lasso ? { name: 'select' } : { name: 'select', lasso: true });
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // first view: the middle of the window
  useEffect(() => {
    const rect = host.current.getBoundingClientRect();
    editor.fit(rect.width, rect.height);
  }, [editor]);

  // wheel: pan (trackpads), Ctrl+wheel or pinch: zoom
  useEffect(() => {
    const element = host.current;
    const wheel = (e) => {
      e.preventDefault();
      const rect = element.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        editor.zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)), e.clientX - rect.left, e.clientY - rect.top);
      } else {
        const k = e.deltaMode ? 20 : 1;
        // Shift+wheel: sideways (some browsers already turn it into deltaX, some don't)
        const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
        editor.setView({ tx: editor.view.tx - dx * k, ty: editor.view.ty - dy * k });
      }
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [editor]);

  const model = (e) => editor.toModel(e.clientX, e.clientY, host.current.getBoundingClientRect());

  // the right-click menu (ContextMenu.jsx), where it may open: not while placing, nor presenting
  const menuAllowed = () => Boolean(onContextMenu) && !editor.showing && editor.tool.name !== 'place' && editor.tool.name !== 'group';
  // the menu at (x, y) on the screen
  const openMenu = (x, y) => {
    if (!menuAllowed() || editor.gesture) return;
    const point = editor.toModel(x, y, host.current.getBoundingClientRect());
    const hit = editor.hitAt(point);
    // something not selected: its molecule selected (or it alone), as a double click would; nothing: none
    // (a side arc: that arc, as a click selects it; its menu's Delete took the arrow with its reagents)
    if (hit?.arcId != null) {
      if (!editor.selection.has(hit.arcId)) editor.select([hit.arcId]);
    } else if (hit && !editor.selection.has(hit.id)) {
      if (selectMolecule(editor, hit) === false) editor.select([hit.id]);
    } else if (!hit) editor.select([]);
    onContextMenu({ at: { x, y }, point, hit });
  };
  const stopPress = () => {
    clearTimeout(press.current?.timer);
    press.current = null;
  };
  // a finger held still: what it began undone, the menu instead (its lifting then does nothing)
  const pressMenu = () => {
    const held = press.current;
    if (!held || held.opened) return;
    held.opened = true;
    clearTimeout(held.timer);
    owner.current = null;
    editor.abortGesture();
    openMenu(held.x, held.y);
  };
  // Two fingers: a pan or a pinch, told apart by how they begin. Their middle moving PAN_START px before their
  // distance changes by ZOOM_START px: a pan, its zoom locked till they lift (a hand never moves two fingers exactly
  // together: the view would breathe in and out). Their distance changing first: a pinch, zooming from there (no
  // jump) and moving with them. Till either: only moved.
  const PAN_START = 16;
  const ZOOM_START = 24;
  const fingers = () => {
    const [a, b] = pinch.current.ids.map((id) => touches.current.get(id));
    const rect = host.current.getBoundingClientRect();
    return { mid: [(a[0] + b[0]) / 2 - rect.left, (a[1] + b[1]) / 2 - rect.top], dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 };
  };
  const startPinch = () => {
    stopPress();
    if (owner.current != null) {
      owner.current = null;
      pan.current = null;
      turning.current = null;
      editor.abortGesture();
    }
    pinch.current = { ids: [...touches.current.keys()].slice(0, 2), mode: null, started: performance.now() };
    Object.assign(pinch.current, fingers(), { view: { ...editor.view } });
  };
  // the model point under the fingers' middle as they began stays under their middle; zoomed as they spread (a pinch)
  const movePinch = () => {
    const p = pinch.current;
    const { mid, dist } = fingers();
    if (!p.mode) {
      if (Math.abs(dist - p.dist) > ZOOM_START) {
        // (a pinch from here: the view as it is now, the fingers as they are now, so nothing jumps)
        Object.assign(p, { mode: 'zoom', mid, dist, view: { ...editor.view } });
      } else if (Math.hypot(mid[0] - p.mid[0], mid[1] - p.mid[1]) > PAN_START) p.mode = 'pan';
    }
    const { scale, tx, ty } = p.view;
    const next = p.mode === 'zoom' ? Math.min(400, Math.max(6, (scale * dist) / p.dist)) : scale;
    const [mx, my] = [(p.mid[0] - tx) / scale, (p.mid[1] - ty) / scale];
    editor.setView({ scale: next, tx: mid[0] - mx * next, ty: mid[1] - my * next });
  };
  // a finger lifted or taken by the system (`cancelled`): true if the pinch had it (nothing more to do)
  const fingerGone = (id, cancelled = false) => {
    if (!touches.current.delete(id) || !pinch.current) return false;
    if (pinch.current.ids.includes(id)) pinch.current.over = true;
    if (cancelled) pinch.current.crowd = true; // (the system's, not a tap: no undo of two of them)
    if (!touches.current.size) {
      const p = pinch.current;
      pinch.current = null;
      // two fingers down and up at once, not moved (no pan, no zoom), no third: a two-finger tap; two of them: undo
      // (GoodNotes' gesture: twice, so that a hand resting on the screen doesn't undo)
      if (!p.mode && !p.crowd && performance.now() - p.started < TWO_TAP.hold) twoFingerTap();
    }
    return true;
  };
  const twoFingerTap = () => {
    const now = performance.now();
    if (now - lastTwoTap.current > TWO_TAP.between) {
      lastTwoTap.current = now;
      return;
    }
    lastTwoTap.current = 0;
    if (!editor.undoStack.length) return;
    editor.undo();
    editor.say(t('Undone (two fingers tapped twice).'), 'info', 3000, [{ label: t('Redo'), run: () => editor.redo() }]);
  };

  const onPointerDown = (e) => {
    if (editor.editing) return;
    if (e.nativeEvent.closedMenu) {
      dismissed.current.add(e.pointerId);
      return;
    }
    // (a pointer down again that a menu's closing left out: its pointerup was lost; it is a pointer like any other now)
    dismissed.current.delete(e.pointerId);
    // (an owner with nothing running: its pointerup was lost; not to leave other pointers out for ever)
    if (owner.current != null && !editor.gesture && !pan.current && !turning.current) owner.current = null;
    if (e.pointerType === 'touch') {
      // (while the pen draws, fingers are a palm: left out, and no pinch of them)
      const penBusy = owner.current != null && !touches.current.has(owner.current);
      touches.current.set(e.pointerId, [e.clientX, e.clientY]);
      host.current.setPointerCapture(e.pointerId);
      if (pinch.current && touches.current.size > 2) pinch.current.crowd = true; // (a hand, not a two-finger tap)
      if (penBusy || pinch.current || touches.current.size > 2) return;
      if (touches.current.size === 2) {
        startPinch();
        return;
      }
    }
    if (owner.current != null && owner.current !== e.pointerId) return;
    host.current.setPointerCapture(e.pointerId);
    if (e.button === 1) {
      // the middle button only pans: on Linux it would also paste the
      // selected text (a "C" selected anywhere would become methane);
      // App.jsx ignores pastes just after it is pressed or let go
      e.preventDefault();
      editor.middleClickAt = performance.now();
    }
    if (e.button === 1 || (e.button === 0 && space.current)) {
      if (spaceTap.current) spaceTap.current.panned = true;
      owner.current = e.pointerId;
      pan.current = { x: e.clientX, y: e.clientY, tx: editor.view.tx, ty: editor.view.ty };
      host.current.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    if (editor.showing) {
      // (showing: nothing drawn, Show.jsx; a 3D model dragged turns, for the presentation only)
      const hit = editor.hitAt(model(e), { only: ['model'] });
      const shown = hit && editor.scene.models.get(hit.id)?.item;
      if (shown) {
        owner.current = e.pointerId;
        turning.current = { id: hit.id, x: e.clientX, y: e.clientY, rotation: shown.rotation ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      return;
    }
    owner.current = e.pointerId;
    editor.pointerDown(model(e), e);
    if (e.pointerType === 'touch' && menuAllowed()) {
      press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, opened: false, timer: setTimeout(pressMenu, 500) };
    }
  };
  const onPointerMove = (e) => {
    if (dismissed.current.has(e.pointerId)) return;
    if (touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch.current) {
        // (once a frame, both fingers moved: a finger moved and the other not yet would look like a pinch)
        if (!pinch.current.over && !pinchFrame.current) {
          pinchFrame.current = requestAnimationFrame(() => {
            pinchFrame.current = 0;
            if (pinch.current && !pinch.current.over) movePinch();
          });
        }
        return;
      }
    }
    const held = press.current;
    if (held?.id === e.pointerId) {
      if (held.opened) return;
      if (Math.hypot(e.clientX - held.x, e.clientY - held.y) > 10) stopPress(); // (as far as a tap may roll: editor.js DRAG_START)
    }
    if (owner.current != null && owner.current !== e.pointerId) return;
    editor.setCtrl(e.ctrlKey || e.metaKey);
    if (pan.current) {
      editor.setView({ tx: pan.current.tx + e.clientX - pan.current.x, ty: pan.current.ty + e.clientY - pan.current.y });
      return;
    }
    if (turning.current) {
      const now = turning.current;
      now.rotation = multiply(dragTurn(e.clientX - now.x, e.clientY - now.y, e.shiftKey), now.rotation);
      [now.x, now.y] = [e.clientX, e.clientY];
      editor.turnShown(now.id, now.rotation);
      return;
    }
    if (editor.showing) return; // (nothing lit under the pointer)
    editor.pointerMove(model(e), e);
  };
  const onPointerUp = (e) => {
    if (dismissed.current.delete(e.pointerId)) return;
    if (fingerGone(e.pointerId)) return;
    if (press.current?.id === e.pointerId) {
      const opened = press.current.opened;
      stopPress();
      if (opened) return;
    }
    if (owner.current != null && owner.current !== e.pointerId) return;
    owner.current = null;
    if (turning.current) {
      turning.current = null;
      return;
    }
    // Firefox pastes when the button is let go, however long the pan was
    if (e.button === 1) editor.middleClickAt = performance.now();
    if (pan.current) {
      pan.current = null;
      host.current.style.cursor = space.current ? 'grab' : '';
      return;
    }
    const g = editor.gesture;
    editor.pointerUp(model(e), e);
    // a finger's double tap, told here: a finger lands a few px apart each time, more than the browser's dblclick
    // allows, and that doesn't come at all where the first tap changed the drawing under it
    if (e.pointerType === 'touch' && g && !g.moved) {
      const now = performance.now();
      const last = lastTap.current;
      if (last && now - last.time < DOUBLE_TAP.ms && Math.hypot(e.clientX - last.x, e.clientY - last.y) < DOUBLE_TAP.px) {
        lastTap.current = null;
        ownDouble.current = now;
        onDoubleClick(e);
      } else lastTap.current = { time: now, x: e.clientX, y: e.clientY };
    }
  };
  // the system took the pointer (palm rejection, a swipe from the screen's edge, the notification shade, turning the
  // screen): what it was doing undone, nothing left stuck to it
  const onPointerCancel = (e) => {
    if (dismissed.current.delete(e.pointerId)) return;
    fingerGone(e.pointerId, true);
    if (press.current?.id === e.pointerId) stopPress();
    if (owner.current !== e.pointerId) return;
    owner.current = null;
    pan.current = null;
    turning.current = null;
    host.current.style.cursor = space.current ? 'grab' : '';
    editor.abortGesture();
  };
  const onDoubleClick = (e) => {
    if (editor.showing) return;
    if (e.type === 'dblclick' && performance.now() - ownDouble.current < 600) return; // (told already, onPointerUp)
    // (a third click soon after, at the same place, is the select tool's: the reaction row)
    editor.lastDouble = { time: performance.now(), point: model(e) };
    const hit = editor.hitAt(model(e));
    if (hit?.kind === 'text') {
      editText(editor, editor.doc.texts.get(hit.id));
      editor.emit();
    } else if (hit && editor.tool.name === 'select') {
      selectMolecule(editor, hit, { add: editor.addsOf(e) });
    }
  };

  const tool = TOOLS[editor.tool.name];
  const dotStep = scale >= 24 ? scale : scale * Math.ceil(24 / scale);
  return (
    <div
      ref={host}
      className="canvas"
      style={{
        cursor: tool?.cursor ?? 'default',
        backgroundSize: `${dotStep}px ${dotStep}px`,
        backgroundPosition: `${tx % dotStep}px ${ty % dotStep}px`,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={() => editor.pointerLeave()}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => {
        e.preventDefault();
        // a finger held: the browser's long press, as the timer would (sooner or later than it; once)
        if (press.current) {
          pressMenu();
          return;
        }
        // (fingers otherwise: a pinch, or a long press where the menu doesn't open)
        if (touches.current.size) return;
        // the right-click menu; not while something is being drawn or placed
        openMenu(e.clientX, e.clientY);
      }}
      onAuxClick={(e) => e.preventDefault()}
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      data-testid="canvas"
    >
      <div id="paper" className="paper">
        <svg>
          {/* (presenting: the drawing only, nothing of the editor's over it: no selection, frames, rings or previews) */}
          {!editor.showing && <g transform={`matrix(${scale} 0 0 ${scale} ${tx} ${ty})`}>
            <Places preview={editor.preview} scale={scale} />
          </g>}
          <g className="drawing" transform={`translate(${tx} ${ty})`} fontFamily={STYLE.fontFamily}>
            {/* (the chair or Fischer spine pointed at under everything, highlights too: a mark on an atom stays whole) */}
            {!sliding && <ChairUnder editor={editor} scene={scene} scale={scale} />}
            {layers.map(([key, markup]) => (sliding?.keys.has(key)
              ? <g key={key} transform={shift} dangerouslySetInnerHTML={{ __html: frozen.layers.get(key) }} />
              : <g key={key} dangerouslySetInnerHTML={{ __html: markup }} />))}
          </g>
          {!editor.showing && <>
          {/* over the drawing, blended in, so it shows on highlights and ring fills too */}
          <g className="selection" transform={`matrix(${scale} 0 0 ${scale} ${tx} ${ty})`}>
            {sliding ? <g transform={`translate(${sliding.dx} ${sliding.dy})`}>{frozen.halos}</g> : <Halos editor={editor} scene={scene} />}
          </g>
          {/* (not blended: a wash in the canvas colour fades what is under it) */}
          <g transform={`matrix(${scale} 0 0 ${scale} ${tx} ${ty})`}>
            {sliding ? <g transform={`translate(${sliding.dx} ${sliding.dy})`}>{frozen.washed}</g> : <Halos editor={editor} scene={scene} turning />}
          </g>
          <g transform={`matrix(${scale} 0 0 ${scale} ${tx} ${ty})`}>
            <ErrorRings scene={scene} />
            <BrokenArrows scene={scene} />
            <StaleModels scene={scene} />
            <LiveNames scene={scene} />
            <Links editor={editor} scene={scene} />
            {editor.debug && <DebugLayer editor={editor} scene={scene} />}
            <SelectionFrame editor={editor} scale={scale} />
            <GroupOutlines editor={editor} scale={scale} />
            <GraphOverlay editor={editor} scale={scale} />
            <Targets editor={editor} scale={scale} />
            <Preview preview={editor.preview} scale={scale} />
          </g>
          <ScreenPreview preview={editor.preview} view={editor.view} dark={dark} settings={editor.settings} style={editor.doc.style ?? null} />
          </>}
        </svg>
      </div>
      <TextEditor editor={editor} />
    </div>
  );
}
