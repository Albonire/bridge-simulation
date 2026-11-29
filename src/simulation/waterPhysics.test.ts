import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  WaterRipplePool,
  sampleRiverSurface,
  evaluateRippleHeight,
  computeWaterBodyForces,
  MAX_WATER_RIPPLES,
} from './waterPhysics';
import { WATER_LEVEL_Y } from './trussEngine';

describe('Water Physics Simulation', () => {
  it('smooth Gerstner swells vary organically with time, wind, and bank proximity', () => {
    const centerCalm = sampleRiverSurface(0, 0, 1.0, 0);
    const centerWindy = sampleRiverSurface(0, 0, 1.0, 120);
    const bankSample = sampleRiverSurface(16.5, 0, 1.0, 40);

    assert.ok(Math.abs(centerCalm.surfaceY - WATER_LEVEL_Y) < 0.35, 'Wave amplitude stays physically realistic');
    assert.ok(centerWindy.flowVz > centerCalm.flowVz, 'Strong wind increases downstream surface current');
    assert.ok(centerCalm.flowVz > bankSample.flowVz, 'Open-channel flow is faster in deep center than near banks');
  });

  it('splash ripples propagate outward from impact origin and decay smoothly with distance and time', () => {
    const pool = new WaterRipplePool();
    pool.spawnSplash(2.0, -1.0, 10.0, 1.5);
    assert.equal(pool.ripples.length, 1);

    const r = pool.ripples[0];
    // At t = 11.0 (age 1s), wave crest is at radius = speed * 1.0 (~4.175m)
    const crestRadius = r.speed * 1.0;
    const atCrest = Math.abs(evaluateRippleHeight(r, 2.0 + crestRadius, -1.0, 11.0));
    const farAway = Math.abs(evaluateRippleHeight(r, 2.0 + 35.0, -1.0, 11.0));
    const lateCrest = Math.abs(evaluateRippleHeight(r, 2.0 + r.speed * 4.5, -1.0, 14.5));

    assert.ok(atCrest > 0.1, `Expected strong ripple crest height, got ${atCrest}`);
    assert.ok(farAway < 0.005, 'Ripple should not reach 35m away after 1 second');
    assert.ok(lateCrest < atCrest * 0.45, 'Ripple amplitude decays over time and radius');

    // Pool caps cleanly at MAX_WATER_RIPPLES
    for (let i = 0; i < MAX_WATER_RIPPLES + 5; i++) {
      pool.spawnSplash(i, 0, 10.0 + i * 0.1, 1.0);
    }
    assert.equal(pool.ripples.length, MAX_WATER_RIPPLES);
  });

  it('submerged objects experience upward buoyancy, strong water drag, and downstream river current push', () => {
    const sample = sampleRiverSurface(0, 0, 2.0, 30);
    const inAir = computeWaterBodyForces(sample.surfaceY + 2.0, { x: 0, y: -5, z: 0 }, sample);
    assert.equal(inAir.submergedFraction, 0);
    assert.equal(inAir.ay, 0);

    const plunging = computeWaterBodyForces(sample.surfaceY - 1.2, { x: 0, y: -6.0, z: 0 }, sample);
    assert.equal(plunging.submergedFraction, 1);
    assert.ok(plunging.ay > 15, 'Downward plunging body receives strong upward buoyancy + water drag');
    assert.ok(plunging.az > 0, 'Submerged stationary body is pushed downstream along +Z river flow');
  });
});
