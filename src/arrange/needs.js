// How long a reaction arrow must be for what is on it: on its own, so that the layouts (align.js, cycle.js) share it
// without importing each other (a circle of imports: a page reloaded in part while open could find one of them not
// yet there, and the Align menu failed to draw).

export const ARROW_OVERHANG = 0.5; // how far an arrow reaches past the reagents over it, at each end

// How long a horizontal arrow has to be for what is on it (the reagents over and under it, its side arcs with what
// stands at their ends); one without side arcs at least as long as it is.
export function arrowLength(arrow, scene) {
  const a = arrow.object;
  const needed = arrowNeeds(arrow, scene);
  return a.sides?.length ? needed : Math.max(Math.hypot(a.x2 - a.x1, a.y2 - a.y1), needed);
}
// …what is on it needs, whatever its length now
export function arrowNeeds(arrow, scene) {
  const a = arrow.object;
  const on = ['above', 'below'].flatMap((slot) => scene.arrowStacks.get(`${a.id}|${slot}`) ?? []);
  // (one with side arcs: just as long as they need, with what stands at their ends)
  const arcs = scene.arrowNeeds?.get(a.id) ?? 0;
  return Math.max(Math.max(0, ...on.map((entry) => entry.box.x2 - entry.box.x1)) + 2 * ARROW_OVERHANG, 2 * arcs);
}
