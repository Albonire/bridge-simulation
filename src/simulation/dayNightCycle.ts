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
  /** Primary light (sun by day, moon by night) world position */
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
/** Graceful procedural cycle speed (~0.22 solar hours per real second => full 24h cycle in ~109s) */
export const DEFAULT_CYCLE_HOURS_PER_SEC = 0.22;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hexToRgb(hex: number): RGBColor {
  return {
    r: ((hex >> 16) & 255) / 255,
    g: ((hex >> 8) & 255) / 255,
    b: (hex & 255) / 255,
  };
}

function lerpColor(a: RGBColor, b: RGBColor, t: number): RGBColor {
  const k = clamp(t, 0, 1);
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  };
}

function lerpNum(a: number, b: number, t: number): number {
  const k = clamp(t, 0, 1);
  return a + (b - a) * k;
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
 * Carefully calibrated architectural daylight keyframes:
 * - Amanecer (05:30 - 07:45): warm golden-amber sunlight, peach-rose horizon, warm ambient bounce
 * - Día (09:30 - 15:30): crisp vivid cerulean sky, bright sunlight, radiant turquoise river
 * - Atardecer (17:15 - 19:45): shifts smoothly into cool cobalt-indigo/violet twilight ambience
 * - Noche (20:30 - 04:30): silvery-blue moonlight + warm glowing bridge lamps & headlights
 */
const KEYFRAMES: PaletteKeyframe[] = [
  {
    hour: 0.0,
    keyColor: hexToRgb(0x6c9ae0),
    keyIntensity: 0.72,
    hemiSky: hexToRgb(0x1b3766),
    hemiGround: hexToRgb(0x101826),
    hemiIntensity: 0.36,
    rimColor: hexToRgb(0x4b7cc4),
    rimIntensity: 0.32,
    zenith: hexToRgb(0x061022),
    horizon: hexToRgb(0x122645),
    sunGlow: hexToRgb(0x4672b2),
    cloudTint: hexToRgb(0x324b70),
    fog: hexToRgb(0x11223c),
    fogDensity: 0.0038,
    waterTint: hexToRgb(0x3d638a),
    starVis: 1.0,
    lampFactor: 1.0,
    exposure: 0.92,
    envIntensity: 0.14,
  },
  {
    hour: 4.8,
    keyColor: hexToRgb(0x7aa4e0),
    keyIntensity: 0.68,
    hemiSky: hexToRgb(0x284676),
    hemiGround: hexToRgb(0x1c2230),
    hemiIntensity: 0.40,
    rimColor: hexToRgb(0x5c84c4),
    rimIntensity: 0.34,
    zenith: hexToRgb(0x0d1b36),
    horizon: hexToRgb(0x293b5c),
    sunGlow: hexToRgb(0x786884),
    cloudTint: hexToRgb(0x586480),
    fog: hexToRgb(0x263854),
    fogDensity: 0.0035,
    waterTint: hexToRgb(0x507294),
    starVis: 0.72,
    lampFactor: 0.94,
    exposure: 0.94,
    envIntensity: 0.20,
  },
  {
    hour: 6.3, // Amanecer cálido (rich warm golden-amber sunrise & long dramatic shadows)
    keyColor: hexToRgb(0xff8e3c),
    keyIntensity: 3.35,
    hemiSky: hexToRgb(0xffc288),
    hemiGround: hexToRgb(0x784b2c),
    hemiIntensity: 0.56,
    rimColor: hexToRgb(0xffae66),
    rimIntensity: 0.46,
    zenith: hexToRgb(0x2f60ab),
    horizon: hexToRgb(0xffb474),
    sunGlow: hexToRgb(0xffcf88),
    cloudTint: hexToRgb(0xffd7ae),
    fog: hexToRgb(0xf4be8e),
    fogDensity: 0.0032,
    waterTint: hexToRgb(0xf0b884),
    starVis: 0.04,
    lampFactor: 0.45,
    exposure: 1.04,
    envIntensity: 0.46,
  },
  {
    hour: 8.2, // Mañana dorada viva
    keyColor: hexToRgb(0xffddb0),
    keyIntensity: 3.55,
    hemiSky: hexToRgb(0x9ed0ff),
    hemiGround: hexToRgb(0x7c6448),
    hemiIntensity: 0.58,
    rimColor: hexToRgb(0x8ec8ff),
    rimIntensity: 0.48,
    zenith: hexToRgb(0x1865d0),
    horizon: hexToRgb(0xd8eeff),
    sunGlow: hexToRgb(0xffefc8),
    cloudTint: hexToRgb(0xfff8ec),
    fog: hexToRgb(0xc8e4f7),
    fogDensity: 0.0028,
    waterTint: hexToRgb(0xf7f2e8),
    starVis: 0.0,
    lampFactor: 0.0,
    exposure: 1.06,
    envIntensity: 0.66,
  },
  {
    hour: 12.2, // Mediodía radiante con sombras profundas y alto contraste
    keyColor: hexToRgb(0xfff8ea),
    keyIntensity: 3.72,
    hemiSky: hexToRgb(0x8bcaff),
    hemiGround: hexToRgb(0x725e46),
    hemiIntensity: 0.60,
    rimColor: hexToRgb(0x72c0ff),
    rimIntensity: 0.50,
    zenith: hexToRgb(0x105ac8),
    horizon: hexToRgb(0xd2eeff),
    sunGlow: hexToRgb(0xfffbe8),
    cloudTint: hexToRgb(0xffffff),
    fog: hexToRgb(0xbfe0f6),
    fogDensity: 0.0026,
    waterTint: hexToRgb(0xf4fbff),
    starVis: 0.0,
    lampFactor: 0.0,
    exposure: 1.07,
    envIntensity: 0.72,
  },
  {
    hour: 16.4, // Tarde luminosa transitando hacia tonos frescos
    keyColor: hexToRgb(0xffe4c4),
    keyIntensity: 3.15,
    hemiSky: hexToRgb(0x78b4f2),
    hemiGround: hexToRgb(0x565c68),
    hemiIntensity: 0.56,
    rimColor: hexToRgb(0x64aef6),
    rimIntensity: 0.52,
    zenith: hexToRgb(0x1852ac),
    horizon: hexToRgb(0xaed4f2),
    sunGlow: hexToRgb(0xffd8b2),
    cloudTint: hexToRgb(0xeef2fa),
    fog: hexToRgb(0xa8cae6),
    fogDensity: 0.0029,
    waterTint: hexToRgb(0xcce2f6),
    starVis: 0.0,
    lampFactor: 0.14,
    exposure: 1.03,
    envIntensity: 0.58,
  },
  {
    hour: 18.4, // Atardecer frío (unmistakable cool cobalt-indigo twilight + glowing warm bridge lamps)
    keyColor: hexToRgb(0x6ea0f5),
    keyIntensity: 1.55,
    hemiSky: hexToRgb(0x3a64b6),
    hemiGround: hexToRgb(0x1e2c48),
    hemiIntensity: 0.50,
    rimColor: hexToRgb(0x528ee8),
    rimIntensity: 0.54,
    zenith: hexToRgb(0x142c60),
    horizon: hexToRgb(0x5a7eb8),
    sunGlow: hexToRgb(0xc49eb8),
    cloudTint: hexToRgb(0x88a2ce),
    fog: hexToRgb(0x4e70a6),
    fogDensity: 0.0034,
    waterTint: hexToRgb(0x628ec4),
    starVis: 0.38,
    lampFactor: 0.96,
    exposure: 0.99,
    envIntensity: 0.26,
  },
  {
    hour: 20.4, // Anochecer / Noche temprana
    keyColor: hexToRgb(0x6e9ee2),
    keyIntensity: 0.78,
    hemiSky: hexToRgb(0x203e70),
    hemiGround: hexToRgb(0x121c2e),
    hemiIntensity: 0.38,
    rimColor: hexToRgb(0x4c7cc4),
    rimIntensity: 0.34,
    zenith: hexToRgb(0x08142b),
    horizon: hexToRgb(0x173056),
    sunGlow: hexToRgb(0x4e78b4),
    cloudTint: hexToRgb(0x385278),
    fog: hexToRgb(0x152846),
    fogDensity: 0.0037,
    waterTint: hexToRgb(0x426a92),
    starVis: 0.94,
    lampFactor: 1.0,
    exposure: 0.93,
    envIntensity: 0.16,
  },
  {
    hour: 24.0,
    keyColor: hexToRgb(0x6c9ae0),
    keyIntensity: 0.72,
    hemiSky: hexToRgb(0x1b3766),
    hemiGround: hexToRgb(0x101826),
    hemiIntensity: 0.36,
    rimColor: hexToRgb(0x4b7cc4),
    rimIntensity: 0.32,
    zenith: hexToRgb(0x061022),
    horizon: hexToRgb(0x122645),
    sunGlow: hexToRgb(0x4672b2),
    cloudTint: hexToRgb(0x324b70),
    fog: hexToRgb(0x11223c),
    fogDensity: 0.0038,
    waterTint: hexToRgb(0x3d638a),
    starVis: 1.0,
    lampFactor: 1.0,
    exposure: 0.92,
    envIntensity: 0.14,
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
 * color temperature (warm sunrise -> crisp daylight -> cool blue-indigo dusk -> moonlit night),
 * and automatic bridge luminaire activation.
 */
export function evaluateDayNightCycle(hourInput: number): DayNightLightingState {
  const hour = normalizeSolarHour(hourInput);

  // Locate surrounding keyframes
  let k0 = KEYFRAMES[0];
  let k1 = KEYFRAMES[KEYFRAMES.length - 1];
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    if (hour >= KEYFRAMES[i].hour && hour <= KEYFRAMES[i + 1].hour) {
      k0 = KEYFRAMES[i];
      k1 = KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(0.001, k1.hour - k0.hour);
  const rawT = (hour - k0.hour) / span;
  const t = rawT * rawT * (3 - 2 * rawT);

  // Solar arc: rises in East (-X) at 06:00, zenith at 12:00, sets in West (+X) at 18:00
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

  // Directional shadow caster follows the sun during daytime and smoothly follows the moon above the horizon at night
  const isNightShadow = sunDirection.y < 0.14;
  const lightDist = 66;
  let sunPosition: { x: number; y: number; z: number };
  if (!isNightShadow) {
    sunPosition = {
      x: sunDirection.x * lightDist,
      y: Math.max(11.5, sunDirection.y * lightDist),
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

  return {
    hour,
    phaseLabel: getDayNightPhaseLabel(hour),
    clockLabel: formatSolarClock(hour),
    sunPosition,
    sunDirection,
    sunElevation,
    keyLightColor: lerpColor(k0.keyColor, k1.keyColor, t),
    keyLightIntensity: lerpNum(k0.keyIntensity, k1.keyIntensity, t),
    hemiSkyColor: lerpColor(k0.hemiSky, k1.hemiSky, t),
    hemiGroundColor: lerpColor(k0.hemiGround, k1.hemiGround, t),
    hemiIntensity: lerpNum(k0.hemiIntensity, k1.hemiIntensity, t),
    rimLightColor: lerpColor(k0.rimColor, k1.rimColor, t),
    rimLightIntensity: lerpNum(k0.rimIntensity, k1.rimIntensity, t),
    skyZenithColor: lerpColor(k0.zenith, k1.zenith, t),
    skyHorizonColor: lerpColor(k0.horizon, k1.horizon, t),
    sunGlowColor: lerpColor(k0.sunGlow, k1.sunGlow, t),
    cloudTintColor: lerpColor(k0.cloudTint, k1.cloudTint, t),
    fogColor: lerpColor(k0.fog, k1.fog, t),
    fogDensity: lerpNum(k0.fogDensity, k1.fogDensity, t),
    waterTint: lerpColor(k0.waterTint, k1.waterTint, t),
    starVisibility: lerpNum(k0.starVis, k1.starVis, t),
    nightLampFactor: lerpNum(k0.lampFactor, k1.lampFactor, t),
    exposure: lerpNum(k0.exposure, k1.exposure, t),
    envIntensity: lerpNum(k0.envIntensity, k1.envIntensity, t),
  };
}
