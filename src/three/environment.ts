import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  SPAN_LENGTH,
  BRIDGE_WIDTH,
  WATER_LEVEL_Y,
} from '../simulation/trussEngine';
import { DayNightLightingState } from '../simulation/dayNightCycle';
import { classifyTreeLod, DepthFogParams } from '../simulation/depthFogAndLod';
import { gorgeHeightAt } from '../simulation/terrain';
import { createRiverWaterSystem, RiverWaterSystem } from './riverWater';

export interface EnvironmentMaterials {
  concrete: THREE.MeshStandardMaterial;
  asphalt: THREE.MeshStandardMaterial;
  terrain: THREE.MeshStandardMaterial;
  rock: THREE.MeshStandardMaterial;
  graphiteSteel: THREE.MeshStandardMaterial;
  hazardYellow: THREE.MeshStandardMaterial;
  waterNormal: THREE.CanvasTexture;
}

export interface GorgeEnvironment {
  group: THREE.Group;
  riverWater: RiverWaterSystem;
  update: (
    elapsed: number,
    windKmh: number,
    dayNight: DayNightLightingState,
    depthFog: DepthFogParams,
    cameraPosition: THREE.Vector3
  ) => void;
  dispose: () => void;
}

function seededRand(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Builds a lush 3D meadow grass clump composed of 7 varied arched tapered blades
 * radiating organically from a thick base, grading from rich emerald roots to sunlit spring-green tips.
 */
function createGrassTuftGeometry(): THREE.BufferGeometry {
  const bladeCount = 7;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const rootCol = new THREE.Color('#195c22');
  const midCol = new THREE.Color('#2f962d');
  const tipCol = new THREE.Color('#74cc3b');
  let vertOffset = 0;

  for (let b = 0; b < bladeCount; b++) {
    const angle = (b / bladeCount) * Math.PI * 2 + seededRand(b * 13 + 7) * 0.45;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const tx = -sinA;
    const tz = cosA;

    const rOff = 0.03 + seededRand(b * 17 + 3) * 0.22;
    const ox = cosA * rOff;
    const oz = sinA * rOff;
    const h = 0.44 + seededRand(b * 23 + 5) * 0.46;
    const lean = 0.18 + seededRand(b * 31 + 11) * 0.30;
    const halfW = 0.088 + seededRand(b * 19 + 2) * 0.035;

    const v0 = [ox - tx * halfW, 0, oz - tz * halfW];
    const v1 = [ox + tx * halfW, 0, oz + tz * halfW];
    const v2 = [ox + cosA * lean * 0.44 - tx * halfW * 0.64, h * 0.56, oz + sinA * lean * 0.44 - tz * halfW * 0.64];
    const v3 = [ox + cosA * lean * 0.44 + tx * halfW * 0.64, h * 0.56, oz + sinA * lean * 0.44 + tz * halfW * 0.64];
    const v4 = [ox + cosA * lean, h, oz + sinA * lean];

    const verts = [v0, v1, v2, v3, v4];
    const vCols = [rootCol, rootCol, midCol, midCol, tipCol];

    const nx = cosA * 0.38;
    const ny = 0.88;
    const nz = sinA * 0.38;

    for (let k = 0; k < 5; k++) {
      positions.push(verts[k][0], verts[k][1], verts[k][2]);
      normals.push(nx, ny, nz);
      colors.push(vCols[k].r, vCols[k].g, vCols[k].b);
    }

    indices.push(
      vertOffset + 0, vertOffset + 1, vertOffset + 2,
      vertOffset + 1, vertOffset + 3, vertOffset + 2,
      vertOffset + 2, vertOffset + 3, vertOffset + 4
    );
    vertOffset += 5;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Builds a ruffled organic multi-lobe leafy shrub geometry (5 overlapping foliage puffs)
 * with subtle lower-to-crown vertex ambient occlusion so bushes look genuinely leafy, never smooth eggs.
 */
function createLeafyShrubGeometry(): THREE.BufferGeometry {
  const puffs = [
    { x: 0.0, y: 0.42, z: 0.0, rx: 0.62, ry: 0.48, rz: 0.58 },
    { x: 0.44, y: 0.28, z: 0.24, rx: 0.46, ry: 0.36, rz: 0.44 },
    { x: -0.42, y: 0.30, z: 0.22, rx: 0.44, ry: 0.38, rz: 0.42 },
    { x: 0.16, y: 0.28, z: -0.42, rx: 0.46, ry: 0.36, rz: 0.44 },
    { x: -0.26, y: 0.56, z: -0.14, rx: 0.38, ry: 0.34, rz: 0.38 },
  ];

  const baseGeo = new THREE.IcosahedronGeometry(1.0, 1);
  const basePos = baseGeo.attributes.position;
  const baseNorm = baseGeo.attributes.normal;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  for (let pIdx = 0; pIdx < puffs.length; pIdx++) {
    const p = puffs[pIdx];
    for (let i = 0; i < basePos.count; i++) {
      const vx = basePos.getX(i);
      const vy = basePos.getY(i);
      const vz = basePos.getZ(i);
      // Organic leafy surface jitter
      const leafNoise = 0.86 + 0.28 * seededRand(i * 11 + pIdx * 37 + Math.round((vx + vy + vz) * 19));
      const wx = p.x + vx * p.rx * leafNoise;
      const wy = Math.max(0.0, p.y + vy * p.ry * leafNoise);
      const wz = p.z + vz * p.rz * leafNoise;
      positions.push(wx, wy, wz);
      normals.push(baseNorm.getX(i), baseNorm.getY(i), baseNorm.getZ(i));
      // Subtle root-to-top foliage shading
      const ao = 0.62 + Math.min(1, wy / 0.88) * 0.48;
      colors.push(ao * 0.96, ao * 1.04, ao * 0.92);
    }
  }
  baseGeo.dispose();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

/**
 * Builds a single merged multi-tier spruce crown geometry (with vertical vertex shading),
 * collapsing 5 separate InstancedMesh draw calls into ONE draw call per LOD tier.
 */
function createMergedPineCrownGeometry(
  tiers: Array<{ r: number; h: number; y: number; shade: number }>,
  radialSegments: number
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = tiers.map((tier, tIdx) => {
    const raw = new THREE.ConeGeometry(tier.r, tier.h, radialSegments);
    raw.rotateY(tIdx * 0.45);
    raw.translate(0, tier.y, 0);
    const g = raw.toNonIndexed();
    raw.dispose();
    if (!g.attributes.normal) g.computeVertexNormals();
    const count = g.attributes.position.count;
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = 0.82 * tier.shade;
      cols[i * 3 + 1] = 1.12 * tier.shade;
      cols[i * 3 + 2] = 0.78 * tier.shade;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    if (g.attributes.uv) g.deleteAttribute('uv');
    return g;
  });

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged ?? new THREE.ConeGeometry(1.5, 4.5, radialSegments);
}

/**
 * Builds an ultra-lightweight crossed silhouette impostor card for distant LOD 2 trees:
 * - Conical spruces use a pointed 2-tier evergreen outline (zero chopped flat tops)
 * - Broadleaf trees use a smooth 8-vertex rounded dome canopy silhouette (zero blocky rectangles)
 */
function createTreeImpostorCardGeometry(width: number, height: number, isConical: boolean): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let vOff = 0;

  for (let plane = 0; plane < 2; plane++) {
    const ang = plane * (Math.PI * 0.5);
    const cx = Math.cos(ang);
    const cz = Math.sin(ang);
    const nx = -cz;
    const nz = cx;
    const halfW = width * 0.5;

    if (isConical) {
      // Pointed alpine pine silhouette (base + mid bough waist + sharp tip)
      const baseY = 0.85;
      const midY = baseY + (height - baseY) * 0.46;
      const midW = halfW * 0.62;
      const pts: Array<[number, number, number]> = [
        [-halfW, baseY, 0.76],
        [halfW, baseY, 0.76],
        [-midW, midY, 0.94],
        [midW, midY, 0.94],
        [0, height, 1.12],
      ];
      for (const [r, y, s] of pts) {
        positions.push(cx * r, y, cz * r);
        normals.push(nx, 0.35, nz);
        colors.push(0.84 * s, 1.08 * s, 0.80 * s);
      }
      indices.push(
        vOff + 0, vOff + 1, vOff + 2,
        vOff + 1, vOff + 3, vOff + 2,
        vOff + 2, vOff + 3, vOff + 4
      );
      vOff += 5;
    } else {
      // Smooth 8-sided rounded canopy dome centered above trunk (zero boxy edges in fog)
      const centerY = 1.6 + (height - 1.6) * 0.52;
      const rx = halfW * 0.92;
      const ry = (height - 1.6) * 0.52;
      const segs = 8;

      // Center vertex
      positions.push(0, centerY, 0);
      normals.push(nx, 0.45, nz);
      colors.push(0.86, 1.10, 0.82);

      for (let i = 0; i < segs; i++) {
        const theta = (i / segs) * Math.PI * 2;
        const r = Math.cos(theta) * rx;
        const y = centerY + Math.sin(theta) * ry;
        const shade = 0.80 + (Math.sin(theta) * 0.5 + 0.5) * 0.32;
        positions.push(cx * r, y, cz * r);
        normals.push(nx, 0.35, nz);
        colors.push(0.84 * shade, 1.08 * shade, 0.80 * shade);
      }

      for (let i = 0; i < segs; i++) {
        const next = (i + 1) % segs;
        indices.push(vOff, vOff + 1 + i, vOff + 1 + next);
      }
      vOff += 1 + segs;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

const SKY_VERT_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunGlowColor;
  uniform vec3 uCloudTint;
  uniform float uStarVisibility;
  uniform float uCloudOffset;

  varying vec3 vWorldDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbmClouds(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 4; i++) {
      v += amp * noise2D(p);
      p = p * 2.04 + vec2(17.1, 9.7);
      amp *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, 0.0, 1.0);

    // Smooth Rayleigh sky gradient with warm/cool atmospheric horizon haze
    float horizonCurve = pow(1.0 - h, 2.35);
    vec3 sky = mix(uZenithColor, uHorizonColor, horizonCurve);

    // Mie forward-scattering solar aureole + crisp sunlit disk
    vec3 sDir = normalize(uSunDir);
    float sunDot = max(dot(dir, sDir), 0.0);
    float dayAbove = smoothstep(-0.14, 0.12, sDir.y);
    float broadGlow = pow(sunDot, 5.0) * 0.34 * dayAbove;
    float tightGlow = pow(sunDot, 42.0) * 0.55 * dayAbove;
    float sunDisk = smoothstep(0.9985, 0.9996, sunDot) * 1.65 * smoothstep(-0.02, 0.08, sDir.y);
    sky += uSunGlowColor * (broadGlow + tightGlow) + vec3(1.0, 0.97, 0.88) * sunDisk;

    // Softly drifting procedural cumulus cloud layer above horizon
    if (dir.y > 0.03) {
      vec2 cloudUV = dir.xz / (dir.y + 0.22) * 1.45 + vec2(uCloudOffset, uCloudOffset * 0.25);
      float c = fbmClouds(cloudUV);
      float cloudMask = smoothstep(0.49, 0.78, c) * smoothstep(0.03, 0.22, dir.y) * smoothstep(0.98, 0.45, dir.y);
      float sunLitEdge = 0.76 + 0.34 * pow(sunDot, 2.0) * dayAbove;
      vec3 cloudCol = mix(uHorizonColor * 0.88, uCloudTint * sunLitEdge, 0.72);
      sky = mix(sky, cloudCol, cloudMask * 0.62);
    }

    // Subtle crisp starfield at dusk/night
    if (uStarVisibility > 0.01 && dir.y > 0.06) {
      vec2 starGrid = floor(dir.xz / (dir.y + 0.35) * 145.0);
      float starRand = hash21(starGrid);
      float star = smoothstep(0.994, 0.999, starRand) * smoothstep(0.06, 0.32, dir.y);
      sky += vec3(0.84, 0.91, 1.0) * star * uStarVisibility * 0.95;
    }

    // Below horizon blends smoothly into horizon fog
    if (dir.y < 0.0) {
      sky = mix(uHorizonColor, uHorizonColor * 0.76, clamp(-dir.y * 3.0, 0.0, 1.0));
    }

    // Output true linear HDR so EffectComposer + OutputPass (ACESFilmic + sRGB) preserves vivid sky colors
    vec3 skyBase = pow(clamp(sky, 0.0, 1.0), vec3(2.2));
    vec3 skyHdr = max(sky - 1.0, 0.0);
    gl_FragColor = vec4(skyBase + skyHdr, 1.0);
  }
`;

/**
 * Builds the vibrant alpine canyon landscape with real-time GLSL day-night sky shader,
 * sculpted emerald hills & warm stratified canyon cliffs, board-formed concrete abutments,
 * ray-traced-look reflective turquoise river with dynamic solar tinting, boulders, and deep alpine spruces.
 */
export function createGorgeEnvironment(mats: EnvironmentMaterials): GorgeEnvironment {
  const group = new THREE.Group();

  // 1. Real-Time Procedural Atmospheric Day-Night Sky Dome Shader
  const skyUniforms = {
    uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
    uZenithColor: { value: new THREE.Color('#1460cc') },
    uHorizonColor: { value: new THREE.Color('#d5efff') },
    uSunGlowColor: { value: new THREE.Color('#fff5d8') },
    uCloudTint: { value: new THREE.Color('#ffffff') },
    uStarVisibility: { value: 0.0 },
    uCloudOffset: { value: 0.0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: SKY_VERT_SHADER,
    fragmentShader: SKY_FRAG_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(210, 32, 20), skyMat);
  skyDome.frustumCulled = false;
  group.add(skyDome);

  // 2. Sculpted Lush Emerald Meadow Valley Terrain (210m × 185m) — vibrant greens, streamlined geometry
  const terrainGeo = new THREE.PlaneGeometry(210, 185, 96, 68);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);

  const cShoreStone = new THREE.Color('#8e9384');
  const cMossyRock = new THREE.Color('#5a864c');
  const cMeadow = new THREE.Color('#39a437');
  const cSunlitClover = new THREE.Color('#6dc83e');
  const cDeepTurf = new THREE.Color('#1f7d34');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = gorgeHeightAt(x, z);
    posAttr.setY(i, y);

    // Estimate local slope so only the steepest riverbanks show mossy limestone while all hills stay lush green
    const hx = gorgeHeightAt(x + 1.2, z) - y;
    const hz = gorgeHeightAt(x, z + 1.2) - y;
    const slope = Math.hypot(hx, hz) / 1.2;

    const sunPatch = 0.5 + 0.5 * Math.sin(x * 0.06 + z * 0.048);
    const cloverPatch = 0.5 + 0.5 * Math.cos(x * 0.095 - z * 0.072 + 1.1);

    if (y < WATER_LEVEL_Y + 1.35) {
      tmpColor.copy(cShoreStone);
    } else if (y < -4.2) {
      const t = Math.max(0, Math.min(1, (y - (WATER_LEVEL_Y + 1.35)) / (-4.2 - (WATER_LEVEL_Y + 1.35))));
      tmpColor.copy(cShoreStone).lerp(cMossyRock, t * 0.92);
      if (slope < 0.72) {
        tmpColor.lerp(cMeadow, (0.72 - slope) * 0.85);
      }
    } else if (y < 3.6) {
      const t = Math.max(0, Math.min(1, (y + 4.2) / 7.8));
      const rockMix = Math.max(0, Math.min(0.45, (slope - 0.62) * 0.75)) * (1 - t);
      tmpColor.copy(cMeadow).lerp(cSunlitClover, sunPatch * 0.44 + cloverPatch * 0.22);
      tmpColor.lerp(cMossyRock, rockMix);
    } else {
      const t = Math.max(0, Math.min(1, (y - 3.6) / 11.0));
      tmpColor.copy(cMeadow).lerp(cSunlitClover, sunPatch * 0.54).lerp(cDeepTurf, t * 0.52);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = mats.terrain.clone();
  terrainMat.vertexColors = true;
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 3. Architectural Reinforced Concrete Abutments (estribos de concreto armado)
  const abutmentGeosToDispose: THREE.BufferGeometry[] = [];
  const halfSpan = SPAN_LENGTH / 2;
  for (const sideSign of [-1, 1]) {
    const abutGroup = new THREE.Group();
    const xFace = sideSign * (halfSpan - 0.65);

    const stem = new THREE.Mesh(new THREE.BoxGeometry(3.9, 12.8, BRIDGE_WIDTH + 2.9), mats.concrete);
    stem.position.set(xFace + sideSign * 1.95, -7.25, 0);
    stem.castShadow = true;
    stem.receiveShadow = true;
    abutGroup.add(stem);

    const seatCap = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.92, BRIDGE_WIDTH + 3.4), mats.concrete);
    seatCap.position.set(xFace + sideSign * 1.0, -1.24, 0);
    seatCap.castShadow = true;
    seatCap.receiveShadow = true;
    abutGroup.add(seatCap);

    for (const pz of [-BRIDGE_WIDTH / 2, BRIDGE_WIDTH / 2]) {
      const pedestal = new THREE.Mesh(new THREE.BoxGeometry(1.70, 0.42, 1.60), mats.concrete);
      pedestal.position.set(sideSign * halfSpan, -0.82, pz);
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;
      abutGroup.add(pedestal);
    }

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.42, BRIDGE_WIDTH + 3.0), mats.concrete);
    backWall.position.set(sideSign * (halfSpan + 1.48), -0.35, 0);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    abutGroup.add(backWall);

    for (const wz of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(7.6, 6.6, 0.92), mats.concrete);
      wing.position.set(sideSign * (halfSpan + 4.5), -3.35, wz * (BRIDGE_WIDTH / 2 + 1.95));
      wing.rotation.y = sideSign * wz * -0.24;
      wing.castShadow = true;
      wing.receiveShadow = true;
      abutGroup.add(wing);

      const coping = new THREE.Mesh(new THREE.BoxGeometry(7.7, 0.24, 1.12), mats.concrete);
      coping.position.set(sideSign * (halfSpan + 4.5), -0.02, wz * (BRIDGE_WIDTH / 2 + 1.95));
      coping.rotation.y = sideSign * wz * -0.24;
      coping.castShadow = true;
      abutGroup.add(coping);
    }

    const approachLen = 64;
    const approachDeck = new THREE.Mesh(
      new THREE.BoxGeometry(approachLen, 0.46, BRIDGE_WIDTH - 0.5),
      mats.asphalt
    );
    approachDeck.position.set(sideSign * (halfSpan + 0.35 + approachLen / 2), 0.01, 0);
    approachDeck.receiveShadow = true;
    abutGroup.add(approachDeck);

    for (const cz of [-(BRIDGE_WIDTH / 2 - 0.15), BRIDGE_WIDTH / 2 - 0.15]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(approachLen, 0.34, 0.46), mats.concrete);
      curb.position.set(sideSign * (halfSpan + 0.35 + approachLen / 2), 0.22, cz);
      curb.receiveShadow = true;
      abutGroup.add(curb);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(approachLen * 0.65, 0.16, 0.09), mats.graphiteSteel);
      rail.position.set(sideSign * (halfSpan + 0.4 + approachLen * 0.325), 0.94, cz);
      abutGroup.add(rail);
    }

    for (const cz of [-(BRIDGE_WIDTH / 2 + 0.45), BRIDGE_WIDTH / 2 + 0.45]) {
      const bollard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.38, 0.24), mats.hazardYellow);
      bollard.position.set(sideSign * (halfSpan + 1.02), 0.88, cz);
      bollard.castShadow = true;
      abutGroup.add(bollard);
    }

    abutGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) {
        abutmentGeosToDispose.push(obj.geometry);
      }
    });
    group.add(abutGroup);
  }

  // 4. Silky Crystalline GLSL River Surface with 3D Gerstner Swells, Fresnel Sky Reflections & Splash Ripples
  const riverWater = createRiverWaterSystem();
  group.add(riverWater.mesh);

  // 5. Instanced Mossy Riverbank Boulders neatly tucked along the rocky waterline
  const boulderGeo = new THREE.DodecahedronGeometry(1.0, 1);
  const boulderCount = 38;
  const boulderInst = new THREE.InstancedMesh(boulderGeo, mats.rock, boulderCount);
  boulderInst.castShadow = true;
  boulderInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const rockTint = new THREE.Color();
  for (let i = 0; i < boulderCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const bx = side * (13.4 + ((i * 2.7) % 2.8));
    const bz = -68 + ((i * 21.7) % 136);
    const by = gorgeHeightAt(bx, bz);
    const sx = 0.78 + ((i * 3.1) % 1.45);
    const sy = 0.38 + ((i * 2.1) % 0.58);
    const sz = 0.78 + ((i * 4.3) % 1.35);

    dummy.position.set(bx, by - sy * 0.22, bz);
    dummy.rotation.set((i * 1.1) % 3, (i * 2.3) % 6, (i * 0.7) % 2);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    boulderInst.setMatrixAt(i, dummy.matrix);

    const lum = 0.68 + ((i * 0.14) % 0.24);
    rockTint.setRGB(lum * 1.02, lum * 0.96, lum * 0.88);
    boulderInst.setColorAt(i, rockTint);
  }
  boulderInst.instanceMatrix.needsUpdate = true;
  if (boulderInst.instanceColor) boulderInst.instanceColor.needsUpdate = true;
  boulderInst.computeBoundingSphere();
  group.add(boulderInst);

  // 6. Dynamic 3-Tier Instanced LOD System for Alpine Spruces & Broadleaf Meadow Trees
  //    LOD 0 (< 54m): Full multi-tier merged spruce / multi-lobe broadleaf + shadow casting
  //    LOD 1 (54-88m): Low-poly 2-tier spruce / 20-face broadleaf, zero shadow cost
  //    LOD 2 (88-132m): 4-triangle crossed impostor billboard card
  //    Culled (>= fogFar + 14): Zero GPU work beyond depth-fog wall!
  interface TreeInstanceRecord {
    x: number;
    y: number;
    z: number;
    scale: number;
    rot: number;
    color: THREE.Color;
  }

  const pineRecords: TreeInstanceRecord[] = [];
  for (let i = 0; i < 56; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const px = side * (32 + ((i * 13.7) % 48));
    const zBand = i % 4 < 2 ? -1 : 1;
    const pz = zBand * (17.0 + ((i * 18.3) % 48));
    if (px > 20 && pz > 10 && pz < 46) continue;
    const py = gorgeHeightAt(px, pz);
    if (py < -1.0) continue;
    const shade = 0.80 + ((i * 0.13) % 0.30);
    pineRecords.push({
      x: px,
      y: py,
      z: pz,
      scale: 0.78 + ((i * 0.27) % 0.78),
      rot: (i * 1.7) % (Math.PI * 2),
      color: new THREE.Color('#24823c').multiplyScalar(shade),
    });
  }

  const broadleafRecords: TreeInstanceRecord[] = [];
  const leafPalette = [
    new THREE.Color('#278c31'),
    new THREE.Color('#349e34'),
    new THREE.Color('#1f7a30'),
    new THREE.Color('#47b33a'),
  ];
  for (let i = 0; i < 34; i++) {
    const r1 = seededRand(i * 11 + 3);
    const r2 = seededRand(i * 17 + 9);
    const r3 = seededRand(i * 23 + 5);
    const side = i % 2 === 0 ? -1 : 1;
    const lx = side * (31.0 + r1 * 45);
    const zSign = i % 3 === 0 ? 1 : -1;
    const lz = zSign * (14.5 + r2 * 44);
    if (lx > 20 && lz > 8 && lz < 46) continue;
    const ly = gorgeHeightAt(lx, lz);
    if (ly < -1.2) continue;
    broadleafRecords.push({
      x: lx,
      y: ly,
      z: lz,
      scale: 0.74 + r3 * 0.64,
      rot: r1 * Math.PI * 2,
      color: leafPalette[i % leafPalette.length].clone(),
    });
  }

  const sharedShrubGeo = createLeafyShrubGeometry();
  const envGeosToDispose: THREE.BufferGeometry[] = [
    terrainGeo,
    boulderGeo,
    sharedShrubGeo,
    skyDome.geometry,
  ];
  const envMatsToDispose: THREE.Material[] = [skyMat, terrainMat];

  const trunkMat = new THREE.MeshStandardMaterial({ color: '#614228', roughness: 0.92, metalness: 0.0 });
  const treeFoliageMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.0,
  });
  const impostorFoliageMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  envMatsToDispose.push(trunkMat, treeFoliageMat, impostorFoliageMat);

  // Pine LOD Geometries (LOD 0: 5-tier merged, LOD 1: 2-tier 5-seg merged, LOD 2: 4-tri cross-card)
  const pineTrunkGeo0 = new THREE.CylinderGeometry(0.12, 0.22, 1.9, 7);
  pineTrunkGeo0.translate(0, 0.95, 0);
  const pineTrunkGeo1 = new THREE.CylinderGeometry(0.12, 0.22, 1.9, 5);
  pineTrunkGeo1.translate(0, 0.95, 0);
  const pineCrownGeo0 = createMergedPineCrownGeometry(
    [
      { r: 1.78, h: 2.35, y: 2.3, shade: 0.84 },
      { r: 1.48, h: 2.25, y: 3.4, shade: 0.92 },
      { r: 1.18, h: 2.15, y: 4.5, shade: 1.00 },
      { r: 0.86, h: 1.95, y: 5.5, shade: 1.08 },
      { r: 0.52, h: 1.65, y: 6.4, shade: 1.16 },
    ],
    7
  );
  const pineCrownGeo1 = createMergedPineCrownGeometry(
    [
      { r: 1.76, h: 3.4, y: 2.9, shade: 0.92 },
      { r: 1.12, h: 3.2, y: 5.2, shade: 1.10 },
    ],
    5
  );
  const pineImpostorGeo2 = createTreeImpostorCardGeometry(3.3, 7.1, true);
  envGeosToDispose.push(pineTrunkGeo0, pineTrunkGeo1, pineCrownGeo0, pineCrownGeo1, pineImpostorGeo2);

  const pineMax = Math.max(1, pineRecords.length);
  const pineTrunk0 = new THREE.InstancedMesh(pineTrunkGeo0, trunkMat, pineMax);
  const pineCrown0 = new THREE.InstancedMesh(pineCrownGeo0, treeFoliageMat, pineMax);
  pineTrunk0.castShadow = true;
  pineCrown0.castShadow = true;
  pineCrown0.receiveShadow = true;
  pineTrunk0.frustumCulled = false;
  pineCrown0.frustumCulled = false;

  const pineTrunk1 = new THREE.InstancedMesh(pineTrunkGeo1, trunkMat, pineMax);
  const pineCrown1 = new THREE.InstancedMesh(pineCrownGeo1, treeFoliageMat, pineMax);
  pineCrown1.receiveShadow = true;
  pineTrunk1.frustumCulled = false;
  pineCrown1.frustumCulled = false;

  const pineCard2 = new THREE.InstancedMesh(pineImpostorGeo2, impostorFoliageMat, pineMax);
  pineCard2.frustumCulled = false;

  if (pineRecords.length > 0) {
    group.add(pineTrunk0, pineCrown0, pineTrunk1, pineCrown1, pineCard2);
  }

  // Broadleaf LOD Geometries (LOD 0: 2-lobe organic shrub crown, LOD 1: 20-face low-poly icosahedron, LOD 2: 4-tri card)
  const leafTrunkGeo0 = new THREE.CylinderGeometry(0.14, 0.28, 2.5, 7);
  leafTrunkGeo0.translate(0, 1.25, 0);
  const leafTrunkGeo1 = new THREE.CylinderGeometry(0.14, 0.26, 2.4, 5);
  leafTrunkGeo1.translate(0, 1.2, 0);
  const leafCrownGeo1 = new THREE.IcosahedronGeometry(1.55, 0);
  leafCrownGeo1.translate(0, 3.05, 0);
  const leafCols1 = new Float32Array(leafCrownGeo1.attributes.position.count * 3);
  for (let i = 0; i < leafCrownGeo1.attributes.position.count; i++) {
    const py = leafCrownGeo1.attributes.position.getY(i);
    const ao = 0.72 + Math.min(1, Math.max(0, (py - 1.6) / 2.8)) * 0.36;
    leafCols1[i * 3] = ao * 0.96;
    leafCols1[i * 3 + 1] = ao * 1.04;
    leafCols1[i * 3 + 2] = ao * 0.92;
  }
  leafCrownGeo1.setAttribute('color', new THREE.BufferAttribute(leafCols1, 3));
  const leafImpostorGeo2 = createTreeImpostorCardGeometry(3.4, 4.9, false);
  envGeosToDispose.push(leafTrunkGeo0, leafTrunkGeo1, leafCrownGeo1, leafImpostorGeo2);

  const leafMax = Math.max(1, broadleafRecords.length);
  const leafTrunk0 = new THREE.InstancedMesh(leafTrunkGeo0, trunkMat, leafMax);
  const leafCrown0 = new THREE.InstancedMesh(sharedShrubGeo, treeFoliageMat, leafMax * 2);
  leafTrunk0.castShadow = true;
  leafCrown0.castShadow = true;
  leafCrown0.receiveShadow = true;
  leafTrunk0.frustumCulled = false;
  leafCrown0.frustumCulled = false;

  const leafTrunk1 = new THREE.InstancedMesh(leafTrunkGeo1, trunkMat, leafMax);
  const leafCrown1 = new THREE.InstancedMesh(leafCrownGeo1, treeFoliageMat, leafMax);
  leafCrown1.receiveShadow = true;
  leafTrunk1.frustumCulled = false;
  leafCrown1.frustumCulled = false;

  const leafCard2 = new THREE.InstancedMesh(leafImpostorGeo2, impostorFoliageMat, leafMax);
  leafCard2.frustumCulled = false;

  if (broadleafRecords.length > 0) {
    group.add(leafTrunk0, leafCrown0, leafTrunk1, leafCrown1, leafCard2);
  }

  const tmpLeafCol = new THREE.Color();
  const lastLodCamPos = new THREE.Vector3(1e6, 1e6, 1e6);
  let lastLodFogFar = -1;

  const updateTreeLODs = (cameraPos: THREE.Vector3, fogFar: number) => {
    const camMovedSq = cameraPos.distanceToSquared(lastLodCamPos);
    if (camMovedSq < 6.25 && Math.abs(fogFar - lastLodFogFar) < 4.0) {
      return;
    }
    lastLodCamPos.copy(cameraPos);
    lastLodFogFar = fogFar;

    // 1. Re-bucket Alpine Spruces across LOD 0 / LOD 1 / LOD 2 / Culled
    let p0 = 0;
    let p1 = 0;
    let p2 = 0;
    for (let i = 0; i < pineRecords.length; i++) {
      const p = pineRecords[i];
      const dx = p.x - cameraPos.x;
      const dy = p.y - cameraPos.y;
      const dz = p.z - cameraPos.z;
      const bucket = classifyTreeLod(Math.hypot(dx, dy, dz), fogFar);
      if (bucket === -1) continue;

      dummy.position.set(p.x, p.y - 0.35, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();

      if (bucket === 0) {
        pineTrunk0.setMatrixAt(p0, dummy.matrix);
        pineCrown0.setMatrixAt(p0, dummy.matrix);
        pineCrown0.setColorAt(p0, p.color);
        p0++;
      } else if (bucket === 1) {
        pineTrunk1.setMatrixAt(p1, dummy.matrix);
        pineCrown1.setMatrixAt(p1, dummy.matrix);
        pineCrown1.setColorAt(p1, p.color);
        p1++;
      } else {
        pineCard2.setMatrixAt(p2, dummy.matrix);
        pineCard2.setColorAt(p2, p.color);
        p2++;
      }
    }
    pineTrunk0.count = p0;
    pineCrown0.count = p0;
    pineTrunk1.count = p1;
    pineCrown1.count = p1;
    pineCard2.count = p2;
    pineTrunk0.instanceMatrix.needsUpdate = true;
    pineCrown0.instanceMatrix.needsUpdate = true;
    if (pineCrown0.instanceColor) pineCrown0.instanceColor.needsUpdate = true;
    pineTrunk1.instanceMatrix.needsUpdate = true;
    pineCrown1.instanceMatrix.needsUpdate = true;
    if (pineCrown1.instanceColor) pineCrown1.instanceColor.needsUpdate = true;
    pineCard2.instanceMatrix.needsUpdate = true;
    if (pineCard2.instanceColor) pineCard2.instanceColor.needsUpdate = true;

    // 2. Re-bucket Broadleaf Meadow Trees across LOD 0 / LOD 1 / LOD 2 / Culled
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < broadleafRecords.length; i++) {
      const t = broadleafRecords[i];
      const dx = t.x - cameraPos.x;
      const dy = t.y - cameraPos.y;
      const dz = t.z - cameraPos.z;
      const bucket = classifyTreeLod(Math.hypot(dx, dy, dz), fogFar);
      if (bucket === -1) continue;

      if (bucket === 0) {
        dummy.position.set(t.x, t.y - 0.35, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        leafTrunk0.setMatrixAt(b0, dummy.matrix);

        dummy.position.set(t.x, t.y + 1.85 * t.scale, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.set(t.scale * 2.45, t.scale * 2.25, t.scale * 2.35);
        dummy.updateMatrix();
        leafCrown0.setMatrixAt(b0 * 2, dummy.matrix);
        tmpLeafCol.copy(t.color).multiplyScalar(0.92);
        leafCrown0.setColorAt(b0 * 2, tmpLeafCol);

        dummy.position.set(
          t.x + Math.cos(t.rot) * 0.28 * t.scale,
          t.y + 2.85 * t.scale,
          t.z + Math.sin(t.rot) * 0.28 * t.scale
        );
        dummy.rotation.set(0.08, t.rot + 1.9, -0.06);
        dummy.scale.set(t.scale * 1.92, t.scale * 1.95, t.scale * 1.88);
        dummy.updateMatrix();
        leafCrown0.setMatrixAt(b0 * 2 + 1, dummy.matrix);
        tmpLeafCol.copy(t.color).multiplyScalar(1.08);
        leafCrown0.setColorAt(b0 * 2 + 1, tmpLeafCol);
        b0++;
      } else if (bucket === 1) {
        dummy.position.set(t.x, t.y - 0.35, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        leafTrunk1.setMatrixAt(b1, dummy.matrix);
        leafCrown1.setMatrixAt(b1, dummy.matrix);
        leafCrown1.setColorAt(b1, t.color);
        b1++;
      } else {
        dummy.position.set(t.x, t.y - 0.35, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        leafCard2.setMatrixAt(b2, dummy.matrix);
        leafCard2.setColorAt(b2, t.color);
        b2++;
      }
    }
    leafTrunk0.count = b0;
    leafCrown0.count = b0 * 2;
    leafTrunk1.count = b1;
    leafCrown1.count = b1;
    leafCard2.count = b2;
    leafTrunk0.instanceMatrix.needsUpdate = true;
    leafCrown0.instanceMatrix.needsUpdate = true;
    if (leafCrown0.instanceColor) leafCrown0.instanceColor.needsUpdate = true;
    leafTrunk1.instanceMatrix.needsUpdate = true;
    leafCrown1.instanceMatrix.needsUpdate = true;
    if (leafCrown1.instanceColor) leafCrown1.instanceColor.needsUpdate = true;
    leafCard2.instanceMatrix.needsUpdate = true;
    if (leafCard2.instanceColor) leafCard2.instanceColor.needsUpdate = true;
  };

  // 8. Lush 3D Wind-Swaying Meadow Grass Tufts (~2,150 InstancedMesh 7-blade clumps for smooth FPS)
  const grassWindUniforms = {
    uGrassTime: { value: 0 },
    uGrassWind: { value: 0.18 },
  };
  const grassSpots: Array<{ x: number; y: number; z: number; scale: number; rot: number; tint: number }> = [];
  for (let i = 0; i < 3200 && grassSpots.length < 2150; i++) {
    const rx = seededRand(i * 7 + 13);
    const rz = seededRand(i * 13 + 29);
    const rs = seededRand(i * 19 + 41);
    const rt = seededRand(i * 29 + 53);

    // Concentrate dense lush carpet on foreground banks, road shoulders & visible sunlit meadows
    const isNearFocus = i < 1650;
    const xSpread = isNearFocus ? 52 : 82;
    const zSpread = isNearFocus ? 44 : 68;
    const gx = (rx * 2 - 1) * xSpread;
    const gz = (rz * 2 - 1) * zSpread;

    // Exclude river channel, bridge deck footprint, and asphalt approach roads
    if (Math.abs(gx) < 16.0) continue;
    if (Math.abs(gx) >= 22.0 && Math.abs(gz) < 6.7) continue;

    const gy = gorgeHeightAt(gx, gz);
    if (gy < -6.4) continue;

    grassSpots.push({
      x: gx,
      y: gy,
      z: gz,
      scale: (isNearFocus ? 0.92 : 1.08) + rs * 0.85,
      rot: rt * Math.PI * 2,
      tint: seededRand(i * 31 + 7),
    });
  }

  if (grassSpots.length > 0) {
    const grassGeo = createGrassTuftGeometry();
    const grassMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    envGeosToDispose.push(grassGeo);
    envMatsToDispose.push(grassMat);
    grassMat.onBeforeCompile = (shader) => {
      shader.uniforms.uGrassTime = grassWindUniforms.uGrassTime;
      shader.uniforms.uGrassWind = grassWindUniforms.uGrassWind;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uGrassTime;
        uniform float uGrassWind;`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float bladeTip = clamp(position.y / 0.85, 0.0, 1.0);
        float swayPhase = uGrassTime * (1.8 + uGrassWind * 3.0) + instanceMatrix[3].x * 0.22 + instanceMatrix[3].z * 0.19;
        float swayAmt = (0.045 + uGrassWind * 0.24) * bladeTip * bladeTip;
        transformed.z += sin(swayPhase) * swayAmt;
        transformed.x += cos(swayPhase * 0.73) * swayAmt * 0.42;`
      );
    };

    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassSpots.length);
    grassInst.castShadow = false;
    grassInst.receiveShadow = true;

    const grassPalette = [
      new THREE.Color('#c8f0a4'),
      new THREE.Color('#e0faad'),
      new THREE.Color('#b4e696'),
      new THREE.Color('#d4f5a0'),
    ];
    const grassTint = new THREE.Color();
    grassSpots.forEach((g, idx) => {
      dummy.position.set(g.x, g.y - 0.08, g.z);
      dummy.rotation.set(0, g.rot, 0);
      dummy.scale.set(g.scale, g.scale * (0.86 + g.tint * 0.40), g.scale);
      dummy.updateMatrix();
      grassInst.setMatrixAt(idx, dummy.matrix);

      grassTint.copy(grassPalette[idx % grassPalette.length]).multiplyScalar(0.86 + g.tint * 0.22);
      grassInst.setColorAt(idx, grassTint);
    });
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    grassInst.computeBoundingSphere();
    group.add(grassInst);
  }

  // 9. Rich Deep-Green Multi-Lobe Leafy Bushes & Cheerful Meadow Wildflowers (trimmed for FPS)
  const bushSpots: Array<{ x: number; y: number; z: number; scale: number; rot: number; tint: number }> = [];
  for (let i = 0; i < 170 && bushSpots.length < 92; i++) {
    const rx = seededRand(i * 37 + 11);
    const rz = seededRand(i * 43 + 23);
    const bx = (rx * 2 - 1) * 64;
    const bz = (rz * 2 - 1) * 50;
    if (Math.abs(bx) < 19.2) continue;
    if (Math.abs(bx) >= 22.0 && Math.abs(bz) < 7.6) continue;
    const by = gorgeHeightAt(bx, bz);
    if (by < -3.2) continue;
    bushSpots.push({
      x: bx,
      y: by,
      z: bz,
      scale: 0.72 + seededRand(i * 53 + 3) * 0.86,
      rot: seededRand(i * 59 + 7) * Math.PI * 2,
      tint: seededRand(i * 61 + 17),
    });
  }

  if (bushSpots.length > 0) {
    const bushMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.0,
    });
    envMatsToDispose.push(bushMat);
    const bushInst = new THREE.InstancedMesh(sharedShrubGeo, bushMat, bushSpots.length);
    bushInst.castShadow = true;
    bushInst.receiveShadow = true;
    const shrubPalette = [
      new THREE.Color('#1f7328'),
      new THREE.Color('#28872e'),
      new THREE.Color('#349934'),
      new THREE.Color('#1b6325'),
    ];
    const bCol = new THREE.Color();
    bushSpots.forEach((b, idx) => {
      dummy.position.set(b.x, b.y - 0.08, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.scale.set(b.scale * 1.18, b.scale * 1.02, b.scale * 1.12);
      dummy.updateMatrix();
      bushInst.setMatrixAt(idx, dummy.matrix);
      bCol.copy(shrubPalette[idx % shrubPalette.length]).multiplyScalar(0.88 + b.tint * 0.24);
      bushInst.setColorAt(idx, bCol);
    });
    bushInst.instanceMatrix.needsUpdate = true;
    if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
    bushInst.computeBoundingSphere();
    group.add(bushInst);
  }

  const flowerCount = Math.min(320, Math.floor(grassSpots.length / 6));
  if (flowerCount > 0) {
    const flowerGeo = new THREE.IcosahedronGeometry(0.16, 0);
    const flowerMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.56,
      metalness: 0.0,
    });
    envGeosToDispose.push(flowerGeo);
    envMatsToDispose.push(flowerMat);
    const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
    flowerInst.castShadow = false;
    flowerInst.receiveShadow = true;
    const flowerPalette = [
      new THREE.Color('#ffd426'), // sunlit buttercup yellow
      new THREE.Color('#fffdf2'), // crisp meadow daisy white
      new THREE.Color('#ff7392'), // cheerful wild rose pink
      new THREE.Color('#78b9ff'), // bright sky periwinkle
      new THREE.Color('#ff9d2e'), // warm marigold orange
    ];
    for (let i = 0; i < flowerCount; i++) {
      const g = grassSpots[(i * 5 + 2) % grassSpots.length];
      const fScale = 0.78 + seededRand(i * 71 + 9) * 0.72;
      const fxOff = (seededRand(i * 83 + 1) - 0.5) * 0.45;
      const fzOff = (seededRand(i * 89 + 3) - 0.5) * 0.45;
      dummy.position.set(g.x + fxOff, g.y + 0.46 * g.scale, g.z + fzOff);
      dummy.rotation.set(i * 0.8, i * 1.3, i * 0.5);
      dummy.scale.set(fScale * 1.25, fScale * 0.65, fScale * 1.25);
      dummy.updateMatrix();
      flowerInst.setMatrixAt(i, dummy.matrix);
      flowerInst.setColorAt(i, flowerPalette[i % flowerPalette.length]);
    }
    flowerInst.instanceMatrix.needsUpdate = true;
    if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
    flowerInst.computeBoundingSphere();
    group.add(flowerInst);
  }

  const update = (
    elapsed: number,
    windKmh: number,
    dayNight: DayNightLightingState,
    depthFog: DepthFogParams,
    cameraPosition: THREE.Vector3
  ) => {
    grassWindUniforms.uGrassTime.value = elapsed;
    grassWindUniforms.uGrassWind.value = Math.min(1, windKmh / 120);

    // Update dynamic 3-tier tree LODs (spruces & broadleaf) based on live camera distance & fog cull wall
    updateTreeLODs(cameraPosition, depthFog.far);

    // Update 3D Gerstner river swells, Fresnel sky reflections & depth-based horizon fog
    riverWater.update(elapsed, windKmh, dayNight, depthFog);

    // keep sky dome centered on camera so the far clip plane never slices it at any map pole
    skyDome.position.copy(cameraPosition);

    // Drive real-time GLSL atmospheric sky shader from solar arc & day-night color temperature
    skyUniforms.uSunDir.value.set(
      dayNight.sunDirection.x,
      dayNight.sunDirection.y,
      dayNight.sunDirection.z
    );
    skyUniforms.uZenithColor.value.setRGB(
      dayNight.skyZenithColor.r,
      dayNight.skyZenithColor.g,
      dayNight.skyZenithColor.b
    );
    skyUniforms.uHorizonColor.value.setRGB(
      dayNight.skyHorizonColor.r,
      dayNight.skyHorizonColor.g,
      dayNight.skyHorizonColor.b
    );
    skyUniforms.uSunGlowColor.value.setRGB(
      dayNight.sunGlowColor.r,
      dayNight.sunGlowColor.g,
      dayNight.sunGlowColor.b
    );
    skyUniforms.uCloudTint.value.setRGB(
      dayNight.cloudTintColor.r,
      dayNight.cloudTintColor.g,
      dayNight.cloudTintColor.b
    );
    skyUniforms.uStarVisibility.value = dayNight.starVisibility;
    skyUniforms.uCloudOffset.value = elapsed * (0.015 + (windKmh / 140) * 0.045);
  };

  const dispose = () => {
    riverWater.dispose();
    abutmentGeosToDispose.forEach((g) => g.dispose());
    envGeosToDispose.forEach((g) => g.dispose());
    envMatsToDispose.forEach((m) => m.dispose());
  };

  return { group, riverWater, update, dispose };
}
