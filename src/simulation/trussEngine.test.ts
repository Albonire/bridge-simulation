import test from 'node:test';
import assert from 'node:assert/strict';
import { WarrenTrussEngine, NUM_BAYS } from './trussEngine';

test('Warren truss topology builds expected nodes, supports, and members', () => {
  const engine = new WarrenTrussEngine();
  assert.equal(engine.nodes.length, 34);
  assert.equal(engine.bottomLeftIds.length, NUM_BAYS + 1);
  assert.equal(engine.topLeftIds.length, NUM_BAYS);

  const leftPin = engine.nodes[engine.bottomLeftIds[0]];
  assert.equal(leftPin.fixedX, true);
  assert.equal(leftPin.fixedY, true);
  assert.equal(leftPin.fixedZ, true);

  const rightRoller = engine.nodes[engine.bottomLeftIds[NUM_BAYS]];
  assert.equal(rightRoller.fixedX, false);
  assert.equal(rightRoller.fixedY, true);
  assert.equal(rightRoller.fixedZ, true);

  assert.ok(engine.members.length >= 100);
});

test('Under mid-span gravity load, bottom chords are in tension and top chords in compression', () => {
  const engine = new WarrenTrussEngine();
  const telemetry = engine.solveStaticImmediate({
    loadTons: 45,
    loadPosition: 0.5,
    windKmh: 0,
    material: 'a36',
  });

  assert.equal(telemetry.status, 'Estable');
  assert.ok(telemetry.maxDeflectionMm > 5 && telemetry.maxDeflectionMm < 58, `Unexpected deflection: ${telemetry.maxDeflectionMm} mm`);
  assert.ok(telemetry.maxStressPercent > 15 && telemetry.maxStressPercent < 70, `Unexpected stress: ${telemetry.maxStressPercent}%`);

  const midBottom = engine.members.filter((m) => m.category === 'bottom_chord');
  const midTop = engine.members.filter((m) => m.category === 'top_chord');

  assert.ok(midBottom.every((m) => m.axialForce > 0), 'Bottom chords must be in tension');
  assert.ok(midTop.every((m) => m.axialForce < 0), 'Top chords must be in compression');
});

test('Aluminum deflects significantly more than Steel A36 under identical load', () => {
  const steelEngine = new WarrenTrussEngine();
  const alumEngine = new WarrenTrussEngine();

  const steelTel = steelEngine.solveStaticImmediate({
    loadTons: 40,
    loadPosition: 0.5,
    windKmh: 0,
    material: 'a36',
  });

  const alumTel = alumEngine.solveStaticImmediate({
    loadTons: 40,
    loadPosition: 0.5,
    windKmh: 0,
    material: 'aluminum',
  });

  assert.ok(
    alumTel.maxDeflectionMm > steelTel.maxDeflectionMm * 2.1,
    `Expected aluminum (${alumTel.maxDeflectionMm}mm) > 2.1x steel (${steelTel.maxDeflectionMm}mm)`
  );
});

test('Elasto-plastic softening activates near yield before complete fracture', () => {
  const engine = new WarrenTrussEngine();
  // 138t A36 places midspan chords into 88-96% elasto-plastic softening regime
  engine.solveStaticImmediate({
    loadTons: 138,
    loadPosition: 0.5,
    windKmh: 0,
    material: 'a36',
  });
  for (let i = 0; i < 10; i++) {
    engine.step(0.025, {
      loadTons: 138,
      loadPosition: 0.5,
      windKmh: 0,
      material: 'a36',
    });
  }
  const yielded = engine.members.filter((m) => m.plasticDamage > 0);
  assert.ok(yielded.length > 0, 'Expected at least one bar to accumulate elasto-plastic damage near yield');
  assert.ok(yielded.some((m) => m.stiffnessFactor < 1.0), 'Yielded bar must soften tangent stiffness');
});

test('High-strength steel survives 150t while Aluminum collapses and records failure events', () => {
  const hsEngine = new WarrenTrussEngine();
  const hsTel = hsEngine.solveStaticImmediate({
    loadTons: 150,
    loadPosition: 0.5,
    windKmh: 20,
    material: 'high_strength',
  });
  assert.notEqual(hsTel.status, 'Falla', `High strength steel should survive 150t, got stress ${hsTel.maxStressPercent}%`);

  const alumEngine = new WarrenTrussEngine();
  let tel = alumEngine.solveStaticImmediate({
    loadTons: 150,
    loadPosition: 0.5,
    windKmh: 30,
    material: 'aluminum',
  });
  for (let i = 0; i < 65; i++) {
    tel = alumEngine.step(0.03, {
      loadTons: 150,
      loadPosition: 0.5,
      windKmh: 30,
      material: 'aluminum',
    });
  }
  assert.equal(tel.status, 'Falla');
  assert.ok(tel.failedMembers > 0, 'Aluminum under 150t must rupture members');
  assert.equal(tel.collapsed, true, 'Aluminum under 150t must enter progressive collapse');
  assert.ok(alumEngine.pendingFailureEvents.length > 0, 'Failure events must be recorded for FX');

  alumEngine.reset();
  assert.equal(alumEngine.pendingFailureEvents.length, 0);
  const restored = alumEngine.solveStaticImmediate({
    loadTons: 40,
    loadPosition: 0.5,
    windKmh: 10,
    material: 'a36',
  });
  assert.equal(restored.status, 'Estable');
  assert.equal(restored.failedMembers, 0);
  assert.equal(restored.collapsed, false);
});

test('Lateral wind produces downwind Z displacement and leeward overturning transfer', () => {
  const engine = new WarrenTrussEngine();
  engine.solveStaticImmediate({
    loadTons: 60,
    loadPosition: 0.5,
    windKmh: 130,
    material: 'a36',
  });
  for (let i = 0; i < 20; i++) {
    engine.step(0.03, {
      loadTons: 60,
      loadPosition: 0.5,
      windKmh: 130,
      material: 'a36',
    });
  }
  const midTop = engine.nodes[engine.topLeftIds[3]];
  assert.ok(midTop.disp.z > 0.001, `Expected positive lateral wind drift Z, got ${midTop.disp.z}`);
});
