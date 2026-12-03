import test from 'node:test';
import assert from 'node:assert/strict';
import { WATER_LEVEL_Y } from './trussEngine';
import {
  enforceCameraBounds,
  gorgeHeightAt,
  sampleMaxGroundHeightAround,
} from './terrain';

test('gorgeHeightAt forms deep river channel at center and elevated meadow hills on banks', () => {
  const riverBed = gorgeHeightAt(0, 0);
  const roadApproach = gorgeHeightAt(32, 0);
  const sideHill = gorgeHeightAt(46, 38);

  assert.ok(riverBed < WATER_LEVEL_Y, `Riverbed (${riverBed}) must sit below water level`);
  assert.ok(Math.abs(roadApproach - -0.25) < 0.01, 'Road corridor should remain flat at -0.25m');
  assert.ok(sideHill > 2.5, `Side hills (${sideHill}) should rise smoothly above deck level`);
  assert.ok(
    gorgeHeightAt(0, 90) < WATER_LEVEL_Y && gorgeHeightAt(0, -90) < WATER_LEVEL_Y,
    'River channel must stay submerged at both ±Z map ends'
  );
});

test('enforceCameraBounds prevents camera from ever dipping beneath hillsides, river, or abutments', () => {
  const testLocations = [
    { x: 42, y: -4, z: 34 },   // Low inside right hillside (exact failure case from user screenshot)
    { x: -38, y: -2, z: -32 }, // Low inside left hillside
    { x: 0, y: -15, z: 18 },   // Below river surface
    { x: 30, y: -1, z: 2 },    // Inside concrete approach embankment
    { x: 120, y: 12, z: 120 }, // Far beyond valley perimeter
  ];

  for (const loc of testLocations) {
    const cam = { ...loc };
    const target = { x: 0, y: 1, z: 0 };
    const didClamp = enforceCameraBounds(cam, target, 3.2);
    assert.equal(didClamp, true, `Expected camera at (${loc.x},${loc.y},${loc.z}) to be clamped`);

    const groundMax = sampleMaxGroundHeightAround(cam.x, cam.z, 2.8);
    assert.ok(
      cam.y >= groundMax + 3.19,
      `Camera y=${cam.y.toFixed(2)} must stay >= ground+3.2 (${(groundMax + 3.2).toFixed(2)})`
    );
    assert.ok(cam.y >= WATER_LEVEL_Y + 3.19, 'Camera must stay strictly above river surface');
    assert.ok(Math.hypot(cam.x, cam.z) <= 86.05, 'Camera must stay inside valley horizon radius');
  }
});
