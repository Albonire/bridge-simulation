import { WATER_LEVEL_Y } from './trussEngine';

export const MAX_WATER_RIPPLES = 12;

export interface WaterRipple {
  x: number;
  z: number;
  birthTime: number;
  amplitude: number;
  /** Wave propagation speed in m/s */
  speed: number;
  /** Spatial frequency rad/m */
  frequency: number;
  /** Exponential time decay rate (1/s) */
  decay: number;
}

export interface RiverCurrentSample {
  /** Surface height in world meters */
  surfaceY: number;
  /** Downstream current velocity along Z (m/s) */
  flowVz: number;
  /** Cross-stream wind-induced surface drift along Z/X (m/s) */
  flowVx: number;
}

/**
 * Shared long-wavelength Gerstner swell definitions (matched identically in GLSL river shader).
 * Deliberately broad wavelengths (5.5m - 19m) so the river looks silky, natural, and fluid
 * with zero noisy high-frequency micro-disturbances.
 */
export const RIVER_SWELLS = [
  { dirX: 0.14, dirZ: 0.99, wavelength: 18.5, baseAmp: 0.11, speed: 1.55, steepness: 0.24 },
  { dirX: -0.22, dirZ: 0.975, wavelength: 11.8, baseAmp: 0.068, speed: 1.95, steepness: 0.20 },
  { dirX: 0.36, dirZ: 0.933, wavelength: 7.4, baseAmp: 0.036, speed: 2.35, steepness: 0.16 },
  { dirX: -0.68, dirZ: 0.733, wavelength: 5.6, baseAmp: 0.022, speed: 2.10, steepness: 0.14 },
] as const;

export function getWindWaveScale(windKmh: number): number {
  const norm = Math.max(0, Math.min(1.5, windKmh / 100));
  return 0.72 + norm * 0.95;
}

export function getRiverFlowSpeed(windKmh: number): number {
  const norm = Math.max(0, Math.min(1.5, windKmh / 140));
  return 1.35 + norm * 0.95;
}

/**
 * Evaluates a single expanding circular impact ripple height contribution at (x, z, time).
 * Conserves wave energy radially (~1/sqrt(r)) and propagates outward at realistic gravity-wave speed.
 */
export function evaluateRippleHeight(
  ripple: WaterRipple,
  x: number,
  z: number,
  time: number
): number {
  const age = time - ripple.birthTime;
  if (age <= 0 || age > 7.5 || ripple.amplitude <= 0.001) return 0;

  const dist = Math.hypot(x - ripple.x, z - ripple.z);
  const frontRadius = age * ripple.speed;
  const ringWidth = 2.4 + age * 0.55;
  const delta = dist - frontRadius;

  // Smooth Gaussian wave packet envelope trailing slightly behind the leading crest
  const envelope = Math.exp(-(delta * delta) / (2 * ringWidth * ringWidth));
  if (envelope < 0.002) return 0;

  const radialAtten = 1 / Math.sqrt(1 + dist * 0.38);
  const timeAtten = Math.exp(-age * ripple.decay);
  const phase = delta * ripple.frequency;

  return ripple.amplitude * envelope * radialAtten * timeAtten * Math.cos(phase);
}

/**
 * Computes exact physical river water height and current velocity at any world (x, z, time),
 * combining smooth Gerstner swells and all active impact ripples.
 */
export function sampleRiverSurface(
  x: number,
  z: number,
  time: number,
  windKmh: number,
  ripples: readonly WaterRipple[] = []
): RiverCurrentSample {
  const windScale = getWindWaveScale(windKmh);
  const flowSpeed = getRiverFlowSpeed(windKmh);

  // Subtle bank damping so waves calm smoothly right against the mossy riverbanks
  const absX = Math.abs(x);
  const bankCalm = Math.max(0.22, Math.min(1.0, (18.5 - absX) / 5.5));

  let dy = 0;
  for (let i = 0; i < RIVER_SWELLS.length; i++) {
    const w = RIVER_SWELLS[i];
    const k = (Math.PI * 2) / w.wavelength;
    // Wind amplifies cross-chop swells more than primary downstream river swells
    const swellWind = i >= 2 ? windScale * 1.15 : 0.8 + windScale * 0.32;
    const amp = w.baseAmp * swellWind * bankCalm;
    const phase = k * (w.dirX * x + w.dirZ * z) - time * (w.speed * (0.85 + flowSpeed * 0.25));
    dy += Math.sin(phase) * amp;
  }

  for (let i = 0; i < ripples.length; i++) {
    dy += evaluateRippleHeight(ripples[i], x, z, time);
  }

  // Parabolic open-channel river velocity profile (fastest in deep center, slower near banks)
  const channelProfile = Math.max(0.15, 1 - Math.pow(Math.min(1, absX / 17.5), 2));
  return {
    surfaceY: WATER_LEVEL_Y + dy,
    flowVz: flowSpeed * channelProfile,
    flowVx: (windKmh / 140) * 0.22 * channelProfile,
  };
}

/**
 * Pure manager for active splash ripples created by collapsing bridge members or falling debris.
 */
export class WaterRipplePool {
  public readonly ripples: WaterRipple[] = [];

  public spawnSplash(
    x: number,
    z: number,
    time: number,
    energy: number
  ): void {
    const clampedEnergy = Math.max(0.25, Math.min(2.2, energy));
    const ripple: WaterRipple = {
      x,
      z,
      birthTime: time,
      amplitude: 0.16 + clampedEnergy * 0.24,
      speed: 3.2 + clampedEnergy * 0.65,
      frequency: 1.95 - clampedEnergy * 0.22,
      decay: 0.46,
    };

    if (this.ripples.length < MAX_WATER_RIPPLES) {
      this.ripples.push(ripple);
      return;
    }

    // Recycle oldest ripple slot
    let oldestIdx = 0;
    let oldestTime = this.ripples[0].birthTime;
    for (let i = 1; i < this.ripples.length; i++) {
      if (this.ripples[i].birthTime < oldestTime) {
        oldestTime = this.ripples[i].birthTime;
        oldestIdx = i;
      }
    }
    this.ripples[oldestIdx] = ripple;
  }

  public pruneExpired(time: number): void {
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      if (time - this.ripples[i].birthTime > 7.5) {
        this.ripples.splice(i, 1);
      }
    }
  }

  public clear(): void {
    this.ripples.length = 0;
  }
}

/**
 * Computes vertical Archimedes buoyancy + quadratic hydrodynamic drag + river current drag
 * for a submerged structural node or debris chunk in water.
 */
export function computeWaterBodyForces(
  posY: number,
  vel: { x: number; y: number; z: number },
  sample: RiverCurrentSample,
  radius = 0.55
): { ax: number; ay: number; az: number; submergedFraction: number } {
  const depth = sample.surfaceY - posY;
  if (depth <= -radius * 0.35) {
    return { ax: 0, ay: 0, az: 0, submergedFraction: 0 };
  }

  const submergedFraction = Math.max(0, Math.min(1, (depth + radius * 0.35) / (radius * 2.0)));
  // Partial buoyancy for heavy steel truss sections (slows sinking naturally without floating like cork)
  const buoyancyAy = submergedFraction * 5.2;

  // Relative velocity against flowing river current
  const relVx = vel.x - sample.flowVx;
  const relVy = vel.y;
  const relVz = vel.z - sample.flowVz;
  const relSpeed = Math.hypot(relVx, relVy, relVz);

  // Linear viscous + quadratic hydrodynamic drag
  const dragCoeff = submergedFraction * (2.6 + relSpeed * 0.52);

  return {
    ax: -relVx * dragCoeff,
    ay: buoyancyAy - relVy * dragCoeff * 1.25,
    az: -relVz * dragCoeff,
    submergedFraction,
  };
}
