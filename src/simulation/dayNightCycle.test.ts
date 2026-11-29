import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateDayNightCycle,
  formatSolarClock,
  normalizeSolarHour,
} from './dayNightCycle';

test('Day-night cycle moves sun across the sky from east at dawn to west at dusk', () => {
  const dawn = evaluateDayNightCycle(6.5);
  const noon = evaluateDayNightCycle(12.0);
  const afternoon = evaluateDayNightCycle(17.5);

  assert.equal(dawn.phaseLabel, 'Amanecer');
  assert.equal(noon.phaseLabel, 'Día');
  assert.equal(afternoon.phaseLabel, 'Atardecer');

  assert.ok(dawn.sunDirection.x < -0.5, 'Sun should rise on the east (-X) side at dawn');
  assert.ok(noon.sunDirection.y > 0.75, 'Sun should peak high overhead at noon');
  assert.ok(afternoon.sunDirection.x > 0.5, 'Sun should move to the west (+X) side at dusk');
});

test('Color temperature shifts from warm tones at dawn to cool tones at dusk and enables night lamps', () => {
  const dawn = evaluateDayNightCycle(6.3);
  const dusk = evaluateDayNightCycle(18.4);
  const night = evaluateDayNightCycle(22.5);

  // Dawn: warm amber/red dominant over blue
  assert.ok(
    dawn.keyLightColor.r > dawn.keyLightColor.b + 0.35,
    'Dawn key light must be distinctly warm (R >> B)'
  );
  assert.ok(
    dawn.hemiSkyColor.r > dawn.hemiSkyColor.b + 0.15,
    'Dawn ambient sky light must carry warm sunrise warmth'
  );

  // Dusk: cool blue dominant over red in ambient & key lighting
  assert.ok(
    dusk.hemiSkyColor.b > dusk.hemiSkyColor.r + 0.25,
    'Dusk ambient light must shift to cool blue-indigo tones (B >> R)'
  );
  assert.ok(
    dusk.keyLightColor.b > dusk.keyLightColor.r,
    'Dusk key light must cool down relative to dawn'
  );

  // Night: stars and bridge luminaires illuminate automatically
  assert.equal(night.phaseLabel, 'Noche');
  assert.ok(night.starVisibility > 0.9, 'Stars must be visible at night');
  assert.ok(night.nightLampFactor > 0.95, 'Bridge luminaires must turn on at night');
  assert.ok(night.sunPosition.y > 10, 'Nocturnal moonlight shadow caster must remain safely above horizon');
});

test('Solar hour normalization and HH:MM clock formatting wrap cleanly across midnight', () => {
  assert.equal(normalizeSolarHour(25.5), 1.5);
  assert.equal(normalizeSolarHour(-1.5), 22.5);
  assert.equal(formatSolarClock(6.25), '06:15');
  assert.equal(formatSolarClock(18.5), '18:30');
});
