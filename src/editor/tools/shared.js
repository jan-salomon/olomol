// What several drawing tools share.
export const DEGREE = Math.PI / 180;
export const rectOf = ([ax, ay], [bx, by]) => ({ x1: Math.min(ax, bx), y1: Math.min(ay, by), x2: Math.max(ax, bx), y2: Math.max(ay, by) });

// The last pointer a finger or a pen (editor.pointerType): messages then in taps, without the keys
export const byFinger = (ed) => ed.pointerType === 'touch' || ed.pointerType === 'pen';

// A dragged angle (a bond pulled out, an arrow drawn or its end moved, a selection turned): in `step` degree steps,
// Shift: free. A finger or a pen, which has no Shift (the touch layout's on-screen ⇧ is gone): magnetic, the step
// taken only within MAGNET degrees of it, free in between. `snapped`: the step the tool would take (an orbital's
// own snaps), else the nearest multiple of `step`.
const MAGNET = 4; // degrees
export function dragAngle(ed, g, angle, step = 15, snapped = Math.round(angle / (step * DEGREE)) * step * DEGREE) {
  if (g.shift) return angle;
  const off = Math.abs(Math.atan2(Math.sin(angle - snapped), Math.cos(angle - snapped)));
  return byFinger(ed) && off > MAGNET * DEGREE ? angle : snapped;
}
