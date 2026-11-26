// The Newman panel's Back slider counts as its Dihedral buttons: meantAngle and drawnAngle undo each other, a stop's
// meant angle is the stop itself however far round it is drawn
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawnAngle, meantAngle } from '../src/chem/newman.js';

test('the Back slider and the Dihedral buttons count alike', () => {
  for (const wide of [false, true]) {
    for (const stop of [0, 60, 120, 180, 240, 300]) assert.equal(Math.round(meantAngle(drawnAngle(stop, wide), wide)) % 360, stop);
    for (let meant = 0; meant < 360; meant += 7) assert.ok(Math.abs(meantAngle(drawnAngle(meant, wide), wide) - meant) < 1e-6, `${meant}° (${wide})`);
  }
});
