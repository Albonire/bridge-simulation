import * as THREE from 'three';
import { WATER_LEVEL_Y } from '../simulation/trussEngine';
import { DayNightLightingState } from '../simulation/dayNightCycle';
import { DepthFogParams } from '../simulation/depthFogAndLod';
import {
  MAX_WATER_RIPPLES,
  WaterRipplePool,
  getRiverFlowSpeed,
  getWindWaveScale,
} from '../simulation/waterPhysics';

const RIVER_VERT_SHADER = /* glsl */ `
  #define MAX_RIPPLES ${MAX_WATER_RIPPLES}

  uniform float uTime;
  uniform float uWindScale;
  uniform float uFlowSpeed;
  uniform vec4 uRipples[MAX_RIPPLES];     // x, z, birthTime, amplitude
  uniform vec3 uRippleParams[MAX_RIPPLES]; // speed, frequency, decay

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vCrest;
  varying float vRippleFoam;
  varying float vBankDist;

  // Smooth long-wavelength Gerstner swell evaluation + analytical partial derivatives
  void addGerstnerSwell(
    vec2 dir,
    float wavelength,
    float amp,
    float speed,
    float steepness,
    vec2 xz,
    inout vec3 disp,
    inout vec3 tangentX,
    inout vec3 tangentZ
  ) {
    float k = 6.2831853 / wavelength;
    float phase = k * dot(dir, xz) - uTime * speed;
    float s = sin(phase);
    float c = cos(phase);

    float q = steepness / (k * max(amp, 0.0001) * 4.0);
    q = min(q, 0.25);

    disp.x += dir.x * (q * amp) * c;
    disp.y += amp * s;
    disp.z += dir.y * (q * amp) * c;

    float wa = k * amp;
    tangentX += vec3(-q * dir.x * dir.x * wa * s, dir.x * wa * c, -q * dir.x * dir.y * wa * s);
    tangentZ += vec3(-q * dir.x * dir.y * wa * s, dir.y * wa * c, -q * dir.y * dir.y * wa * s);
  }

  void main() {
    vec4 worldBase = modelMatrix * vec4(position, 1.0);
    vec2 xz = worldBase.xz;

    // Gentle calm near the mossy riverbanks
    float absX = abs(xz.x);
    vBankDist = clamp((17.8 - absX) / 5.5, 0.0, 1.0);
    float bankCalm = mix(0.24, 1.0, vBankDist);

    vec3 disp = vec3(0.0);
    vec3 tangentX = vec3(1.0, 0.0, 0.0);
    vec3 tangentZ = vec3(0.0, 0.0, 1.0);

    float flowMul = 0.85 + uFlowSpeed * 0.25;
    float primaryWind = 0.80 + uWindScale * 0.32;
    float chopWind = uWindScale * 1.15;

    // 4 smooth broad river swells (5.6m - 18.5m wavelengths -> zero noisy micro-disturbances!)
    addGerstnerSwell(normalize(vec2(0.14, 0.99)),   18.5, 0.110 * primaryWind * bankCalm, 1.55 * flowMul, 0.24, xz, disp, tangentX, tangentZ);
    addGerstnerSwell(normalize(vec2(-0.22, 0.975)), 11.8, 0.068 * primaryWind * bankCalm, 1.95 * flowMul, 0.20, xz, disp, tangentX, tangentZ);
    addGerstnerSwell(normalize(vec2(0.36, 0.933)),   7.4, 0.036 * chopWind * bankCalm,    2.35 * flowMul, 0.16, xz, disp, tangentX, tangentZ);
    addGerstnerSwell(normalize(vec2(-0.68, 0.733)),  5.6, 0.022 * chopWind * bankCalm,    2.10 * flowMul, 0.14, xz, disp, tangentX, tangentZ);

    // Interactive circular impact ripples from falling bridge debris & collapsing truss nodes
    float rippleFoamAcc = 0.0;
    for (int i = 0; i < MAX_RIPPLES; i++) {
      vec4 rip = uRipples[i];
      float amp = rip.w;
      if (amp <= 0.001) continue;
      float age = uTime - rip.z;
      if (age <= 0.0 || age > 7.5) continue;

      vec3 par = uRippleParams[i];
      vec2 toVert = xz - rip.xy;
      float dist = length(toVert);
      vec2 radDir = dist > 0.001 ? (toVert / dist) : vec2(1.0, 0.0);

      float frontR = age * par.x;
      float ringW = 2.4 + age * 0.55;
      float delta = dist - frontR;
      float env = exp(-(delta * delta) / (2.0 * ringW * ringW));
      if (env < 0.002) continue;

      float atten = env * exp(-age * par.z) / sqrt(1.0 + dist * 0.38);
      float phase = delta * par.y;
      float h = amp * atten * cos(phase);
      float dhdr = -amp * atten * par.y * sin(phase);

      disp.y += h;
      tangentX.y += dhdr * radDir.x;
      tangentZ.y += dhdr * radDir.y;

      rippleFoamAcc += max(0.0, cos(phase)) * atten * amp * 2.6;
    }

    vec3 finalWorld = worldBase.xyz + disp;
    vWorldPos = finalWorld;
    vNormal = normalize(cross(tangentZ, tangentX));
    vCrest = clamp((disp.y + 0.06) * 2.8, 0.0, 1.0);
    vRippleFoam = clamp(rippleFoamAcc, 0.0, 1.0);

    gl_Position = projectionMatrix * viewMatrix * vec4(finalWorld, 1.0);
  }
`;

const RIVER_FRAG_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uFlowSpeed;
  uniform float uWindScale;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uWaterTint;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uNightLampFactor;

  varying vec3 vWorldPos;
  varying vec3 vNormal;
  varying float vCrest;
  varying float vRippleFoam;
  varying float vBankDist;

  // Smooth value noise for silky flowing current & gentle underwater caustics (NO harsh grainy speckles!)
  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float smoothNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  // Soft 2-octave flowing silk wavelets for gentle normal polish (long wavelength, never noisy)
  vec2 silkyFlowNormalOffset(vec2 xz) {
    float flow = uTime * (0.48 + uFlowSpeed * 0.35);
    vec2 uv1 = vec2(xz.x * 0.26, xz.y * 0.14 - flow * 0.42);
    vec2 uv2 = vec2(xz.x * 0.18 + flow * 0.08, xz.y * 0.22 - flow * 0.28);

    float e = 0.22;
    float n1 = smoothNoise(uv1);
    float n1x = smoothNoise(uv1 + vec2(e, 0.0)) - n1;
    float n1z = smoothNoise(uv1 + vec2(0.0, e)) - n1;

    float n2 = smoothNoise(uv2);
    float n2x = smoothNoise(uv2 + vec2(e, 0.0)) - n2;
    float n2z = smoothNoise(uv2 + vec2(0.0, e)) - n2;

    float strength = 0.12 + uWindScale * 0.055;
    return vec2(n1x * 0.65 + n2x * 0.35, n1z * 0.65 + n2z * 0.35) * strength;
  }

  // Smooth sunlit underwater caustic ribbons in shallow turquoise zones
  float shallowCaustics(vec2 xz) {
    float t = uTime * 0.55;
    vec2 p1 = vec2(xz.x * 0.42 + sin(t * 0.4 + xz.y * 0.15) * 0.35, xz.y * 0.24 - t * 0.65);
    vec2 p2 = vec2(xz.x * 0.31 - cos(t * 0.35 + xz.y * 0.18) * 0.35, xz.y * 0.32 - t * 0.48);
    float c1 = 1.0 - abs(smoothNoise(p1) * 2.0 - 1.0);
    float c2 = 1.0 - abs(smoothNoise(p2) * 2.0 - 1.0);
    return pow(clamp(c1 * c2, 0.0, 1.0), 2.2);
  }

  void main() {
    vec3 viewVec = cameraPosition - vWorldPos;
    float viewDist = length(viewVec);
    vec3 V = viewVec / max(viewDist, 0.0001);

    // Combine exact Gerstner wave normal with subtle silky long-wave flow undulation
    vec2 flowTilt = silkyFlowNormalOffset(vWorldPos.xz);
    vec3 N = normalize(vec3(vNormal.x - flowTilt.x, vNormal.y, vNormal.z - flowTilt.y));

    vec3 L = normalize(uSunDir);
    float sunAbove = smoothstep(-0.08, 0.18, L.y);

    // 1. Crystal-clear depth absorption: bright cheerful turquoise shallows -> luminous cerulean-sapphire center
    float absX = abs(vWorldPos.x);
    float depthFactor = smoothstep(16.8, 6.8, absX);
    vec3 shallowCol = vec3(0.14, 0.72, 0.74);
    vec3 midCol     = vec3(0.06, 0.50, 0.69);
    vec3 deepCol    = vec3(0.03, 0.30, 0.52);

    vec3 waterBody = mix(shallowCol, midCol, smoothstep(0.0, 0.46, depthFactor));
    waterBody = mix(waterBody, deepCol, smoothstep(0.40, 1.0, depthFactor));

    // Gentle sunlit turquoise subsurface scattering on broad wave crests + silky shallow caustics
    float sss = pow(max(dot(V, -L + N * 0.45), 0.0), 2.8) * (0.24 + vCrest * 0.42) * sunAbove;
    float caustics = shallowCaustics(vWorldPos.xz) * (1.0 - depthFactor * 0.65) * sunAbove;
    waterBody += vec3(0.11, 0.52, 0.54) * sss + vec3(0.28, 0.74, 0.72) * caustics * 0.36;
    waterBody *= uWaterTint;

    // 2. Soft analytical bridge shadow projected onto the river according to live solar direction
    float shadowFactor = 1.0;
    if (L.y > 0.08) {
      float tBridge = (2.4 - vWorldPos.y) / max(L.y, 0.18);
      vec2 hitXZ = vWorldPos.xz + L.xz * tBridge;
      float inSpanX = smoothstep(25.2, 22.8, abs(hitXZ.x));
      float inDeckZ = smoothstep(5.2, 2.8, abs(hitXZ.y));
      shadowFactor = 1.0 - (inSpanX * inDeckZ * 0.34 * sunAbove);
    }
    waterBody *= shadowFactor;

    // 3. Physically-based Schlick Fresnel reflection of live sky dome, lush green canyon walls & bridge
    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.03 + 0.97 * pow(1.0 - NdotV, 4.0);

    vec3 R = reflect(-V, N);
    float rY = clamp(R.y, 0.0, 1.0);
    vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, pow(rY, 0.58));

    // Soft reflected lush emerald canyon banks along the outer edges of the river
    float bankReflMask = smoothstep(10.5, 16.5, absX) * (1.0 - smoothstep(0.0, 0.42, rY));
    vec3 bankGreenRefl = vec3(0.16, 0.48, 0.22) * uWaterTint * mix(0.28, 1.0, sunAbove);
    skyRefl = mix(skyRefl, bankGreenRefl, bankReflMask * 0.55);

    // Subtle reflected vermilion & cobalt shimmer directly beneath the bridge span
    float bridgeReflBand = exp(-pow((vWorldPos.z - 2.0) * 0.16, 2.0)) * smoothstep(24.5, 19.0, absX);
    float trussWave = 0.5 + 0.5 * sin(vWorldPos.x * 0.85 + N.x * 9.0);
    vec3 bridgeReflTint = mix(vec3(0.15, 0.40, 0.68), vec3(0.84, 0.34, 0.18), trussWave * 0.55);
    skyRefl = mix(skyRefl, bridgeReflTint * mix(0.32, 0.92, sunAbove), bridgeReflBand * 0.28);

    // Luminous reflection of broad sunlit sky/clouds
    float reflSunGlow = pow(max(dot(R, L), 0.0), 10.0) * 0.44 * sunAbove;
    skyRefl += uSunColor * reflSunGlow;

    // Warm golden reflections of bridge deck luminaires dancing on the river at dusk & night
    if (uNightLampFactor > 0.02) {
      float underBridge = exp(-pow((vWorldPos.z - 4.0) * 0.075, 2.0)) * smoothstep(26.0, 10.0, absX);
      float lampRibbon = 0.55 + 0.45 * sin(vWorldPos.x * 0.38 + N.x * 11.0 + uTime * 1.8);
      skyRefl += vec3(1.0, 0.76, 0.38) * underBridge * lampRibbon * uNightLampFactor * 0.92;
    }

    vec3 color = mix(waterBody, skyRefl, clamp(fresnel * 0.86 + 0.10, 0.0, 0.94));

    // 4. Silky liquid-glass wave-crest sheen & solar specular highlights (smooth & flowing, never noisy!)
    vec3 H = normalize(L + V);
    float NdotH = max(dot(N, H), 0.0);
    float specSilky = pow(NdotH, 36.0) * 0.28;
    float specBroad = pow(NdotH, 120.0) * 0.58;
    float specCrisp = pow(NdotH, 420.0) * 1.45;
    float specLight = (specSilky + specBroad + specCrisp) * shadowFactor * mix(0.28, 1.0, sunAbove);
    color += uSunColor * specLight;

    // Gentle sunlit liquid-glass ribbon along broad Gerstner swell ridges
    float swellSheen = smoothstep(0.45, 0.95, vCrest) * 0.14 * shadowFactor * sunAbove;
    color += mix(uSkyHorizon, vec3(0.88, 0.98, 1.0), 0.5) * swellSheen;

    // 5. Soft organic shoreline foam ribbons + expanding white foam on physical splash impact rings
    float shoreBand = smoothstep(13.8, 16.5, absX);
    float foamPattern = smoothNoise(vec2(vWorldPos.x * 0.52, vWorldPos.z * 0.20 - uTime * 0.42));
    float shoreFoam = shoreBand * smoothstep(0.44, 0.80, foamPattern + shoreBand * 0.34) * 0.56;
    float impactFoam = smoothstep(0.16, 0.82, vRippleFoam) * 0.84;
    float totalFoam = clamp(shoreFoam + impactFoam, 0.0, 0.88);
    vec3 foamCol = mix(uSkyHorizon * 0.92, vec3(0.96, 0.99, 1.0), 0.58) * mix(0.55, 1.0, sunAbove);
    color = mix(color, foamCol, totalFoam);

    // 6. Seamless depth-based atmospheric horizon fog matching post-processing DepthFogPass
    float fogT = smoothstep(uFogNear, uFogFar, viewDist);
    float fogFactor = mix(fogT, fogT * fogT, 0.28);
    vec3 horizonFog = mix(uFogColor, uSkyHorizon, fogT * 0.72);
    color = mix(color, horizonFog, clamp(fogFactor * 0.62, 0.0, 0.85));

    // Output true linear HDR so EffectComposer + OutputPass (ACESFilmic + sRGB) renders rich crystalline depth + specular bloom
    vec3 linBase = pow(clamp(color, 0.0, 1.0), vec3(2.2));
    vec3 linHdr = max(color - 1.0, 0.0) * 1.15;
    gl_FragColor = vec4(linBase + linHdr, 1.0);
  }
`;

export interface RiverWaterSystem {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  ripplePool: WaterRipplePool;
  spawnSplash: (x: number, z: number, energy?: number) => void;
  clearRipples: () => void;
  update: (
    elapsed: number,
    windKmh: number,
    dayNight: DayNightLightingState,
    depthFog: DepthFogParams
  ) => void;
  dispose: () => void;
}

/**
 * Creates a silky, crystalline GLSL alpine river surface with real 3D Gerstner swells,
 * Schlick Fresnel sky reflections, shallow turquoise depth caustics, soft solar bridge shadows,
 * and interactive expanding physical splash ripples.
 */
export function createRiverWaterSystem(): RiverWaterSystem {
  const ripplePool = new WaterRipplePool();
  let lastElapsed = 0;

  // Streamlined river surface mesh matching valley depth while preserving smooth 3D Gerstner swells
  const geometry = new THREE.PlaneGeometry(48, 190, 48, 116);
  geometry.rotateX(-Math.PI / 2);

  const rippleArray: THREE.Vector4[] = [];
  const rippleParamArray: THREE.Vector3[] = [];
  for (let i = 0; i < MAX_WATER_RIPPLES; i++) {
    rippleArray.push(new THREE.Vector4(0, 0, -100, 0));
    rippleParamArray.push(new THREE.Vector3(3.4, 1.8, 0.46));
  }

  const uniforms = {
    uTime: { value: 0 },
    uWindScale: { value: 0.85 },
    uFlowSpeed: { value: 1.5 },
    uRipples: { value: rippleArray },
    uRippleParams: { value: rippleParamArray },
    uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
    uSunColor: { value: new THREE.Color('#fff8ea') },
    uSkyZenith: { value: new THREE.Color('#105ac8') },
    uSkyHorizon: { value: new THREE.Color('#d2eeff') },
    uWaterTint: { value: new THREE.Color('#f4fbff') },
    uFogColor: { value: new THREE.Color('#bfe0f6') },
    uFogNear: { value: 70.0 },
    uFogFar: { value: 124.0 },
    uNightLampFactor: { value: 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: RIVER_VERT_SHADER,
    fragmentShader: RIVER_FRAG_SHADER,
    side: THREE.FrontSide,
    depthWrite: true,
    transparent: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0, WATER_LEVEL_Y, 0);
  mesh.receiveShadow = false;
  mesh.castShadow = false;

  const spawnSplash = (x: number, z: number, energy = 1.0) => {
    ripplePool.spawnSplash(x, z, lastElapsed, energy);
  };

  const clearRipples = () => {
    ripplePool.clear();
    for (let i = 0; i < MAX_WATER_RIPPLES; i++) {
      rippleArray[i].set(0, 0, -100, 0);
    }
  };

  const update = (
    elapsed: number,
    windKmh: number,
    dayNight: DayNightLightingState,
    depthFog: DepthFogParams
  ) => {
    lastElapsed = elapsed;
    ripplePool.pruneExpired(elapsed);

    uniforms.uTime.value = elapsed;
    uniforms.uWindScale.value = getWindWaveScale(windKmh);
    uniforms.uFlowSpeed.value = getRiverFlowSpeed(windKmh);

    uniforms.uSunDir.value.set(
      dayNight.sunDirection.x,
      dayNight.sunDirection.y,
      dayNight.sunDirection.z
    );
    uniforms.uSunColor.value.setRGB(
      dayNight.keyLightColor.r,
      dayNight.keyLightColor.g,
      dayNight.keyLightColor.b
    );
    uniforms.uSkyZenith.value.setRGB(
      dayNight.skyZenithColor.r,
      dayNight.skyZenithColor.g,
      dayNight.skyZenithColor.b
    );
    uniforms.uSkyHorizon.value.setRGB(
      dayNight.skyHorizonColor.r,
      dayNight.skyHorizonColor.g,
      dayNight.skyHorizonColor.b
    );
    uniforms.uWaterTint.value.setRGB(
      dayNight.waterTint.r,
      dayNight.waterTint.g,
      dayNight.waterTint.b
    );
    uniforms.uFogColor.value.setRGB(
      dayNight.fogColor.r,
      dayNight.fogColor.g,
      dayNight.fogColor.b
    );
    uniforms.uFogNear.value = depthFog.near;
    uniforms.uFogFar.value = depthFog.far;
    uniforms.uNightLampFactor.value = dayNight.nightLampFactor;

    const active = ripplePool.ripples;
    for (let i = 0; i < MAX_WATER_RIPPLES; i++) {
      if (i < active.length) {
        const r = active[i];
        rippleArray[i].set(r.x, r.z, r.birthTime, r.amplitude);
        rippleParamArray[i].set(r.speed, r.frequency, r.decay);
      } else {
        rippleArray[i].set(0, 0, -100, 0);
      }
    }
  };

  const dispose = () => {
    geometry.dispose();
    material.dispose();
  };

  return {
    mesh,
    material,
    ripplePool,
    spawnSplash,
    clearRipples,
    update,
    dispose,
  };
}
