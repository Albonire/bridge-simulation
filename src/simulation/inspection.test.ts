import test from 'node:test';
import assert from 'node:assert/strict';
import { WarrenTrussEngine } from './trussEngine';
import {
  buildInspectedElementSnapshot,
  computeClampedTooltipBox,
  selectClosestNodeForHit,
  selectDominantMemberForNode,
} from './inspection';

test('selectClosestNodeForHit picks the exact structural node nearest the 3D click point', () => {
  const engine = new WarrenTrussEngine();
  const member = engine.members.find((m) => m.category === 'bottom_chord')!;
  const nodeA = engine.nodes[member.nodeA];
  const nodeB = engine.nodes[member.nodeB];

  const nearA = selectClosestNodeForHit(member, nodeA, nodeB, {
    x: nodeA.pos.x + 0.5,
    y: nodeA.pos.y,
    z: nodeA.pos.z,
  });
  assert.equal(nearA.primaryNodeId, member.nodeA);
  assert.equal(nearA.otherNodeId, member.nodeB);

  const nearB = selectClosestNodeForHit(member, nodeA, nodeB, {
    x: nodeB.pos.x - 0.4,
    y: nodeB.pos.y,
    z: nodeB.pos.z,
  });
  assert.equal(nearB.primaryNodeId, member.nodeB);
  assert.equal(nearB.otherNodeId, member.nodeA);
});

test('buildInspectedElementSnapshot returns accurate signed stress (MPa), axial force (kN), and regime', () => {
  const engine = new WarrenTrussEngine();
  engine.solveStaticImmediate({
    loadTons: 65,
    loadPosition: 0.5,
    windKmh: 20,
    material: 'a36',
  });

  // Mid-span bottom chord should be in positive tension
  const midBottom = engine.members.find(
    (m) =>
      m.category === 'bottom_chord' &&
      Math.abs((engine.nodes[m.nodeA].rest.x + engine.nodes[m.nodeB].rest.x) * 0.5) < 4
  )!;
  const snapTension = buildInspectedElementSnapshot(engine, midBottom.id, midBottom.nodeA, 'a36');
  assert.ok(snapTension);
  assert.equal(snapTension.regime, 'Tracción');
  assert.ok(snapTension.axialForceKn > 50, `Expected positive tension kN, got ${snapTension.axialForceKn}`);
  assert.ok(snapTension.stressMpa > 10, `Expected positive stress MPa, got ${snapTension.stressMpa}`);
  assert.ok(snapTension.utilizationPercent > 5);
  assert.equal(snapTension.categoryLabel, 'Cordón inferior');

  // Mid-span top chord should be in negative compression
  const midTop = engine.members.find(
    (m) =>
      m.category === 'top_chord' &&
      Math.abs((engine.nodes[m.nodeA].rest.x + engine.nodes[m.nodeB].rest.x) * 0.5) < 4
  )!;
  const snapComp = buildInspectedElementSnapshot(engine, midTop.id, midTop.nodeB, 'a36');
  assert.ok(snapComp);
  assert.equal(snapComp.regime, 'Compresión');
  assert.ok(snapComp.axialForceKn < -50, `Expected negative compression kN, got ${snapComp.axialForceKn}`);
  assert.ok(snapComp.stressMpa < -10, `Expected negative stress MPa, got ${snapComp.stressMpa}`);
  assert.ok(snapComp.nodeDeflectionMm > 5);
});

test('selectDominantMemberForNode finds the highest-utilization bar attached to a clicked gusset node', () => {
  const engine = new WarrenTrussEngine();
  engine.solveStaticImmediate({
    loadTons: 80,
    loadPosition: 0.5,
    windKmh: 15,
    material: 'a36',
  });

  const midBottomNodeId = engine.bottomRightIds[4];
  const memberId = selectDominantMemberForNode(engine, midBottomNodeId);
  assert.notEqual(memberId, null);
  const member = engine.members[memberId!];
  assert.ok(member.nodeA === midBottomNodeId || member.nodeB === midBottomNodeId);
});

test('computeClampedTooltipBox flips below when near top edge and stays inside narrow mobile viewports', () => {
  const nearTop = computeClampedTooltipBox(180, 40, 390, 844, 240, 140);
  assert.equal(nearTop.placement, 'below');
  assert.ok(nearTop.left >= 12 && nearTop.left + 240 <= 390 - 12);

  const nearRight = computeClampedTooltipBox(385, 420, 390, 844, 240, 140);
  assert.equal(nearRight.placement, 'above');
  assert.ok(nearRight.left + 240 <= 390 - 12);
});
