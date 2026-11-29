import { StructuralStatus, WATER_LEVEL_Y } from './trussEngine';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface ScenicFailureState {
  phase: 'idle' | 'active' | 'completed';
  elapsedReal: number;
  focusPoint: Vec3Like;
  userInterruptedCamera: boolean;
}

export interface ScenicFailureInput {
  state: ScenicFailureState;
  slowMoOnFailure: boolean;
  status: StructuralStatus;
  failedMembers: number;
  collapsed: boolean;
  maxStressPercent: number;
  currentScale: number;
  dt: number;
  latestFailurePoint?: Vec3Like | null;
  fallbackFocusPoint: Vec3Like;
}

export interface ScenicFailureStepResult {
  nextState: ScenicFailureState;
  timeScale: number;
  isSlowMoActive: boolean;
  isFocusingFailure: boolean;
  justCompleted: boolean;
}

export const CRITICAL_SLOWMO_SCALE = 0.22;
/** Total real-time duration (seconds) of the scenic slow-motion failure focus shot. */
export const SCENIC_FAILURE_DURATION = 3.8;
/** Real-time second at which slow-motion begins ramping smoothly back to 1.0x speed. */
export const SCENIC_SLOWMO_HOLD_END = 2.9;

export function createInitialScenicFailureState(): ScenicFailureState {
  return {
    phase: 'idle',
    elapsedReal: 0,
    focusPoint: { x: 0, y: 2.0, z: 0 },
    userInterruptedCamera: false,
  };
}

/**
 * Pure time-limited scenic slow-motion & failure-focus director.
 * - Triggers once when critical failure begins (if slowMoOnFailure is enabled).
 * - Holds 0.22x slow motion for ~2.9s real time while focusing directly on the fracture point,
 *   then ramps smoothly back to 1.0x by 3.8s and hands camera control back (never perpetual).
 * - Resets cleanly back to 'idle' whenever the bridge is restored to intact state.
 */
export function stepScenicFailure(input: ScenicFailureInput): ScenicFailureStepResult {
  const realDt = Math.max(0.001, Math.min(0.5, input.dt));
  const isCriticalFailure =
    input.status === 'Falla' || input.failedMembers > 0 || input.collapsed;
  const isIntact =
    input.status !== 'Falla' && input.failedMembers === 0 && !input.collapsed;

  let phase = input.state.phase;
  let elapsedReal = input.state.elapsedReal;
  let focusPoint: Vec3Like = { ...input.state.focusPoint };
  let userInterruptedCamera = input.state.userInterruptedCamera;
  let justCompleted = false;

  if (isIntact) {
    phase = 'idle';
    elapsedReal = 0;
    userInterruptedCamera = false;
  } else if (phase === 'idle' && isCriticalFailure && input.slowMoOnFailure) {
    phase = 'active';
    elapsedReal = 0;
    userInterruptedCamera = false;
    const anchor = input.latestFailurePoint ?? input.fallbackFocusPoint;
    focusPoint = { x: anchor.x, y: anchor.y, z: anchor.z };
  } else if (phase === 'active') {
    if (!input.slowMoOnFailure) {
      phase = 'completed';
      justCompleted = true;
    } else {
      elapsedReal += realDt;
      // Gently bias focus toward cascading secondary fractures during the first 1.5s
      if (input.latestFailurePoint && elapsedReal < 1.5) {
        focusPoint = {
          x: focusPoint.x + (input.latestFailurePoint.x - focusPoint.x) * 0.35,
          y: focusPoint.y + (input.latestFailurePoint.y - focusPoint.y) * 0.35,
          z: focusPoint.z + (input.latestFailurePoint.z - focusPoint.z) * 0.35,
        };
      }
      if (elapsedReal >= SCENIC_FAILURE_DURATION) {
        phase = 'completed';
        justCompleted = true;
      }
    }
  }

  let targetScale = 1.0;
  if (phase === 'active' && input.slowMoOnFailure) {
    if (elapsedReal <= SCENIC_SLOWMO_HOLD_END) {
      targetScale = CRITICAL_SLOWMO_SCALE;
    } else {
      const rampT = Math.max(
        0,
        Math.min(
          1,
          (elapsedReal - SCENIC_SLOWMO_HOLD_END) /
            Math.max(0.01, SCENIC_FAILURE_DURATION - SCENIC_SLOWMO_HOLD_END)
        )
      );
      const smooth = rampT * rampT * (3 - 2 * rampT);
      targetScale = CRITICAL_SLOWMO_SCALE + (1.0 - CRITICAL_SLOWMO_SCALE) * smooth;
    }
  } else if (phase === 'idle' && input.slowMoOnFailure && input.maxStressPercent >= 98) {
    // Brief tactile pre-fracture deceleration right at the 98..100% rupture threshold
    targetScale = 0.58;
  }

  const lambda = targetScale < input.currentScale ? 13.5 : 8.5;
  const alpha = 1 - Math.exp(-lambda * realDt);
  let nextScale = input.currentScale + (targetScale - input.currentScale) * alpha;
  if (Math.abs(nextScale - targetScale) < 0.004) {
    nextScale = targetScale;
  }

  return {
    nextState: {
      phase,
      elapsedReal,
      focusPoint,
      userInterruptedCamera,
    },
    timeScale: nextScale,
    isSlowMoActive: phase === 'active' && input.slowMoOnFailure && nextScale < 0.88,
    isFocusingFailure: phase === 'active' && input.slowMoOnFailure && !userInterruptedCamera,
    justCompleted,
  };
}

export interface CameraGoal {
  target: Vec3Like;
  position: Vec3Like;
}

/**
 * Computes the immersive technical close-up 3/4 tracking camera target & position
 * anchored to the moving heavy ballast test truck.
 */
export function computeFollowCameraGoal(
  truckPos: Vec3Like,
  aspect: number
): CameraGoal {
  const isPortrait = aspect < 0.85;
  const offsetX = isPortrait ? 13.8 : 11.2;
  const offsetY = isPortrait ? 5.6 : 4.35;
  const offsetZ = isPortrait ? 20.5 : 15.2;

  const targetY = Math.max(WATER_LEVEL_Y + 2.2, truckPos.y + 1.65);
  const camY = Math.max(WATER_LEVEL_Y + 3.0, targetY + offsetY);

  return {
    target: {
      x: truckPos.x + 0.6,
      y: targetY,
      z: truckPos.z,
    },
    position: {
      x: truckPos.x + offsetX,
      y: camY,
      z: truckPos.z + offsetZ,
    },
  };
}

/**
 * Computes a dramatic scenic close-up camera orbit focused directly on the structural fracture zone.
 * Approaches cleanly from the viewer's current side (viewerZ) so the camera never clips through trusses.
 */
export function computeFailureFocusCameraGoal(
  focusPoint: Vec3Like,
  elapsedReal: number,
  aspect: number,
  viewerZ = 1
): CameraGoal {
  const isPortrait = aspect < 0.85;
  const progress = Math.max(0, Math.min(1, elapsedReal / SCENIC_FAILURE_DURATION));
  const smooth = progress * progress * (3 - 2 * progress);

  const radius = isPortrait ? 17.2 : 12.8;
  const orbitAngle = 0.48 + smooth * 0.36;
  const zSign = viewerZ < 0 ? -1 : 1;
  const xSign = focusPoint.x > 6 ? -1 : 1;

  const targetY = Math.max(WATER_LEVEL_Y + 2.2, focusPoint.y);
  const elevY = isPortrait ? 4.8 : 3.6;
  const camX = focusPoint.x + xSign * Math.sin(orbitAngle) * radius;
  const camZ = focusPoint.z + zSign * Math.cos(orbitAngle) * radius;
  const camY = Math.max(WATER_LEVEL_Y + 3.0, targetY + elevY - smooth * 0.45);

  return {
    target: {
      x: focusPoint.x,
      y: targetY,
      z: focusPoint.z,
    },
    position: {
      x: camX,
      y: camY,
      z: camZ,
    },
  };
}
