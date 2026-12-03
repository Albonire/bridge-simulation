import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTreeLod,
  computeAdaptiveDepthFogRange,
  evaluateDepthFogFactor,
  selectVehicleLodLevel,
} from './depthFogAndLod';

test('Adaptive depth fog keeps bridge clear at default desktop view and fully veils map boundaries', () => {
  // Default desktop camera distance from bridge center is ~54.5 m
  const dayFog = computeAdaptiveDepthFogRange(54.5, 0);
  const bridgeCenterFog = evaluateDepthFogFactor(54.5, dayFog.near, dayFog.far);
  const farAbutmentFog = evaluateDepthFogFactor(71.5, dayFog.near, dayFog.far);
  const roadVanishingFog = evaluateDepthFogFactor(126, dayFog.near, dayFog.far);
  const mapEdgeFog = evaluateDepthFogFactor(145, dayFog.near, dayFog.far);

  assert.equal(bridgeCenterFog, 0, 'Bridge center should remain 100% fog-free');
  assert.ok(farAbutmentFog < 0.05, `Far bridge abutment should stay crisp, got ${farAbutmentFog.toFixed(3)}`);
  assert.ok(roadVanishingFog >= 0.95, `Approach road vanishing point should be veiled, got ${roadVanishingFog.toFixed(3)}`);
  assert.equal(mapEdgeFog, 1, 'Distant map edges must be completely obscured by depth fog');
});

test('Depth fog adapts cleanly for portrait mobile framing and tightens slightly at night', () => {
  const dayFog = computeAdaptiveDepthFogRange(55, 0);
  const nightFog = computeAdaptiveDepthFogRange(55, 1);
  assert.ok(nightFog.far < dayFog.far, 'Night depth fog should pull in closer for atmospheric mood');

  const mobileFog = computeAdaptiveDepthFogRange(95, 0);
  assert.equal(
    evaluateDepthFogFactor(95, mobileFog.near, mobileFog.far),
    0,
    'Portrait mobile camera framing the bridge from further away must keep the bridge crisp'
  );
  assert.ok(mobileFog.far > mobileFog.near + 30, 'Transition band should remain smooth');
});

test('Vehicle LOD transitions monotonically from High (0) to Medium (1) to Low (2)', () => {
  assert.equal(selectVehicleLodLevel(18), 0);
  assert.equal(selectVehicleLodLevel(35.9), 0);
  assert.equal(selectVehicleLodLevel(42), 1);
  assert.equal(selectVehicleLodLevel(67.9), 1);
  assert.equal(selectVehicleLodLevel(75), 2);
});

test('Tree LOD classifies into High (0), Medium (1), Impostor (2), and Culled (-1) beyond fog wall', () => {
  assert.equal(classifyTreeLod(30, 124), 0);
  assert.equal(classifyTreeLod(65, 124), 1);
  assert.equal(classifyTreeLod(102, 124), 2);
  assert.equal(classifyTreeLod(145, 124), -1);
});
