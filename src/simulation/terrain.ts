import { WATER_LEVEL_Y } from './trussEngine';

export interface MutableVec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Pure deterministic canyon gorge heightfield with natural stepped cliff ledges,
 * gravelly riverbanks, flat road approach corridors, and sunlit alpine meadow ridges.
 * Shared between 3D terrain mesh generation and real-time camera-ground clearance clamping.
 */
export function gorgeHeightAt(x: number, z: number): number {
  const absX = Math.abs(x);
  const absZ = Math.abs(z);

  let baseH: number;
  if (absX < 14.5) {
    baseH = WATER_LEVEL_Y - 1.7 + Math.sin(z * 0.08) * 0.35;
  } else if (absX < 25.8) {
    const t = (absX - 14.5) / (25.8 - 14.5);
    const smooth = t * t * (3 - 2 * t);
    const ledge = Math.sin(t * Math.PI * 3.0) * 0.44 * (1 - Math.abs(t - 0.5) * 1.4);
    baseH = (WATER_LEVEL_Y - 1.7) * (1 - smooth) + (-0.35) * smooth + ledge;
  } else {
    baseH = -0.35;
  }

  if (absX >= 23.0 && absZ < 6.4) {
    return -0.25;
  }

  const roadClearance = Math.max(0, Math.min(1, (absZ - 6.2) / 13.5));
  const bankFactor = Math.max(0, Math.min(1, (absX - 19.5) / 18.0));

  const hill1 =
    (Math.sin(x * 0.042 + 0.65) * Math.cos(z * 0.052) + 0.52) * 5.6 * roadClearance * bankFactor;
  const hill2 =
    Math.sin(x * 0.115 - z * 0.085) * 1.65 * roadClearance * Math.min(1, absX / 18);
  const riverBankMask = Math.max(0, Math.min(1, (absX - 15.5) / 14.0));
  const farRidge =
    Math.max(0, (absZ - 34) * 0.22) *
    (0.62 + 0.38 * Math.sin(x * 0.05 + z * 0.035) + 0.2 * Math.cos(x * 0.09)) *
    riverBankMask;

  return baseH + hill1 + hill2 + farRidge;
}

/**
 * Samples a 5-point footprint around (x, z) so the camera near-plane never clips into sloped hills,
 * tall meadow grass, or riverbank embankments.
 */
export function sampleMaxGroundHeightAround(x: number, z: number, radius = 2.6): number {
  const hCenter = gorgeHeightAt(x, z);
  const hPx = gorgeHeightAt(x + radius, z);
  const hNx = gorgeHeightAt(x - radius, z);
  const hPz = gorgeHeightAt(x, z + radius);
  const hNz = gorgeHeightAt(x, z - radius);
  return Math.max(WATER_LEVEL_Y, hCenter, hPx, hNx, hPz, hNz);
}

/**
 * Prevents OrbitControls from ever clipping the camera into terrain, hills, grass tufts,
 * concrete abutments, or beneath the river surface, and keeps panning safely around the bridge.
 */
export function enforceCameraBounds(
  cameraPos: MutableVec3,
  targetPos: MutableVec3,
  minGroundClearance = 3.5
): boolean {
  let clamped = false;

  // 1. Keep orbit target safely centered within the bridge & gorge corridor
  const tx = Math.max(-28, Math.min(28, targetPos.x));
  const tz = Math.max(-22, Math.min(22, targetPos.z));
  const targetFloor = Math.max(WATER_LEVEL_Y + 1.5, gorgeHeightAt(tx, tz) + 0.8);
  const ty = Math.max(targetFloor, Math.min(11.5, targetPos.y));
  if (tx !== targetPos.x || ty !== targetPos.y || tz !== targetPos.z) {
    targetPos.x = tx;
    targetPos.y = ty;
    targetPos.z = tz;
    clamped = true;
  }

  // 2. Keep camera within the scenic valley perimeter so horizon edges stay seamless
  const maxHorizontalRadius = 82;
  const horizDist = Math.hypot(cameraPos.x, cameraPos.z);
  if (horizDist > maxHorizontalRadius) {
    const scale = maxHorizontalRadius / horizDist;
    cameraPos.x *= scale;
    cameraPos.z *= scale;
    clamped = true;
  }

  // 3. Enforce strict ground + vegetation clearance at camera location and near-lens look-ahead point
  const groundAtCam = sampleMaxGroundHeightAround(cameraPos.x, cameraPos.z, 3.0);
  const dx = targetPos.x - cameraPos.x;
  const dz = targetPos.z - cameraPos.z;
  const planarLen = Math.hypot(dx, dz) || 1;
  const lookAheadX = cameraPos.x + (dx / planarLen) * 2.4;
  const lookAheadZ = cameraPos.z + (dz / planarLen) * 2.4;
  const groundAhead = sampleMaxGroundHeightAround(lookAheadX, lookAheadZ, 2.0);

  // Also keep clear of flat concrete approach road embankments (y ≈ 0.35)
  const onApproachEmbankment =
    Math.abs(cameraPos.x) >= 22.0 && Math.abs(cameraPos.z) < 7.4 ? 0.6 : -999;

  const minSafeY = Math.max(
    WATER_LEVEL_Y + 3.6,
    groundAtCam + minGroundClearance,
    groundAhead + minGroundClearance * 0.78,
    onApproachEmbankment + 2.4
  );

  if (cameraPos.y < minSafeY) {
    cameraPos.y = minSafeY;
    clamped = true;
  }

  return clamped;
}
