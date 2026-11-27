// A reaction scheme for a page that checks one (get('scheme')): its graph (arrange/scheme.js) with each molecule as
// canonical SMILES and each arrow's label, and which places are alike. A place is a node: a molecule, a side (A + B),
// a name standing for one. Two places are alike (the same `class`) when the scheme maps one onto the other keeping
// every arrow's direction and label and every molecule the page doesn't ask for: in glycolysis, the aldolase's two
// products are alike while only the triose isomerase's equilibrium joins them, not once GAP goes on to another step;
// ethanal's product with a Grignard on its arrow is not its product with NaBH4 on it. `blanks` (atom ids): the
// molecules students supply, left out of what makes places alike (any place for them is one of their own).
//   → { nodes: [{ atoms, texts, smiles: [one a molecule], names: [texts standing for it], class }],
//       edges: [{ arrow, kind, from, to, branch, back, agents, in, out, texts, textsIn, textsOut, lean }],
//       canonical: one string for the whole scheme, the same however it is laid out or its arrows drawn in order }
// Molecules as SMILES (sorted), texts as written but evened out (H₂O as H2O, NaBH₄ as NaBH4, spaces as one).
import { schemeGraph } from '../arrange/scheme.js';
import { smilesOfAtoms } from './canonical.js';

const SUB = '₀₁₂₃₄₅₆₇₈₉';
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
// a text as written, evened out: markup (_{2}, ^{+}, *{…}) and sub- and superscripts as plain characters
export function plainText(text) {
  return String(text ?? '')
    .replace(/[_^*]\{([^}]*)\}/g, '$1')
    .replace(/[₀-₉]/g, (c) => String(SUB.indexOf(c)))
    .replace(/[⁰-⁹]/g, (c) => String(SUP.indexOf(c)))
    .replace(/[⁺₊]/g, '+').replace(/[⁻₋−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

const fnv = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0, 2166136261);
const mapOf = (label) => 1 + (fnv(label) % 2000000000);

export function schemeOf(doc, RDKit, { blanks = [] } = {}) {
  const graph = schemeGraph(doc);
  const blank = new Set(blanks);
  const smiles = (lists) => lists.map((ids) => smilesOfAtoms(doc, ids, RDKit)).sort();
  const texts = (list) => list.map((id) => plainText(doc.texts.get(id)?.text)).sort();
  const nodes = graph.nodes.map((node) => ({ atoms: node.atoms, texts: node.texts, smiles: smiles(node.molecules), names: texts(node.texts) }));
  const edges = graph.edges.map((e) => ({
    arrow: e.arrow, kind: e.kind, from: e.from, to: e.to, branch: e.branch, back: e.back,
    agents: smiles(e.agents), in: smiles(e.in), out: smiles(e.out), texts: texts(e.texts), textsIn: texts(e.textsIn), textsOut: texts(e.textsOut), lean: e.lean,
  }));
  // (the graph as a molecule RDKit numbers: each place an atom (Fl), its label its atom map; each edge an atom (Mc)
  // between them, single-bonded to where it comes from, double-bonded to where it goes; a place left blank no label)
  const nodeLabel = (node, k) => (graph.nodes[k].atoms.some((id) => blank.has(id)) ? 'blank' : JSON.stringify([node.smiles, node.names]));
  const edgeLabel = (e) => JSON.stringify([e.kind, e.lean, e.agents, e.in, e.out, e.texts, e.textsIn, e.textsOut]);
  const atoms = [...nodes.map((node, k) => ({ el: 'Fl', map: mapOf(nodeLabel(node, k)) })), ...edges.map((e) => ({ el: 'Mc', map: mapOf(edgeLabel(e)) }))];
  const bonds = edges.flatMap((e, k) => [[e.from + 1, nodes.length + k + 1, 1], [nodes.length + k + 1, e.to + 1, 2]]);
  const molfile = (label = -1) => ['', '  olomol scheme', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${atoms.length} ${bonds.length} 0 0 0`, 'M  V30 BEGIN ATOM',
    ...atoms.map((a, k) => `M  V30 ${k + 1} ${a.el} 0 0 0 ${a.map}${k === label ? ' MASS=999' : ''}`), 'M  V30 END ATOM', 'M  V30 BEGIN BOND',
    ...bonds.map(([a, b, order], k) => `M  V30 ${k + 1} ${order} ${a} ${b}`), 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END'].join('\n');
  const canonicalOf = (text) => {
    const mol = RDKit.get_mol(text, JSON.stringify({ sanitize: false, removeHs: false }));
    if (!mol) return null;
    try {
      return mol.get_smiles();
    } finally {
      mol.delete();
    }
  };
  nodes.forEach((node, k) => {
    const key = atoms.length ? canonicalOf(molfile(k)) : null;
    node.class = key ? fnv(key).toString(36) : `place${k}`;
  });
  return { nodes, edges, canonical: atoms.length ? canonicalOf(molfile()) : '' };
}
