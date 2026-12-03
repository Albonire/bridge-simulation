import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRenderQualityProfile } from './webglCapabilities';

test('Chrome 4-texture-unit GPU stays strictly within texture unit limit and disables multi-pass bloom', () => {
  const profile = computeRenderQualityProfile({
    maxTextures: 4,
    isWebGL2: true,
    isSoftwareGl: false,
    supportsHalfFloatRT: true,
    supportsDepthTexture: true,
    devicePixelRatio: 1.5,
    viewportMinDim: 900,
  });

  assert.equal(profile.usePostProcessing, false, 'Must disable 5-sampler UnrealBloomPass on 4-unit GPU');
  assert.ok(
    profile.estimatedMaxMaterialUnits <= 4,
    `Expected <= 4 material texture units, got ${profile.estimatedMaxMaterialUnits}`
  );
  assert.equal(profile.useShadows, true, 'Keep crisp shadows active on 4-unit GPU');
  assert.equal(profile.useEnvMap, true, 'Keep sky reflections active on 4-unit GPU');
  assert.equal(profile.useNormalMap, false);
  assert.equal(profile.useRoughnessMap, false);
  assert.equal(profile.useMetalnessMap, false);
});

test('Full desktop GPU (16 texture units + HalfFloat + DepthTexture) gets full PBR and HDR post-processing', () => {
  const profile = computeRenderQualityProfile({
    maxTextures: 16,
    isWebGL2: true,
    isSoftwareGl: false,
    supportsHalfFloatRT: true,
    supportsDepthTexture: true,
    devicePixelRatio: 2.0,
    viewportMinDim: 1080,
  });

  assert.equal(profile.usePostProcessing, true);
  assert.equal(profile.useNormalMap, true);
  assert.equal(profile.useRoughnessMap, true);
  assert.equal(profile.useMetalnessMap, true);
  assert.equal(profile.shadowMapSize, 2048, 'Uses optimal 2048 shadow map for 4x fill-rate speedup');
  assert.equal(profile.pixelRatio, 1.5, 'Caps HiDPI DPR at 1.5 to cut fragment shader load cleanly');
});

test('Missing HalfFloat render target support disables HDR EffectComposer even with 16 texture units', () => {
  const profile = computeRenderQualityProfile({
    maxTextures: 16,
    isWebGL2: false,
    isSoftwareGl: false,
    supportsHalfFloatRT: false,
    supportsDepthTexture: true,
    devicePixelRatio: 1.0,
    viewportMinDim: 800,
  });

  assert.equal(profile.usePostProcessing, false);
  assert.equal(profile.useNormalMap, true);
  assert.equal(profile.useRoughnessMap, true);
});

test('Software WebGL caps pixelRatio at 1 and shadowMapSize at 1024', () => {
  const profile = computeRenderQualityProfile({
    maxTextures: 16,
    isWebGL2: true,
    isSoftwareGl: true,
    supportsHalfFloatRT: true,
    supportsDepthTexture: true,
    devicePixelRatio: 2.0,
    viewportMinDim: 900,
  });

  assert.equal(profile.pixelRatio, 1);
  assert.equal(profile.shadowMapSize, 1024);
  assert.equal(profile.usePostProcessing, true);
});
