export interface DepthFogParams {
  /** Linear view-space depth (meters) where atmospheric fog begins */
  near: number;
  /** Linear view-space depth (meters) where geometry fully merges into horizon mist */
  far: number;
  /** Subtle horizon height haze factor (0..1) */
  horizonBlend: number;
}

export type VehicleLodLevel = 0 | 1 | 2;
export type TreeLodBucket = 0 | 1 | 2 | -1; // -1 = culled beyond opaque fog wall

export const VEHICLE_LOD_DISTANCES = {
  /** High-detail close-up & follow-camera threshold (meters) */
  highToMedium: 36,
  /** Medium-detail overview to distant low-poly silhouette threshold (meters) */
  mediumToLow: 68,
} as const;

export const TREE_LOD_DISTANCES = {
  /** Detailed multi-tier crown + shadow casting */
  highToMedium: 54,
  /** Simplified low-poly crown */
  mediumToLow: 88,
  /** Cross-card silhouette impostor before complete fog occlusion */
  cullDistance: 132,
} as const;

/**
 * Computes adaptive linear depth-fog bounds from the camera's distance to the bridge center.
 * Keeps the entire 48 m bridge span crisp and legible while reliably obscuring distant terrain edges
 * and approach road / vehicle vanishing points.
 */
export function computeAdaptiveDepthFogRange(
  cameraDistFromBridgeCenter: number,
  nightFactor: number
): DepthFogParams {
  const clampedDist = Math.max(12, Math.min(130, cameraDistFromBridgeCenter));
  const night = Math.max(0, Math.min(1, nightFactor));

  // Keep bridge near-to-far span clear while starting atmospheric aerial perspective right behind the far abutment
  const near = Math.max(58, clampedDist + 16);
  // Smooth 52m (day) to 44m (night) transition band so map boundaries & road vanishing points dissolve cleanly
  const band = 54 - night * 10;
  const far = near + band;

  return {
    near,
    far,
    horizonBlend: 0.24 + night * 0.14,
  };
}

/**
 * Evaluates normalized linear depth-fog factor in [0, 1] using a smooth Hermite curve
 * matching the GPU post-processing DepthFogPass and GLSL river water shader.
 */
export function evaluateDepthFogFactor(linearDepth: number, near: number, far: number): number {
  if (linearDepth <= near) return 0;
  if (linearDepth >= far) return 1;
  const t = (linearDepth - near) / Math.max(0.001, far - near);
  return t * t * (3 - 2 * t);
}

/**
 * Selects the vehicle LOD level (0 = High, 1 = Medium, 2 = Low) based on distance from camera.
 */
export function selectVehicleLodLevel(cameraDistance: number): VehicleLodLevel {
  if (cameraDistance < VEHICLE_LOD_DISTANCES.highToMedium) return 0;
  if (cameraDistance < VEHICLE_LOD_DISTANCES.mediumToLow) return 1;
  return 2;
}

/**
 * Classifies a tree instance into LOD 0 (detailed), LOD 1 (simplified), LOD 2 (impostor cross-card),
 * or -1 (culled cleanly beyond opaque depth fog wall).
 */
export function classifyTreeLod(
  cameraDistance: number,
  fogFar: number = TREE_LOD_DISTANCES.cullDistance
): TreeLodBucket {
  const effectiveCull = Math.min(TREE_LOD_DISTANCES.cullDistance, fogFar + 14);
  if (cameraDistance >= effectiveCull) return -1;
  if (cameraDistance < TREE_LOD_DISTANCES.highToMedium) return 0;
  if (cameraDistance < TREE_LOD_DISTANCES.mediumToLow) return 1;
  return 2;
}
