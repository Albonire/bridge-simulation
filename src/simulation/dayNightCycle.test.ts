import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CYCLE_HOURS_PER_SEC,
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
  const dawn = evaluateDayNightCycle(6.4);
  const dusk = evaluateDayNightCycle(18.6);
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

test('Solar cycle transitions smoothly across all 24 hours with zero abrupt shadow/intensity snaps', () => {
  assert.ok(
    DEFAULT_CYCLE_HOURS_PER_SEC <= 0.12,
    `Expected calmer solar cycle speed, got ${DEFAULT_CYCLE_HOURS_PER_SEC}`
  );

  const steps = 240;
  let prev = evaluateDayNightCycle(0);
  for (let i = 1; i <= steps; i++) {
    const h = (i / steps) * 24;
    const curr = evaluateDayNightCycle(h);

    // Smooth intensity & exposure derivatives (no sudden jump!)
    const dIntensity = Math.abs(curr.keyLightIntensity - prev.keyLightIntensity);
    const dExposure = Math.abs(curr.exposure - prev.exposure);
    const dSky = Math.max(
      Math.abs(curr.skyHorizonColor.r - prev.skyHorizonColor.r),
      Math.abs(curr.skyHorizonColor.g - prev.skyHorizonColor.g),
      Math.abs(curr.skyHorizonColor.b - prev.skyHorizonColor.b)
    );
    assert.ok(dIntensity < 0.35, `Abrupt keyLightIntensity jump ${dIntensity.toFixed(3)} at h=${h.toFixed(2)}`);
    assert.ok(dExposure < 0.02, `Abrupt exposure jump ${dExposure.toFixed(4)} at h=${h.toFixed(2)}`);
    assert.ok(dSky < 0.08, `Abrupt sky horizon color jump ${dSky.toFixed(3)} at h=${h.toFixed(2)}`);

    // Whenever the shadow caster switches between sun & moon, directional intensity must be near-zero so shadows never snap
    const posJump = Math.hypot(
      curr.sunPosition.x - prev.sunPosition.x,
      curr.sunPosition.y - prev.sunPosition.y,
      curr.sunPosition.z - prev.sunPosition.z
    );
    if (posJump > 12) {
      assert.ok(
        Math.max(curr.keyLightIntensity, prev.keyLightIntensity) < 0.15,
        `Shadow caster switched while directional light was still bright (${curr.keyLightIntensity.toFixed(2)}) at h=${h.toFixed(2)}`
      );
    }

    prev = curr;
  }
});

test('Solar hour normalization and HH:MM clock formatting wrap cleanly across midnight', () => {
  assert.equal(normalizeSolarHour(25.5), 1.5);
  assert.equal(normalizeSolarHour(-1.5), 22.5);
  assert.equal(formatSolarClock(6.25), '06:15');
  assert.equal(formatSolarClock(18.5), '18:30');
});
