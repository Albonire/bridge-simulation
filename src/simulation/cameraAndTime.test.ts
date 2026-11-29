import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialScenicFailureState,
  stepScenicFailure,
  computeFollowCameraGoal,
  computeFailureFocusCameraGoal,
  CRITICAL_SLOWMO_SCALE,
  SCENIC_FAILURE_DURATION,
} from './cameraAndTime';
import { WATER_LEVEL_Y } from './trussEngine';

test('Scenic slow-motion stays 1.0x when disabled or when bridge is intact', () => {
  const init = createInitialScenicFailureState();

  const disabledInFailure = stepScenicFailure({
    state: init,
    slowMoOnFailure: false,
    status: 'Falla',
    failedMembers: 3,
    collapsed: true,
    maxStressPercent: 140,
    currentScale: 1.0,
    dt: 0.05,
    latestFailurePoint: { x: 2, y: 4.5, z: 3.4 },
    fallbackFocusPoint: { x: 0, y: 2, z: 0 },
  });
  assert.equal(disabledInFailure.timeScale, 1.0);
  assert.equal(disabledInFailure.isSlowMoActive, false);
  assert.equal(disabledInFailure.isFocusingFailure, false);

  const enabledButStable = stepScenicFailure({
    state: init,
    slowMoOnFailure: true,
    status: 'Estable',
    failedMembers: 0,
    collapsed: false,
    maxStressPercent: 45,
    currentScale: 1.0,
    dt: 0.05,
    fallbackFocusPoint: { x: 0, y: 2, z: 0 },
  });
  assert.equal(enabledButStable.timeScale, 1.0);
  assert.equal(enabledButStable.isSlowMoActive, false);
  assert.equal(enabledButStable.isFocusingFailure, false);
});

test('Scenic failure slow-motion focuses fracture temporarily (~4.2s), ends non-perpetually, and resets cleanly', () => {
  let state = createInitialScenicFailureState();
  let scale = 1.0;
  let sawSlowMo = false;
  let sawFocus = false;
  let sawCompletion = false;

  const fracturePos = { x: -4.2, y: 5.2, z: 3.4 };

  // Step 1.2s into failure -> should be in active scenic slow-motion focusing fracturePos
  for (let i = 0; i < 24; i++) {
    const res = stepScenicFailure({
      state,
      slowMoOnFailure: true,
      status: 'Falla',
      failedMembers: 2,
      collapsed: true,
      maxStressPercent: 128,
      currentScale: scale,
      dt: 0.05,
      latestFailurePoint: i === 0 ? fracturePos : null,
      fallbackFocusPoint: { x: 0, y: 2, z: 0 },
    });
    state = res.nextState;
    scale = res.timeScale;
    if (res.isSlowMoActive) sawSlowMo = true;
    if (res.isFocusingFailure) sawFocus = true;
  }

  assert.equal(sawSlowMo, true, 'Slow-mo must engage during critical failure');
  assert.equal(sawFocus, true, 'Camera must actively focus the fracture point');
  assert.equal(state.phase, 'active');
  assert.ok(
    Math.abs(scale - CRITICAL_SLOWMO_SCALE) < 0.03,
    `Expected timeScale near ${CRITICAL_SLOWMO_SCALE}, got ${scale}`
  );
  assert.equal(state.focusPoint.x, fracturePos.x);
  assert.equal(state.focusPoint.y, fracturePos.y);

  // Advance past SCENIC_FAILURE_DURATION (~4.2s) -> must NOT be perpetual; returns to 1.0x speed
  for (let i = 0; i < 85; i++) {
    const res = stepScenicFailure({
      state,
      slowMoOnFailure: true,
      status: 'Falla',
      failedMembers: 5,
      collapsed: true,
      maxStressPercent: 145,
      currentScale: scale,
      dt: 0.05,
      latestFailurePoint: null,
      fallbackFocusPoint: { x: 0, y: 2, z: 0 },
    });
    state = res.nextState;
    scale = res.timeScale;
    if (res.justCompleted) sawCompletion = true;
  }

  assert.equal(sawCompletion, true, 'Scenic failure window must complete cleanly');
  assert.equal(state.phase, 'completed', 'Phase must enter completed (non-perpetual)');
  assert.ok(scale > 0.97, `Expected timeScale restored near 1.0 after scenic window, got ${scale}`);

  // Resetting bridge restores idle state so the next test can trigger scenic failure again
  const afterReset = stepScenicFailure({
    state,
    slowMoOnFailure: true,
    status: 'Estable',
    failedMembers: 0,
    collapsed: false,
    maxStressPercent: 38,
    currentScale: scale,
    dt: 0.05,
    fallbackFocusPoint: { x: 0, y: 2, z: 0 },
  });
  assert.equal(afterReset.nextState.phase, 'idle');
});

test('Failure-focus camera orbits close around the exact fracture point and stays above river level', () => {
  const fracture = { x: 3.0, y: 4.8, z: 3.4 };
  const startShot = computeFailureFocusCameraGoal(fracture, 0, 1440 / 900);
  const endShot = computeFailureFocusCameraGoal(fracture, SCENIC_FAILURE_DURATION, 1440 / 900);

  assert.equal(startShot.target.x, fracture.x);
  assert.equal(startShot.target.y, fracture.y);
  assert.ok(
    Math.hypot(endShot.position.x - startShot.position.x, endShot.position.z - startShot.position.z) > 2.5,
    'Scenic failure camera should sweep gently around the fracture zone'
  );

  const portraitShot = computeFailureFocusCameraGoal(fracture, 1.0, 390 / 844);
  const desktopShot = computeFailureFocusCameraGoal(fracture, 1.0, 1440 / 900);
  const portraitDist = Math.hypot(
    portraitShot.position.x - fracture.x,
    portraitShot.position.z - fracture.z
  );
  const desktopDist = Math.hypot(
    desktopShot.position.x - fracture.x,
    desktopShot.position.z - fracture.z
  );
  assert.ok(portraitDist > desktopDist, 'Portrait mobile view must step slightly back to frame the failure');

  const lowShot = computeFailureFocusCameraGoal({ x: 0, y: WATER_LEVEL_Y - 3, z: 0 }, 1.0, 1.6);
  assert.ok(lowShot.position.y > WATER_LEVEL_Y + 2.5, 'Failure camera must stay safely above river water');
});

test('Follow-truck camera tracks moving truck smoothly and adapts for portrait phones', () => {
  const left = computeFollowCameraGoal({ x: -16, y: 0.2, z: 0 }, 1.6);
  const right = computeFollowCameraGoal({ x: 14, y: -0.4, z: 0.3 }, 1.6);
  assert.ok(right.target.x - left.target.x > 29);
  assert.ok(right.position.x - left.position.x > 29);

  const portrait = computeFollowCameraGoal({ x: 0, y: 0, z: 0 }, 390 / 844);
  const desktop = computeFollowCameraGoal({ x: 0, y: 0, z: 0 }, 1440 / 900);
  assert.ok(portrait.position.z > desktop.position.z);
});
