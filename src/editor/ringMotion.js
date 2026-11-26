// How a ring drawn anew moves there, for an animation (editor.animate): a Haworth projection turned round (each ring
// atom along the ring's ellipse to its next corner, its groups with it) or turned over (the ring swung about the upright
// line through its middle, the groups folding in to their atoms and out the other side). `ring`: the ring's atoms;
// `made`: the drawing it becomes (made.doc, made.atoms). Returns at(t): Map atom id -> [x, y], t 0…1, at 1 where
// `made` has them.
import { bondsByAtom, otherEnd } from '../model/doc.js';

export function ringMotion(doc, made, ring, how) {
  const inRing = new Set(ring);
  const byAtom = bondsByAtom(doc);
  // each atom's ring atom: the nearest along the bonds (a group's atoms with their ring atom)
  const home = new Map(ring.map((id) => [id, id]));
  const queue = [...ring];
  while (queue.length) {
    const id = queue.shift();
    for (const b of byAtom.get(id) ?? []) {
      const to = otherEnd(b, id);
      if (home.has(to) || b.kind === 'link') continue;
      home.set(to, home.get(id));
      queue.push(to);
    }
  }
  const moving = made.atoms.filter((id) => doc.atoms.has(id) && made.doc.atoms.has(id) && home.has(id));
  const from = new Map(moving.map((id) => [id, [doc.atoms.get(id).x, doc.atoms.get(id).y]]));
  const to = new Map(moving.map((id) => [id, [made.doc.atoms.get(id).x, made.doc.atoms.get(id).y]]));
  const middle = (places) => ring.reduce((m, id) => [m[0] + places.get(id)[0] / ring.length, m[1] + places.get(id)[1] / ring.length], [0, 0]);
  const [c0, c1] = [middle(from), middle(to)];
  // the ring's ellipse, as drawn
  const rx = Math.max(...ring.map((id) => Math.abs(from.get(id)[0] - c0[0]))) || 1;
  const ry = Math.max(...ring.map((id) => Math.abs(from.get(id)[1] - c0[1]))) || 1;
  const angleOf = ([x, y], c) => Math.atan2((y - c[1]) / ry, (x - c[0]) / rx);
  const lerp = (a, b, t) => a + (b - a) * t;
  const ringAt = (id, t) => {
    const [p, q] = [from.get(id), to.get(id)];
    const centre = [lerp(c0[0], c1[0], t), lerp(c0[1], c1[1], t)];
    if (how === 'over') {
      // (swung about the upright middle: its x through the middle and out the other side)
      const x = centre[0] + (p[0] - c0[0]) * Math.cos(Math.PI * t);
      return [t < 1 ? x : q[0], lerp(p[1], q[1], t)];
    }
    // (round the ellipse, the short way)
    const [a, b] = [angleOf(p, c0), angleOf(q, c1)];
    const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    const angle = a + d * t;
    return [centre[0] + rx * Math.cos(angle), centre[1] + ry * Math.sin(angle)];
  };
  return (t) => {
    const out = new Map();
    for (const id of moving) {
      if (inRing.has(id)) {
        out.set(id, t >= 1 ? to.get(id) : ringAt(id, t));
        continue;
      }
      // a group's atom: as far from its ring atom as it was, then as it will be
      const r = home.get(id);
      if (!to.has(r)) continue;
      const base = t >= 1 ? to.get(r) : ringAt(r, t);
      const [p, q] = [from.get(id), to.get(id)];
      const [d0, d1] = [[p[0] - from.get(r)[0], p[1] - from.get(r)[1]], [q[0] - to.get(r)[0], q[1] - to.get(r)[1]]];
      out.set(id, [base[0] + lerp(d0[0], d1[0], t), base[1] + lerp(d0[1], d1[1], t)]);
    }
    return out;
  };
}
