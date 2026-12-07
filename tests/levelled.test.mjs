// The long axis of an engine's drawing laid horizontal by a turn only (layout/geometry.js longAxisTurn): RDKit's
// normalize_depiction(1), which did this before, stretched and sheared the drawing (pentane's bonds 1.61 and 1.41).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { longAxisTurn, turnedPoints } from '../src/layout/geometry.js';

const lengths = (points) => points.slice(1).map((p, k) => Math.hypot(p[0] - points[k][0], p[1] - points[k][1]));

test('a zigzag drawn at a slant is laid horizontal, its bonds as long as before', () => {
  // pentane as a zigzag, bonds 1.5 at ±30°, then turned 37°
  const flat = [0, 1, 2, 3, 4].map((k) => [k * 1.5 * Math.cos(Math.PI / 6), k % 2 ? 0.75 : 0]);
  const slanted = turnedPoints(flat, 37);
  const levelled = turnedPoints(slanted, longAxisTurn(slanted));
  const ys = levelled.map(([, y]) => y);
  const xs = levelled.map(([x]) => x);
  assert.ok(Math.max(...ys) - Math.min(...ys) < 0.8, 'about as high as the zigzag');
  assert.ok(Math.max(...xs) - Math.min(...xs) > 5, 'as wide as it is long');
  for (const d of lengths(levelled)) assert.ok(Math.abs(d - 1.5) < 1e-9, `bond ${d}`);
});

test('a drawing with no long axis (a hexagon) keeps the way it came', () => {
  const ring = [0, 1, 2, 3, 4, 5].map((k) => [1.5 * Math.cos((k * Math.PI) / 3 + 0.2), 1.5 * Math.sin((k * Math.PI) / 3 + 0.2)]);
  assert.equal(longAxisTurn(ring), 0);
  assert.equal(longAxisTurn([[0, 0], [1, 1]]), 0);
});
