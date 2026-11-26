// Arranging a reaction scheme by hand (the panel's Move by hand): its molecules dragged, its arrows following, each
// snapping level with another molecule or under one. Several picked (a click, Shift+click to add or take out, a box
// round them) move together. The tool holds the scheme and what is picked: { name: 'graph', ids (networkIds when it
// was chosen), picked: Set of molecules (each by its first atom's id) }; the canvas shows its molecules and arrows as
// a graph over it (Canvas.jsx, GraphOverlay), what is picked lit, the drawing's own selection not shown meanwhile.
// (Part of the drawing tools: src/editor/tools.js puts them together.)
import { handGraph, handStart, moveHandNodes, nodeKey } from '../../arrange/cycle.js';
import { rectOf } from './shared.js';

// the graph of what is being arranged; which arrow joins which molecules read once, when arranging began, and kept
// (ed.tool.links): an arrow moved nearer another molecule stays where it belongs
export function toolGraph(ed) {
  const ids = new Set((ed.tool.ids ?? []).filter((id) => ed.doc.atoms.has(id) || ed.doc.arrows.has(id) || ed.doc.texts.has(id) || ed.doc.pluses.has(id) || ed.doc.models?.has(id)));
  const hand = handGraph(ed, ids, ed.tool.links ?? null);
  if (hand && !ed.tool.links) ed.tool.links = hand.links;
  return hand;
}
const graphOf = toolGraph;
export { nodeKey };
const pickedOf = (ed) => ed.tool.picked ?? new Set();

export const graph = {
  cursor: 'default',
  hover(ed, point) {
    const hand = graphOf(ed);
    const k = hand ? hand.nodeAt(point) : -1;
    if (k !== ed.tool.over) {
      ed.tool.over = k;
      ed.emit();
    }
  },
  down(ed, g) {
    g.hand = graphOf(ed);
    g.node = g.hand ? g.hand.nodeAt(g.start) : -1;
    if (g.node >= 0) g.from = g.hand.graph.nodes[g.node].anchor();
  },
  // a click: that molecule picked (Shift: added, or taken out); on nothing: none
  click(ed, g) {
    const picked = new Set(g.shift ? pickedOf(ed) : []);
    if (g.node >= 0) {
      const key = nodeKey(g.hand.graph.nodes[g.node]);
      if (g.shift && picked.has(key)) picked.delete(key);
      else picked.add(key);
    }
    ed.tool.picked = picked;
    ed.emit();
  },
  drag(ed, g) {
    // on nothing: a box, what it takes picked when let go
    if (!(g.node >= 0)) {
      ed.preview = { kind: 'rect', ...rectOf(g.start, g.point) };
      ed.emit();
      return;
    }
    if (!g.started) {
      ed.checkpoint();
      g.started = true;
      // (one not picked taken: it alone, or added to them with Shift)
      const key = nodeKey(g.hand.graph.nodes[g.node]);
      if (!pickedOf(ed).has(key)) ed.tool.picked = new Set([...(g.shift ? pickedOf(ed) : []), key]);
      const picked = pickedOf(ed);
      g.moving = g.hand.graph.nodes.map((node, j) => (picked.has(nodeKey(node)) ? j : -1)).filter((j) => j >= 0);
      g.began = handStart(g.hand.graph, g.moving); // (each move from here: snapped and pulled away, as drawn again)
    }
    const to = [g.from[0] + g.point[0] - g.start[0], g.from[1] + g.point[1] - g.start[1]];
    const guides = moveHandNodes(g.hand.graph, g.moving, g.node, to, ed.view.scale, g.began, { free: ed.shiftHeld }); // (Shift: freely)
    ed.preview = guides.length ? { kind: 'lines', lines: guides, faint: true } : null;
    ed.touched();
  },
  dragEnd(ed, g) {
    if (!(g.node >= 0) && g.hand) {
      const { x1, y1, x2, y2 } = rectOf(g.start, g.point);
      const inside = g.hand.graph.nodes.filter((node) => {
        const [x, y] = node.anchor();
        return x >= x1 && x <= x2 && y >= y1 && y <= y2;
      }).map(nodeKey);
      ed.tool.picked = new Set([...(g.shift ? pickedOf(ed) : []), ...inside]);
    }
    ed.preview = null;
    ed.emit();
  },
};
