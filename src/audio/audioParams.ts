import { MaterialId } from '../simulation/trussEngine';

export interface AudioInputState {
  /** Lateral wind speed in km/h (0..140) */
  windKmh: number;
  /** Truck load in metric tons (5..150) */
  loadTons: number;
  /** Instantaneous truck rolling speed in m/s (absolute value) */
  truckSpeedMs: number;
  /** Peak structural stress utilization percentage (0..200+) */
  maxStressPercent: number;
  /** Active structural material (shifts metallic creak resonance pitch) */
  material: MaterialId;
  /** Whether bridge is actively collapsing */
  collapsed: boolean;
  /** Whether user has muted audio */
  muted: boolean;
  /** Elapsed simulation seconds (for subtle natural wind gust modulation) */
  elapsed: number;
}

export interface AudioMixTargets {
  masterGain: number;
  /** Canyon broadband wind gain (0..0.6) */
  windGain: number;
  /** Wind bandpass center frequency in Hz */
  windFilterHz: number;
  /** High-Q aeolian whistling through steel truss bars */
  windWhistleGain: number;
  windWhistleHz: number;
  /** Ambient river water murmur gain */
  riverGain: number;
  /** Heavy diesel truck engine low-end rumble gain */
  truckEngineGain: number;
  /** Engine fundamental oscillator frequency in Hz */
  truckEngineFreqHz: number;
  /** Granular tire-on-asphalt rolling noise gain (scales with speed & loadTons) */
  tireRollGain: number;
  /** Tire noise bandpass center frequency in Hz */
  tireFilterHz: number;
  /** Normalized metallic creak/groan intensity (0..1) */
  creakIntensity: number;
  /** Expected metallic creak impulses per second */
  creakRateHz: number;
  /** Material acoustic resonance multiplier (Aluminum rings higher than steel) */
  materialPitchMul: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes real-time acoustic gain, filter cutoff, and pitch targets from structural simulation state.
 * Pure & deterministic so it can be unit-tested cleanly without Web Audio API dependencies.
 */
export function computeAudioMix(input: AudioInputState): AudioMixTargets {
  const windNorm = clamp(input.windKmh / 140, 0, 1);
  const loadNorm = clamp((input.loadTons - 5) / 145, 0, 1);
  const absSpeed = Math.abs(input.truckSpeedMs);
  const speedNorm = clamp(absSpeed / 6.0, 0, 1);

  // Subtle organic wind gust envelope (+/- 14%)
  const gust =
    1.0 +
    0.09 * Math.sin(input.elapsed * 0.65) +
    0.05 * Math.sin(input.elapsed * 1.63 + 1.1);

  // 1. Ambient canyon wind + aeolian steel truss whistle
  const windBase = 0.045 + Math.pow(windNorm, 1.55) * 0.48;
  const windGain = clamp(windBase * gust, 0.03, 0.58);
  const windFilterHz = clamp((210 + windNorm * 920) * (0.94 + 0.06 * gust), 180, 1300);

  const whistleFactor = clamp((input.windKmh - 42) / 98, 0, 1);
  const windWhistleGain = Math.pow(whistleFactor, 1.7) * 0.13 * gust;
  const windWhistleHz = 360 + whistleFactor * 520 + Math.sin(input.elapsed * 0.9) * 28;

  // 2. Canyon river flow (slightly livelier in high wind)
  const riverGain = 0.075 + windNorm * 0.035;

  // 3. Heavy truck diesel engine & tire rolling noise (volume & tone scale with loadTons + speed)
  const engineBase = input.collapsed ? 0.015 : 0.032 + loadNorm * 0.065;
  const truckEngineGain = clamp(engineBase + speedNorm * (0.045 + loadNorm * 0.06), 0, 0.24);
  const truckEngineFreqHz = 44 + loadNorm * 10 + speedNorm * (22 + loadNorm * 14);

  const tireRollGain =
    input.collapsed || absSpeed < 0.04
      ? 0
      : clamp(speedNorm * (0.065 + loadNorm * 0.26), 0, 0.36);
  const tireFilterHz = clamp(260 + speedNorm * 520 - loadNorm * 95, 200, 960);

  // 4. Metallic structural creaks/groans at elevated tension/compression (> 52% stress)
  let creakIntensity = 0;
  let creakRateHz = 0;
  if (!input.collapsed && input.maxStressPercent >= 52) {
    const linearStress = clamp((input.maxStressPercent - 52) / 48, 0, 1);
    // Steep acoustic urgency in the 82..100% elasto-plastic warning zone
    const plasticBoost = clamp((input.maxStressPercent - 82) / 18, 0, 1) * 0.35;
    creakIntensity = clamp(Math.pow(linearStress, 1.35) + plasticBoost, 0, 1);
    creakRateHz = 0.25 + creakIntensity * 2.55;
  }

  const materialPitchMul =
    input.material === 'aluminum' ? 1.28 : input.material === 'high_strength' ? 1.07 : 1.0;

  return {
    masterGain: input.muted ? 0 : 0.85,
    windGain,
    windFilterHz,
    windWhistleGain,
    windWhistleHz,
    riverGain,
    truckEngineGain,
    truckEngineFreqHz,
    tireRollGain,
    tireFilterHz,
    creakIntensity,
    creakRateHz,
    materialPitchMul,
  };
}

/**
 * Computes gain for a low-frequency metallic deck-seam / expansion-joint axle thump
 * whenever the heavy truck wheels cross a 6m structural bay seam or end expansion joint.
 */
export function computeDeckSeamThumpGain(loadTons: number, truckSpeedMs: number): number {
  const absSpeed = Math.abs(truckSpeedMs);
  if (absSpeed < 0.15) return 0;
  const loadNorm = clamp((loadTons - 5) / 145, 0, 1);
  const speedNorm = clamp(absSpeed / 6.0, 0, 1);
  return clamp((0.12 + loadNorm * 0.42) * (0.45 + speedNorm * 0.55), 0, 0.6);
}
