import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAudioMix, computeDeckSeamThumpGain } from './audioParams';

test('Ambient wind gain, filter cutoff, and aeolian whistle scale monotonically with wind speed', () => {
  const calm = computeAudioMix({
    windKmh: 0,
    loadTons: 45,
    truckSpeedMs: 0,
    maxStressPercent: 40,
    material: 'a36',
    collapsed: false,
    muted: false,
    elapsed: 0,
  });

  const gale = computeAudioMix({
    windKmh: 140,
    loadTons: 45,
    truckSpeedMs: 0,
    maxStressPercent: 40,
    material: 'a36',
    collapsed: false,
    muted: false,
    elapsed: 0,
  });

  assert.ok(gale.windGain > calm.windGain * 4, `Expected gale windGain (${gale.windGain}) >> calm (${calm.windGain})`);
  assert.ok(gale.windFilterHz > calm.windFilterHz * 2.5, 'Expected gale wind bandpass cutoff to brighten significantly');
  assert.equal(calm.windWhistleGain, 0, 'Calm wind should have zero aeolian truss whistle');
  assert.ok(gale.windWhistleGain > 0.08, 'High wind should excite aeolian truss whistle');
});

test('Truck rolling noise and diesel engine volume scale dynamically with both load and rolling speed', () => {
  const stoppedLight = computeAudioMix({
    windKmh: 15,
    loadTons: 10,
    truckSpeedMs: 0,
    maxStressPercent: 25,
    material: 'a36',
    collapsed: false,
    muted: false,
    elapsed: 1,
  });

  const rollingLight = computeAudioMix({
    windKmh: 15,
    loadTons: 10,
    truckSpeedMs: 4.1,
    maxStressPercent: 25,
    material: 'a36',
    collapsed: false,
    muted: false,
    elapsed: 1,
  });

  const rollingHeavy = computeAudioMix({
    windKmh: 15,
    loadTons: 140,
    truckSpeedMs: 4.1,
    maxStressPercent: 60,
    material: 'high_strength',
    collapsed: false,
    muted: false,
    elapsed: 1,
  });

  assert.equal(stoppedLight.tireRollGain, 0, 'Stationary truck should have zero tire rolling sound');
  assert.ok(rollingLight.tireRollGain > 0.04, 'Moving truck should produce tire rolling sound');
  assert.ok(
    rollingHeavy.tireRollGain > rollingLight.tireRollGain * 2.5,
    `Heavy rolling (${rollingHeavy.tireRollGain}) must be much louder than light rolling (${rollingLight.tireRollGain})`
  );
  assert.ok(
    rollingHeavy.truckEngineGain > rollingLight.truckEngineGain * 1.4,
    'Heavier ballast load should increase diesel engine strain volume'
  );

  const thumpLight = computeDeckSeamThumpGain(10, 4.1);
  const thumpHeavy = computeDeckSeamThumpGain(140, 4.1);
  assert.equal(computeDeckSeamThumpGain(100, 0), 0);
  assert.ok(thumpHeavy > thumpLight * 2.2, 'Expansion-joint axle thump must scale with load weight');
});

test('Metallic creaks stay silent under low stress, intensify sharply near yield, and stop after collapse', () => {
  const lowStress = computeAudioMix({
    windKmh: 20,
    loadTons: 40,
    truckSpeedMs: 0,
    maxStressPercent: 42,
    material: 'a36',
    collapsed: false,
    muted: false,
    elapsed: 2,
  });

  const alertStress = computeAudioMix({
    windKmh: 20,
    loadTons: 120,
    truckSpeedMs: 0,
    maxStressPercent: 86,
    material: 'a36',
    collapsed: false,
    muted: false,
    elapsed: 2,
  });

  const criticalAluminum = computeAudioMix({
    windKmh: 20,
    loadTons: 95,
    truckSpeedMs: 0,
    maxStressPercent: 98,
    material: 'aluminum',
    collapsed: false,
    muted: false,
    elapsed: 2,
  });

  const collapsed = computeAudioMix({
    windKmh: 20,
    loadTons: 150,
    truckSpeedMs: 0,
    maxStressPercent: 140,
    material: 'aluminum',
    collapsed: true,
    muted: false,
    elapsed: 2,
  });

  assert.equal(lowStress.creakIntensity, 0, 'Low stress should not creak');
  assert.ok(alertStress.creakIntensity > 0.5, 'Alert stress (86%) should produce strong metallic creaks');
  assert.ok(criticalAluminum.creakIntensity > alertStress.creakIntensity, '98% stress should peak creak intensity');
  assert.ok(criticalAluminum.materialPitchMul > alertStress.materialPitchMul, 'Aluminum should ring at higher resonance pitch');
  assert.equal(collapsed.creakIntensity, 0, 'Collapsed bridge stops continuous static creaking');
});

test('Muted state forces masterGain to zero', () => {
  const muted = computeAudioMix({
    windKmh: 120,
    loadTons: 140,
    truckSpeedMs: 4.5,
    maxStressPercent: 95,
    material: 'a36',
    collapsed: false,
    muted: true,
    elapsed: 3,
  });
  assert.equal(muted.masterGain, 0);
});
