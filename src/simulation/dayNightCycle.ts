export interface RGBColor {
  r: number;
  g: number;
  b: number;
}

export interface DayNightLightingState {
  /** Normalized hour in [0, 24) */
  hour: number;
  /** Phase label in Spanish for compact UI readout */
  phaseLabel: 'Amanecer' | 'Día' | 'Atardecer' | 'Noche';
  /** Formatted HH:MM clock readout */
  clockLabel: string;
  /** Primary directional light (sun by day, moon by night) world position */
  sunPosition: { x: number; y: number; z: number };
  /** Normalized direction vector pointing toward the sun disk */
  sunDirection: { x: number; y: number; z: number };
  /** Solar elevation angle in radians (-PI/2 .. +PI/2) */
  sunElevation: number;
  /** Key directional light color (warm golden dawn -> neutral daylight -> cool dusk/moonlight) */
  keyLightColor: RGBColor;
  keyLightIntensity: number;
  /** Hemisphere zenith sky bounce color */
  hemiSkyColor: RGBColor;
  /** Hemisphere warm/cool ground bounce color */
  hemiGroundColor: RGBColor;
  hemiIntensity: number;
  /** Opposing rim fill light color & intensity */
  rimLightColor: RGBColor;
  rimLightIntensity: number;
  /** Sky dome shader palette */
  skyZenithColor: RGBColor;
  skyHorizonColor: RGBColor;
  sunGlowColor: RGBColor;
  cloudTintColor: RGBColor;
  /** Atmospheric distance fog color & density */
  fogColor: RGBColor;
  fogDensity: number;
  /** Dynamic river tint multiplier so water reflects dawn gold, midday turquoise & dusk/night indigo */
  waterTint: RGBColor;
  /** Night starfield visibility (0..1) */
  starVisibility: number;
  /** Artificial bridge luminaire & vehicle headlight glow factor (0..1) */
  nightLampFactor: number;
  /** Dynamic ACES tone-mapping exposure */
  exposure: number;
  /** Environment reflection map intensity multiplier */
  envIntensity: number;
}

/** Default starting hour (~10:15 AM vivid sunlit daylight) */
export const DEFAULT_SOLAR_HOUR = 10.25;
/** Calm, unhurried procedural solar progression (~0.095 solar hours/sec => full 24h cycle in ~4.2 min) */
export const DEFAULT_CYCLE_HOURS_PER_SEC = 0.095;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hexToRgb(hex: number): RGBColor {
  return {
    r: ((hex >> 16) & 255) / 255,
    g: ((hex >> 8) & 255) / 255,
    b: (hex & 255) / 255,
  };
}

/**
 * Time-aware monotonic cubic Hermite interpolation (Fritsch-Carlson style).
 * Respects uneven keyframe spacing and guarantees zero overshoot or sudden slope spikes.
 */
function smoothHermite(
  v0: number,
  v1: number,
  v2: number,
  v3: number,
  dt0: number,
  dt1: number,
  dt2: number,
  t: number
): number {
  const s0 = (v1 - v0) / Math.max(0.001, dt0);
  const s1 = (v2 - v1) / Math.max(0.001, dt1);
  const s2 = (v3 - v2) / Math.max(0.001, dt2);

  // Harmonic / zero-clamped tangents prevent overshoot on extrema and unequal intervals
  const m1 = s0 * s1 <= 0 ? 0 : (2 * s0 * s1) / (s0 + s1);
  const m2 = s1 * s2 <= 0 ? 0 : (2 * s1 * s2) / (s1 + s2);

  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;

  return h00 * v1 + h10 * (m1 * dt1) + h01 * v2 + h11 * (m2 * dt1);
}

function smoothRgb(
  c0: RGBColor,
  c1: RGBColor,
  c2: RGBColor,
  c3: RGBColor,
  dt0: number,
  dt1: number,
  dt2: number,
  t: number
): RGBColor {
  return {
    r: clamp(smoothHermite(c0.r, c1.r, c2.r, c3.r, dt0, dt1, dt2, t), 0, 1),
    g: clamp(smoothHermite(c0.g, c1.g, c2.g, c3.g, dt0, dt1, dt2, t), 0, 1),
    b: clamp(smoothHermite(c0.b, c1.b, c2.b, c3.b, dt0, dt1, dt2, t), 0, 1),
  };
}

function smoothScalar(
  v0: number,
  v1: number,
  v2: number,
  v3: number,
  dt0: number,
  dt1: number,
  dt2: number,
  t: number,
  minVal: number,
  maxVal: number
): number {
  return clamp(smoothHermite(v0, v1, v2, v3, dt0, dt1, dt2, t), minVal, maxVal);
}

interface PaletteKeyframe {
  hour: number;
  keyColor: RGBColor;
  keyIntensity: number;
  hemiSky: RGBColor;
  hemiGround: RGBColor;
  hemiIntensity: number;
  rimColor: RGBColor;
  rimIntensity: number;
  zenith: RGBColor;
  horizon: RGBColor;
  sunGlow: RGBColor;
  cloudTint: RGBColor;
  fog: RGBColor;
  fogDensity: number;
  waterTint: RGBColor;
  starVis: number;
  lampFactor: number;
  exposure: number;
  envIntensity: number;
}

/**
 * Closely spaced, silk-smooth architectural daylight keyframes around the 24-hour clock.
 * Dense twilight anchors ensure zero sudden jumps in sky color, shadow brightness, or exposure.
 */
const KEYFRAMES: PaletteKeyframe[] = [
  {
    hour: 0.0,
    keyColor: hexToRgb(0x6e9ce2),
    keyIntensity: 0.72,
    hemiSky: hexToRgb(0x1b3766),
    hemiGround: hexToRgb(0x101826),
    hemiIntensity: 0.38,
    rimColor: hexToRgb(0x4b7cc4),
    rimIntensity: 0.34,
    zenith: hexToRgb(0x061022),
    horizon: hexToRgb(0x122645),
    sunGlow: hexToRgb(0x4672b2),
    cloudTint: hexToRgb(0x324b70),
    fog: hexToRgb(0x11223c),
    fogDensity: 0.0040,
    waterTint: hexToRgb(0x3d638a),
    starVis: 1.0,
    lampFactor: 1.0,
    exposure: 0.93,
    envIntensity: 0.16,
  },
  {
    hour: 4.0, // Pre-dawn calm night
    keyColor: hexToRgb(0x78a2e0),
    keyIntensity: 0.66,
    hemiSky: hexToRgb(0x24406c),
    hemiGround: hexToRgb(0x181f2d),
    hemiIntensity: 0.41,
    rimColor: hexToRgb(0x5880be),
    rimIntensity: 0.36,
    zenith: hexToRgb(0x0a172e),
    horizon: hexToRgb(0x203556),
    sunGlow: hexToRgb(0x626080),
    cloudTint: hexToRgb(0x4a5b78),
    fog: hexToRgb(0x1e304c),
    fogDensity: 0.0038,
    waterTint: hexToRgb(0x486b8d),
    starVis: 0.86,
    lampFactor: 0.98,
    exposure: 0.95,
    envIntensity: 0.19,
  },
  {
    hour: 5.0, // Early indigo-violet pre-dawn blush
    keyColor: hexToRgb(0xa4929a),
    keyIntensity: 0.88,
    hemiSky: hexToRgb(0x5a688c),
    hemiGround: hexToRgb(0x2f2b33),
    hemiIntensity: 0.47,
    rimColor: hexToRgb(0x88849a),
    rimIntensity: 0.40,
    zenith: hexToRgb(0x142b58),
    horizon: hexToRgb(0x7c6e80),
    sunGlow: hexToRgb(0xb88682),
    cloudTint: hexToRgb(0x948692),
    fog: hexToRgb(0x6a6476),
    fogDensity: 0.0036,
    waterTint: hexToRgb(0x7c8090),
    starVis: 0.50,
    lampFactor: 0.86,
    exposure: 0.98,
    envIntensity: 0.27,
  },
  {
    hour: 5.8, // Gentle warm horizon glow right before sunrise
    keyColor: hexToRgb(0xdf9868),
    keyIntensity: 2.35,
    hemiSky: hexToRgb(0xc09c92),
    hemiGround: hexToRgb(0x563e32),
    hemiIntensity: 0.54,
    rimColor: hexToRgb(0xd49c7c),
    rimIntensity: 0.44,
    zenith: hexToRgb(0x21498a),
    horizon: hexToRgb(0xd89e7c),
    sunGlow: hexToRgb(0xf6bc84),
    cloudTint: hexToRgb(0xe8c0a6),
    fog: hexToRgb(0xc89a84),
    fogDensity: 0.0034,
    waterTint: hexToRgb(0xc6a28e),
    starVis: 0.16,
    lampFactor: 0.62,
    exposure: 1.01,
    envIntensity: 0.37,
  },
  {
    hour: 6.6, // Amanecer cálido (warm golden-amber sunrise)
    keyColor: hexToRgb(0xff9646),
    keyIntensity: 2.85,
    hemiSky: hexToRgb(0xffc48c),
    hemiGround: hexToRgb(0x784c2e),
    hemiIntensity: 0.58,
    rimColor: hexToRgb(0xffb26c),
    rimIntensity: 0.46,
    zenith: hexToRgb(0x2c5ea8),
    horizon: hexToRgb(0xffb87a),
    sunGlow: hexToRgb(0xffd28e),
    cloudTint: hexToRgb(0xffdbb4),
    fog: hexToRgb(0xf0be92),
    fogDensity: 0.0033,
    waterTint: hexToRgb(0xebb888),
    starVis: 0.01,
    lampFactor: 0.32,
    exposure: 1.03,
    envIntensity: 0.46,
  },
  {
    hour: 8.0, // Mañana luminosa viva
    keyColor: hexToRgb(0xffe0b6),
    keyIntensity: 3.45,
    hemiSky: hexToRgb(0x9cd0ff),
    hemiGround: hexToRgb(0x7a6448),
    hemiIntensity: 0.60,
    rimColor: hexToRgb(0x8ec8ff),
    rimIntensity: 0.48,
    zenith: hexToRgb(0x1864ce),
    horizon: hexToRgb(0xd8eeff),
    sunGlow: hexToRgb(0xfff0cc),
    cloudTint: hexToRgb(0xfff8ee),
    fog: hexToRgb(0xc8e4f7),
    fogDensity: 0.0029,
    waterTint: hexToRgb(0xf6f2e8),
    starVis: 0.0,
    lampFactor: 0.0,
    exposure: 1.05,
    envIntensity: 0.62,
  },
  {
    hour: 12.2, // Mediodía radiante
    keyColor: hexToRgb(0xfff8ea),
    keyIntensity: 3.65,
    hemiSky: hexToRgb(0x8bcaff),
    hemiGround: hexToRgb(0x725e46),
    hemiIntensity: 0.62,
    rimColor: hexToRgb(0x72c0ff),
    rimIntensity: 0.50,
    zenith: hexToRgb(0x105ac8),
    horizon: hexToRgb(0xd2eeff),
    sunGlow: hexToRgb(0xfffbe8),
    cloudTint: hexToRgb(0xffffff),
    fog: hexToRgb(0xbfe0f6),
    fogDensity: 0.0027,
    waterTint: hexToRgb(0xf4fbff),
    starVis: 0.0,
    lampFactor: 0.0,
    exposure: 1.06,
    envIntensity: 0.66,
  },
  {
    hour: 16.2, // Tarde limpia transitando gradualmente a tonos frescos
    keyColor: hexToRgb(0xffe4c6),
    keyIntensity: 3.05,
    hemiSky: hexToRgb(0x7ab6f2),
    hemiGround: hexToRgb(0x58606c),
    hemiIntensity: 0.58,
    rimColor: hexToRgb(0x66b0f6),
    rimIntensity: 0.50,
    zenith: hexToRgb(0x1854b0),
    horizon: hexToRgb(0xb2d6f4),
    sunGlow: hexToRgb(0xffd8b4),
    cloudTint: hexToRgb(0xf0f4fb),
    fog: hexToRgb(0xaccce8),
    fogDensity: 0.0030,
    waterTint: hexToRgb(0xd0e4f6),
    starVis: 0.0,
    lampFactor: 0.10,
    exposure: 1.03,
    envIntensity: 0.56,
  },
  {
    hour: 17.5, // Transición suave de atardecer antes del ocaso
    keyColor: hexToRgb(0xb5b8de),
    keyIntensity: 2.05,
    hemiSky: hexToRgb(0x5280cc),
    hemiGround: hexToRgb(0x32405a),
    hemiIntensity: 0.55,
    rimColor: hexToRgb(0x5e9ae8),
    rimIntensity: 0.54,
    zenith: hexToRgb(0x163d86),
    horizon: hexToRgb(0x82a6d6),
    sunGlow: hexToRgb(0xdeb2c2),
    cloudTint: hexToRgb(0xb6c8e4),
    fog: hexToRgb(0x7898c6),
    fogDensity: 0.0033,
    waterTint: hexToRgb(0x90b4dc),
    starVis: 0.14,
    lampFactor: 0.62,
    exposure: 1.00,
    envIntensity: 0.38,
  },
  {
    hour: 18.6, // Atardecer frío (cool cobalt-indigo twilight + glowing warm bridge lamps)
    keyColor: hexToRgb(0x6ea0f2),
    keyIntensity: 1.25,
    hemiSky: hexToRgb(0x3660b2),
    hemiGround: hexToRgb(0x1c2a44),
    hemiIntensity: 0.52,
    rimColor: hexToRgb(0x508ae4),
    rimIntensity: 0.52,
    zenith: hexToRgb(0x122858),
    horizon: hexToRgb(0x4e72ac),
    sunGlow: hexToRgb(0xb694b4),
    cloudTint: hexToRgb(0x7c96c2),
    fog: hexToRgb(0x44669c),
    fogDensity: 0.0036,
    waterTint: hexToRgb(0x5c86bc),
    starVis: 0.48,
    lampFactor: 0.96,
    exposure: 0.98,
    envIntensity: 0.24,
  },
  {
    hour: 20.4, // Noche temprana serena
    keyColor: hexToRgb(0x6e9ee2),
    keyIntensity: 0.76,
    hemiSky: hexToRgb(0x1f3d6e),
    hemiGround: hexToRgb(0x121c2e),
    hemiIntensity: 0.40,
    rimColor: hexToRgb(0x4c7cc4),
    rimIntensity: 0.35,
    zenith: hexToRgb(0x08142b),
    horizon: hexToRgb(0x173056),
    sunGlow: hexToRgb(0x4e78b4),
    cloudTint: hexToRgb(0x385278),
    fog: hexToRgb(0x152846),
    fogDensity: 0.0039,
    waterTint: hexToRgb(0x426a92),
    starVis: 0.94,
    lampFactor: 1.0,
    exposure: 0.94,
    envIntensity: 0.17,
  },
  {
    hour: 24.0,
    keyColor: hexToRgb(0x6e9ce2),
    keyIntensity: 0.72,
    hemiSky: hexToRgb(0x1b3766),
    hemiGround: hexToRgb(0x101826),
    hemiIntensity: 0.38,
    rimColor: hexToRgb(0x4b7cc4),
    rimIntensity: 0.34,
    zenith: hexToRgb(0x061022),
    horizon: hexToRgb(0x122645),
    sunGlow: hexToRgb(0x4672b2),
    cloudTint: hexToRgb(0x324b70),
    fog: hexToRgb(0x11223c),
    fogDensity: 0.0040,
    waterTint: hexToRgb(0x3d638a),
    starVis: 1.0,
    lampFactor: 1.0,
    exposure: 0.93,
    envIntensity: 0.16,
  },
];

export function normalizeSolarHour(hour: number): number {
  const mod = hour % 24;
  return mod < 0 ? mod + 24 : mod;
}

export function formatSolarClock(hour: number): string {
  const hNorm = normalizeSolarHour(hour);
  const wholeH = Math.floor(hNorm);
  const mins = Math.floor((hNorm - wholeH) * 60);
  return `${String(wholeH).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function getDayNightPhaseLabel(
  hour: number
): 'Amanecer' | 'Día' | 'Atardecer' | 'Noche' {
  const h = normalizeSolarHour(hour);
  if (h >= 5.2 && h < 8.5) return 'Amanecer';
  if (h >= 8.5 && h < 17.0) return 'Día';
  if (h >= 17.0 && h < 20.2) return 'Atardecer';
  return 'Noche';
}

/**
 * Pure deterministic solver for the procedural day-night solar arc, sky palette,
 * color temperature, and automatic bridge luminaire activation.
 * Uses C1 Catmull-Rom interpolation across keyframes and a zero-intensity twilight handoff
 * between solar and lunar directional shadows so there are NEVER abrupt visual pops.
 */
export function evaluateDayNightCycle(hourInput: number): DayNightLightingState {
  const hour = normalizeSolarHour(hourInput);

  // Locate surrounding keyframes with cyclic wrap-around neighbors for smooth C1 spline curves
  const lastIdx = KEYFRAMES.length - 1; // index of hour 24.0 (identical to index 0)
  let segIdx = 0;
  for (let i = 0; i < lastIdx; i++) {
    if (hour >= KEYFRAMES[i].hour && hour <= KEYFRAMES[i + 1].hour) {
      segIdx = i;
      break;
    }
  }

  const k1 = KEYFRAMES[segIdx];
  const k2 = KEYFRAMES[segIdx + 1];
  const k0 = segIdx > 0 ? KEYFRAMES[segIdx - 1] : KEYFRAMES[lastIdx - 1];
  const k3 = segIdx + 1 < lastIdx ? KEYFRAMES[segIdx + 2] : KEYFRAMES[1];

  const dt0 = segIdx > 0 ? k1.hour - k0.hour : 24.0 - k0.hour;
  const dt1 = Math.max(0.001, k2.hour - k1.hour);
  const dt2 = segIdx + 1 < lastIdx ? k3.hour - k2.hour : k3.hour;
  const t = clamp((hour - k1.hour) / dt1, 0, 1);

  // Continuous solar arc: rises in East (-X) at 06:00, zenith at 12:00, sets in West (+X) at 18:00
  const sunAngle = ((hour - 6) / 24) * Math.PI * 2;
  const sunElevation = Math.sin(sunAngle) * 1.12; // max ~64° elevation at noon
  const horiz = Math.cos(sunAngle);

  const dirX = -horiz * 0.88;
  const dirY = Math.sin(sunElevation);
  const dirZ = 0.46 + 0.14 * Math.sin(sunAngle);
  const invDirLen = 1 / Math.hypot(dirX, dirY, dirZ);
  const sunDirection = {
    x: dirX * invDirLen,
    y: dirY * invDirLen,
    z: dirZ * invDirLen,
  };

  // Seamless zero-pop sun <-> moon shadow handoff:
  // Sun key fades smoothly to 0 as sunDirection.y drops to -0.02; moon key fades in smoothly below -0.02.
  // Because the directional light intensity reaches 0 right at the crossover, switching the shadow caster
  // between sun and moon produces ZERO visible shadow snap!
  const sunHorizonWeight = smoothstep(-0.02, 0.44, sunDirection.y);
  const moonHorizonWeight = smoothstep(-0.02, -0.34, sunDirection.y);
  const useSunShadow = sunDirection.y >= -0.02;

  const lightDist = 66;
  let sunPosition: { x: number; y: number; z: number };
  if (useSunShadow) {
    sunPosition = {
      x: sunDirection.x * lightDist,
      y: Math.max(10.5, sunDirection.y * lightDist),
      z: sunDirection.z * lightDist,
    };
  } else {
    // Opposite moon arc stays gracefully elevated above the canyon so nocturnal shadows never invert underground
    const moonAngle = sunAngle + Math.PI;
    const mx = -Math.cos(moonAngle) * 0.72;
    const my = Math.max(0.38, Math.sin(moonAngle) * 0.82);
    const mz = 0.52;
    const invM = 1 / Math.hypot(mx, my, mz);
    sunPosition = {
      x: mx * invM * lightDist,
      y: my * invM * lightDist,
      z: mz * invM * lightDist,
    };
  }

  const baseKeyIntensity = smoothScalar(
    k0.keyIntensity,
    k1.keyIntensity,
    k2.keyIntensity,
    k3.keyIntensity,
    dt0,
    dt1,
    dt2,
    t,
    0,
    4.5
  );
  // Modulate directional key light cleanly through zero right at the horizon handoff while boosting ambient slightly
  const horizonGate = useSunShadow ? sunHorizonWeight : moonHorizonWeight;
  const twilightAmbientLift = (1.0 - horizonGate) * 0.12;
  const keyLightIntensity = baseKeyIntensity * horizonGate;

  return {
    hour,
    phaseLabel: getDayNightPhaseLabel(hour),
    clockLabel: formatSolarClock(hour),
    sunPosition,
    sunDirection,
    sunElevation,
    keyLightColor: smoothRgb(k0.keyColor, k1.keyColor, k2.keyColor, k3.keyColor, dt0, dt1, dt2, t),
    keyLightIntensity,
    hemiSkyColor: smoothRgb(k0.hemiSky, k1.hemiSky, k2.hemiSky, k3.hemiSky, dt0, dt1, dt2, t),
    hemiGroundColor: smoothRgb(k0.hemiGround, k1.hemiGround, k2.hemiGround, k3.hemiGround, dt0, dt1, dt2, t),
    hemiIntensity:
      smoothScalar(k0.hemiIntensity, k1.hemiIntensity, k2.hemiIntensity, k3.hemiIntensity, dt0, dt1, dt2, t, 0.2, 1.2) +
      twilightAmbientLift,
    rimLightColor: smoothRgb(k0.rimColor, k1.rimColor, k2.rimColor, k3.rimColor, dt0, dt1, dt2, t),
    rimLightIntensity:
      smoothScalar(k0.rimIntensity, k1.rimIntensity, k2.rimIntensity, k3.rimIntensity, dt0, dt1, dt2, t, 0.1, 1.0) +
      twilightAmbientLift * 0.65,
    skyZenithColor: smoothRgb(k0.zenith, k1.zenith, k2.zenith, k3.zenith, dt0, dt1, dt2, t),
    skyHorizonColor: smoothRgb(k0.horizon, k1.horizon, k2.horizon, k3.horizon, dt0, dt1, dt2, t),
    sunGlowColor: smoothRgb(k0.sunGlow, k1.sunGlow, k2.sunGlow, k3.sunGlow, dt0, dt1, dt2, t),
    cloudTintColor: smoothRgb(k0.cloudTint, k1.cloudTint, k2.cloudTint, k3.cloudTint, dt0, dt1, dt2, t),
    fogColor: smoothRgb(k0.fog, k1.fog, k2.fog, k3.fog, dt0, dt1, dt2, t),
    fogDensity: smoothScalar(k0.fogDensity, k1.fogDensity, k2.fogDensity, k3.fogDensity, dt0, dt1, dt2, t, 0.001, 0.01),
    waterTint: smoothRgb(k0.waterTint, k1.waterTint, k2.waterTint, k3.waterTint, dt0, dt1, dt2, t),
    starVisibility: smoothScalar(k0.starVis, k1.starVis, k2.starVis, k3.starVis, dt0, dt1, dt2, t, 0, 1),
    nightLampFactor: smoothScalar(k0.lampFactor, k1.lampFactor, k2.lampFactor, k3.lampFactor, dt0, dt1, dt2, t, 0, 1),
    exposure: smoothScalar(k0.exposure, k1.exposure, k2.exposure, k3.exposure, dt0, dt1, dt2, t, 0.8, 1.2),
    envIntensity: smoothScalar(k0.envIntensity, k1.envIntensity, k2.envIntensity, k3.envIntensity, dt0, dt1, dt2, t, 0.1, 1.0),
  };
}
