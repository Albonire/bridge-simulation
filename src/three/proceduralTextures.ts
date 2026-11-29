import * as THREE from 'three';

export interface PBRMapSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap?: THREE.CanvasTexture;
}

function hash2D(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function configureTexture(
  tex: THREE.CanvasTexture,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a grayscale height canvas into a true tangent-space RGB Normal Map using a 3x3 Sobel filter.
 * Compatible with both WebGL1 and WebGL2 across Safari, Firefox, Chrome, and mobile browsers.
 */
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number): number => {
    const wx = (x + w) % w;
    const wy = (y + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dZ = 1.0;

      const invLen = 1 / Math.hypot(dX, dY, dZ);
      const nx = -dX * invLen;
      const ny = -dY * invLen;
      const nz = dZ * invLen;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return configureTexture(new THREE.CanvasTexture(outCanvas), false, anisotropy, repeatX, repeatY);
}

/**
 * Generates high-detail 512x512 vivid industrial satin-gloss painted structural steel PBR maps:
 * - Rolled steel directional sheen + subtle enamel orange-peel micro-texture
 * - Welded stiffener seam beads + light rain/oil flange patina
 * - Authentic bare brushed-steel edge wear & micro-chipping with calibrated metalnessMap & Sobel normalMap
 */
export function createPaintedSteelMaps(
  baseHex: string,
  anisotropy: number,
  seed = 1
): PBRMapSet {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  const mCanvas = document.createElement('canvas');
  const hCanvas = document.createElement('canvas');
  cCanvas.width = rCanvas.width = mCanvas.width = hCanvas.width = size;
  cCanvas.height = rCanvas.height = mCanvas.height = hCanvas.height = size;

  const cCtx = cCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const mCtx = mCanvas.getContext('2d')!;
  const hCtx = hCanvas.getContext('2d')!;

  // Vivid glossy industrial enamel base
  cCtx.fillStyle = baseHex;
  cCtx.fillRect(0, 0, size, size);

  // Calibrated satin industrial bridge epoxy paint:
  // roughnessMap multiplies material.roughness in Three.js, so keep painted enamel ~0.82 (rgb 210)
  // and painted dielectric metalness low (~0.18, rgb 46) while bare chipped edges remain bright steel.
  rCtx.fillStyle = 'rgb(208,208,208)';
  rCtx.fillRect(0, 0, size, size);
  mCtx.fillStyle = 'rgb(46,46,46)';
  mCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, size, size);

  // Subtle industrial enamel sheen variation & rolled mill bands
  for (let y = 0; y < size; y += 2) {
    const v = hash2D(y, 1, seed);
    const alpha = 0.018 + v * 0.026;
    cCtx.fillStyle = v > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(8,14,22,${alpha})`;
    cCtx.fillRect(0, y, size, 2);

    const rv = Math.floor(188 + v * 42);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.36)`;
    rCtx.fillRect(0, y, size, 2);

    const hv = Math.floor(116 + v * 24);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(0, y, size, 2);
  }

  // Fine powder-coat / industrial spray enamel orange-peel micro-grain
  for (let i = 0; i < 1800; i++) {
    const x = hash2D(i, 31, seed) * size;
    const y = hash2D(i, 32, seed) * size;
    const sz = 2 + hash2D(i, 33, seed) * 4;
    const v = hash2D(i, 34, seed);
    const hv = Math.floor(114 + v * 28);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.35)`;
    hCtx.fillRect(x, y, sz, sz);

    const rv = Math.floor(184 + v * 44);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.26)`;
    rCtx.fillRect(x, y, sz, sz);
  }

  // Precision factory weld seams with raised bead relief in normal map
  for (const seamY of [size * 0.25, size * 0.75]) {
    cCtx.fillStyle = 'rgba(12,16,24,0.16)';
    cCtx.fillRect(0, seamY, size, 2);
    cCtx.fillStyle = 'rgba(255,255,255,0.09)';
    cCtx.fillRect(0, seamY + 2, size, 1.5);
    hCtx.fillStyle = 'rgb(184,184,184)';
    hCtx.fillRect(0, seamY - 1, size, 3);
    rCtx.fillStyle = 'rgb(226,226,226)';
    rCtx.fillRect(0, seamY - 1, size, 3);
  }

  // Industrial handling micro-scratches & satin brushed-steel primer chips
  for (let i = 0; i < 520; i++) {
    const x = hash2D(i, 2, seed) * size;
    const y = hash2D(i, 3, seed) * size;
    const w = 6 + hash2D(i, 4, seed) * 28;
    const h = 1 + hash2D(i, 5, seed) * 1.8;
    const isChip = hash2D(i, 6, seed) > 0.78;

    if (isChip) {
      cCtx.fillStyle = 'rgba(205,214,224,0.32)';
      cCtx.fillRect(x, y, w * 0.62, h);
      rCtx.fillStyle = 'rgba(122,122,122,0.72)';
      rCtx.fillRect(x, y, w * 0.62, h);
      mCtx.fillStyle = 'rgba(215,215,215,0.85)';
      mCtx.fillRect(x, y, w * 0.62, h);
      hCtx.fillStyle = 'rgb(88,88,88)';
      hCtx.fillRect(x, y, w * 0.62, h);
    } else {
      cCtx.fillStyle = 'rgba(14,16,20,0.06)';
      cCtx.fillRect(x, y, w, h);
      rCtx.fillStyle = 'rgba(228,228,228,0.34)';
      rCtx.fillRect(x, y, w, h);
    }
  }

  // Subtle metallic edge-wear along flange boundaries (brushed steel, never mirror chrome)
  for (let i = 0; i < 180; i++) {
    const x = hash2D(i, 21, seed) * size;
    const bw = 4 + hash2D(i, 22, seed) * 16;
    const bh = 3 + hash2D(i, 23, seed) * 7;
    const onTop = i % 2 === 0;
    const ey = onTop ? 0 : size - bh;

    cCtx.fillStyle = 'rgba(202,212,222,0.38)';
    cCtx.fillRect(x, ey, bw, bh);
    mCtx.fillStyle = 'rgb(210,210,210)';
    mCtx.fillRect(x, ey, bw, bh);
    rCtx.fillStyle = 'rgb(124,124,124)';
    rCtx.fillRect(x, ey, bw, bh);
    hCtx.fillStyle = 'rgb(96,96,96)';
    hCtx.fillRect(x, ey, bw, bh);
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(cCanvas), true, anisotropy, 1, 1),
    normalMap: heightCanvasToNormalTexture(hCanvas, 1.75, anisotropy, 1, 1),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rCanvas), false, anisotropy, 1, 1),
    metalnessMap: configureTexture(new THREE.CanvasTexture(mCanvas), false, anisotropy, 1, 1),
  };
}

/**
 * Rich deep gunmetal-slate machined structural steel for gusset plates, bearings, and girders.
 */
export function createGraphiteSteelMaps(anisotropy: number): PBRMapSet {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  const hCanvas = document.createElement('canvas');
  cCanvas.width = rCanvas.width = hCanvas.width = size;
  cCanvas.height = rCanvas.height = hCanvas.height = size;

  const cCtx = cCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const hCtx = hCanvas.getContext('2d')!;

  cCtx.fillStyle = '#252f3a';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(76,76,76)';
  rCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, size, size);

  // Fine cross-brushed CNC machined steel sheen
  for (let i = 0; i < 1200; i++) {
    const x = hash2D(i, 11, 7) * size;
    const y = hash2D(i, 12, 7) * size;
    const len = 14 + hash2D(i, 13, 7) * 68;
    const tone = Math.floor(34 + hash2D(i, 14, 7) * 52);
    cCtx.fillStyle = `rgba(${tone},${tone + 9},${tone + 18},0.36)`;
    cCtx.fillRect(x, y, len, 1.8);

    const rv = Math.floor(46 + hash2D(i, 15, 7) * 58);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.48)`;
    rCtx.fillRect(x, y, len, 2);

    const hv = Math.floor(104 + hash2D(i, 16, 7) * 48);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.55)`;
    hCtx.fillRect(x, y, len, 1.8);
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(cCanvas), true, anisotropy, 2, 2),
    normalMap: heightCanvasToNormalTexture(hCanvas, 1.85, anisotropy, 2, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rCanvas), false, anisotropy, 2, 2),
  };
}

/**
 * High-resolution 1024x1024 sunlit architectural board-formed reinforced concrete
 * with plank wood-grain impressions, crisp chamfered lift seams, tie-rod cones, and mineral runoff staining.
 */
export function createConcreteMaps(anisotropy: number): PBRMapSet {
  const size = 1024;
  const cCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  const hCanvas = document.createElement('canvas');
  cCanvas.width = rCanvas.width = hCanvas.width = size;
  cCanvas.height = rCanvas.height = hCanvas.height = size;

  const cCtx = cCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const hCtx = hCanvas.getContext('2d')!;

  cCtx.fillStyle = '#b4ab9c';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(214,214,214)';
  rCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, size, size);

  // Fine mineral aggregate speckles & warm sunlit limestone clouding
  for (let i = 0; i < 5200; i++) {
    const x = hash2D(i, 1, 21) * size;
    const y = hash2D(i, 2, 21) * size;
    const rad = 1.2 + hash2D(i, 3, 21) * 13;
    const v = hash2D(i, 4, 21);
    cCtx.fillStyle = v > 0.5 ? 'rgba(218,210,194,0.16)' : 'rgba(84,76,66,0.16)';
    cCtx.beginPath();
    cCtx.arc(x, y, rad, 0, Math.PI * 2);
    cCtx.fill();

    const rv = Math.floor(178 + v * 68);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.24)`;
    rCtx.fillRect(x, y, rad, rad);

    const hv = Math.floor(96 + v * 64);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.36)`;
    hCtx.fillRect(x, y, rad * 0.6, rad * 0.6);
  }

  // Horizontal board-formed concrete lift panels (8 planks with subtle wood-grain imprint)
  const plankCount = 8;
  const plankH = size / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const y = p * plankH;
    const shift = p % 2 === 0 ? 'rgba(255,248,236,0.065)' : 'rgba(72,64,54,0.065)';
    cCtx.fillStyle = shift;
    cCtx.fillRect(0, y, size, plankH);

    // Subtle wooden plank grain streaks imprinted in concrete
    for (let g = 0; g < 18; g++) {
      const gy = y + (g / 18) * plankH;
      const gv = hash2D(p, g, 29);
      cCtx.fillStyle = gv > 0.5 ? 'rgba(255,252,244,0.04)' : 'rgba(62,56,48,0.045)';
      cCtx.fillRect(0, gy, size, 2.5);
      hCtx.fillStyle = gv > 0.5 ? 'rgba(148,148,148,0.38)' : 'rgba(108,108,108,0.38)';
      hCtx.fillRect(0, gy, size, 2.5);
    }

    // Crisp recessed chamfered formwork seam
    cCtx.fillStyle = 'rgba(58,52,44,0.56)';
    cCtx.fillRect(0, y, size, 4);
    cCtx.fillStyle = 'rgba(244,238,226,0.30)';
    cCtx.fillRect(0, y + 4, size, 2.5);
    hCtx.fillStyle = 'rgb(30,30,30)';
    hCtx.fillRect(0, y, size, 5);

    // Vertical formwork joints
    const vx = ((p % 2) * 0.5 + 0.25) * size;
    cCtx.fillStyle = 'rgba(60,54,46,0.36)';
    cCtx.fillRect(vx, y, 3, plankH);
    hCtx.fillStyle = 'rgb(56,56,56)';
    hCtx.fillRect(vx, y, 3, plankH);

    // Recessed conical tie-rod holes (2 per plank)
    for (let k = 0; k < 2; k++) {
      const tx = k * (size / 2) + size * 0.25;
      const ty = y + plankH * 0.5;
      cCtx.fillStyle = 'rgba(46,41,36,0.72)';
      cCtx.beginPath();
      cCtx.arc(tx, ty, 7.5, 0, Math.PI * 2);
      cCtx.fill();

      // Subtle vertical rain/mineral drip streak below each tie hole
      const dripGrad = cCtx.createLinearGradient(tx, ty, tx, ty + 52);
      dripGrad.addColorStop(0, 'rgba(68,58,46,0.24)');
      dripGrad.addColorStop(1, 'rgba(68,58,46,0)');
      cCtx.fillStyle = dripGrad;
      cCtx.fillRect(tx - 4.5, ty + 4, 9, 48);

      hCtx.fillStyle = 'rgb(16,16,16)';
      hCtx.beginPath();
      hCtx.arc(tx, ty, 8.5, 0, Math.PI * 2);
      hCtx.fill();
    }
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(cCanvas), true, anisotropy, 2, 2),
    normalMap: heightCanvasToNormalTexture(hCanvas, 2.45, anisotropy, 2, 2),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rCanvas), false, anisotropy, 2, 2),
  };
}

/**
 * Dedicated 512x512 precast industrial test-ballast concrete block texture
 * with beveled mold frame, gritty aggregate normal map, and crisp "10 t" engineering weight stamp.
 */
export function createBallastBlockMaps(anisotropy: number): PBRMapSet {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  const hCanvas = document.createElement('canvas');
  cCanvas.width = rCanvas.width = hCanvas.width = size;
  cCanvas.height = rCanvas.height = hCanvas.height = size;

  const cCtx = cCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const hCtx = hCanvas.getContext('2d')!;

  // Warm shaded precast concrete tone (stays rich & textured under bright ACES sunlight)
  cCtx.fillStyle = '#a39a8c';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(218,218,218)';
  rCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, size, size);

  // Coarse & fine precast stone aggregate grain + subtle weathering
  for (let i = 0; i < 3600; i++) {
    const x = hash2D(i, 1, 91) * size;
    const y = hash2D(i, 2, 91) * size;
    const sz = 1.4 + hash2D(i, 3, 91) * 5.2;
    const v = hash2D(i, 4, 91);
    cCtx.fillStyle = v > 0.52 ? 'rgba(210,202,188,0.22)' : 'rgba(66,60,52,0.24)';
    cCtx.fillRect(x, y, sz, sz);

    const hv = Math.floor(86 + v * 84);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, sz, sz);
  }

  // Seamless horizontal precast concrete mold form grooves
  for (const gy of [size * 0.25, size * 0.5, size * 0.75]) {
    cCtx.fillStyle = 'rgba(54,48,42,0.42)';
    cCtx.fillRect(0, gy, size, 4);
    cCtx.fillStyle = 'rgba(224,218,206,0.24)';
    cCtx.fillRect(0, gy + 4, size, 2);
    hCtx.fillStyle = 'rgb(44,44,44)';
    hCtx.fillRect(0, gy, size, 5);
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(cCanvas), true, anisotropy, 1, 1),
    normalMap: heightCanvasToNormalTexture(hCanvas, 2.5, anisotropy, 1, 1),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rCanvas), false, anisotropy, 1, 1),
  };
}

/**
 * High-resolution 1024x1024 granular asphalt roadway deck with high-contrast basalt/quartz aggregate,
 * glossy bitumen crack seals, dual tire-wear tracks, vivid golden-yellow centerline & bright shoulder lines.
 */
export function createAsphaltDeckMaps(anisotropy: number): PBRMapSet {
  const size = 1024;
  const cCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  const hCanvas = document.createElement('canvas');
  cCanvas.width = rCanvas.width = hCanvas.width = size;
  cCanvas.height = rCanvas.height = hCanvas.height = size;

  const cCtx = cCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const hCtx = hCanvas.getContext('2d')!;

  cCtx.fillStyle = '#293038';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(218,218,218)';
  rCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(128,128,128)';
  hCtx.fillRect(0, 0, size, size);

  // Crushed mineral stone aggregate speckles (16,500 crisp grains with occasional quartz glints)
  for (let i = 0; i < 16500; i++) {
    const x = hash2D(i, 1, 33) * size;
    const y = hash2D(i, 2, 33) * size;
    const sz = 1.1 + hash2D(i, 3, 33) * 3.1;
    const v = hash2D(i, 4, 33);
    const isQuartz = v > 0.94;
    const shade = isQuartz ? Math.floor(115 + (v - 0.94) * 650) : Math.floor(26 + v * 58);
    cCtx.fillStyle = `rgb(${shade},${shade + 3},${shade + 7})`;
    cCtx.fillRect(x, y, sz, sz);

    const hv = Math.floor(64 + v * 128);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, sz, sz);
  }

  // Subtle curb-side grit & drainage darkening
  const edgeTop = cCtx.createLinearGradient(0, 0, 0, 92);
  edgeTop.addColorStop(0, 'rgba(14,17,22,0.42)');
  edgeTop.addColorStop(1, 'rgba(14,17,22,0)');
  cCtx.fillStyle = edgeTop;
  cCtx.fillRect(0, 0, size, 92);

  const edgeBot = cCtx.createLinearGradient(0, size - 92, 0, size);
  edgeBot.addColorStop(0, 'rgba(14,17,22,0)');
  edgeBot.addColorStop(1, 'rgba(14,17,22,0.42)');
  cCtx.fillStyle = edgeBot;
  cCtx.fillRect(0, size - 92, size, 92);

  // Dual polished wheel tracks per lane
  const trackYs = [size * 0.27, size * 0.41, size * 0.59, size * 0.73];
  for (const ty of trackYs) {
    const grad = cCtx.createLinearGradient(0, ty - 42, 0, ty + 42);
    grad.addColorStop(0, 'rgba(14,17,22,0)');
    grad.addColorStop(0.5, 'rgba(14,17,22,0.32)');
    grad.addColorStop(1, 'rgba(14,17,22,0)');
    cCtx.fillStyle = grad;
    cCtx.fillRect(0, ty - 42, size, 84);

    rCtx.fillStyle = 'rgba(144,144,144,0.46)';
    rCtx.fillRect(0, ty - 26, size, 52);
  }

  // Glossy bitumen tar crack repair lines
  cCtx.strokeStyle = 'rgba(15,18,22,0.62)';
  cCtx.lineWidth = 3;
  rCtx.strokeStyle = 'rgb(76,76,76)';
  rCtx.lineWidth = 4;
  for (let c = 0; c < 3; c++) {
    const startX = 140 + c * 310;
    const startY = 180 + (c % 2) * 440;
    cCtx.beginPath();
    rCtx.beginPath();
    cCtx.moveTo(startX, startY);
    rCtx.moveTo(startX, startY);
    for (let seg = 1; seg <= 6; seg++) {
      const nx = startX + seg * 22;
      const ny = startY + (hash2D(c, seg, 77) - 0.5) * 48;
      cCtx.lineTo(nx, ny);
      rCtx.lineTo(nx, ny);
    }
    cCtx.stroke();
    rCtx.stroke();
  }

  // Crisp bright thermoplastic white shoulder stripes
  cCtx.fillStyle = '#f5f8fb';
  cCtx.fillRect(0, size * 0.085, size, 19);
  cCtx.fillRect(0, size * 0.915 - 19, size, 19);

  // Vivid industrial safety-yellow dashed highway centerline
  cCtx.fillStyle = '#ffc300';
  const dashLen = 176;
  const gapLen = 80;
  for (let x = 28; x < size; x += dashLen + gapLen) {
    cCtx.fillRect(x, size * 0.5 - 9.5, Math.min(dashLen, size - x), 19);
  }

  rCtx.fillStyle = 'rgb(132,132,132)';
  rCtx.fillRect(0, size * 0.085, size, 19);
  rCtx.fillRect(0, size * 0.915 - 19, size, 19);
  rCtx.fillRect(0, size * 0.5 - 9.5, size, 19);

  return {
    map: configureTexture(new THREE.CanvasTexture(cCanvas), true, anisotropy, 1, 1),
    normalMap: heightCanvasToNormalTexture(hCanvas, 2.25, anisotropy, 1, 1),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rCanvas), false, anisotropy, 1, 1),
  };
}

/**
 * Vivid golden machinery yellow (#FFB703) with razor-sharp 45° jet-black hazard stripes.
 */
export function createHazardStripeMaps(anisotropy: number): PBRMapSet {
  const size = 256;
  const cCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  const hCanvas = document.createElement('canvas');
  cCanvas.width = rCanvas.width = hCanvas.width = size;
  cCanvas.height = rCanvas.height = hCanvas.height = size;

  const cCtx = cCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const hCtx = hCanvas.getContext('2d')!;

  cCtx.fillStyle = '#ffb703';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(86,86,86)';
  rCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(134,134,134)';
  hCtx.fillRect(0, 0, size, size);

  cCtx.fillStyle = '#14181e';
  hCtx.fillStyle = 'rgb(120,120,120)';
  const stripeW = 32;
  for (let i = -size; i < size * 2; i += stripeW * 2) {
    cCtx.beginPath();
    cCtx.moveTo(i, 0);
    cCtx.lineTo(i + stripeW, 0);
    cCtx.lineTo(i + stripeW - size, size);
    cCtx.lineTo(i - size, size);
    cCtx.closePath();
    cCtx.fill();

    hCtx.beginPath();
    hCtx.moveTo(i, 0);
    hCtx.lineTo(i + stripeW, 0);
    hCtx.lineTo(i + stripeW - size, size);
    hCtx.lineTo(i - size, size);
    hCtx.closePath();
    hCtx.fill();
  }

  for (let i = 0; i < 320; i++) {
    const x = hash2D(i, 1, 44) * size;
    const y = hash2D(i, 2, 44) * size;
    cCtx.fillStyle = 'rgba(255,255,255,0.09)';
    cCtx.fillRect(x, y, 5, 2);
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(cCanvas), true, anisotropy, 2, 1),
    normalMap: heightCanvasToNormalTexture(hCanvas, 1.25, anisotropy, 2, 1),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rCanvas), false, anisotropy, 2, 1),
  };
}

/**
 * Richly textured sunlit alpine meadow & warm stratified canyon rock PBR texture + crisp normalMap.
 * Designed to multiply cleanly with terrain vertex colors for lush greens & warm sandstone cliffs.
 */
export function createTerrainMaps(anisotropy: number): PBRMapSet {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  const hCanvas = document.createElement('canvas');
  cCanvas.width = rCanvas.width = hCanvas.width = size;
  cCanvas.height = rCanvas.height = hCanvas.height = size;

  const cCtx = cCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const hCtx = hCanvas.getContext('2d')!;

  // Bright neutral-fresh meadow base so lush vertex greens stay vibrant & joyful
  cCtx.fillStyle = '#e2ecd4';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(218,218,218)';
  rCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = 'rgb(118,118,118)';
  hCtx.fillRect(0, 0, size, size);

  // Soft sunlit clover & mossy turf mottling (no dry brown dirt bands)
  for (let i = 0; i < 480; i++) {
    const x = hash2D(i, 1, 88) * size;
    const y = hash2D(i, 2, 88) * size;
    const rx = 10 + hash2D(i, 3, 88) * 34;
    const ry = 8 + hash2D(i, 4, 88) * 26;
    const v = hash2D(i, 5, 88);
    if (v < 0.35) {
      cCtx.fillStyle = 'rgba(138,196,112,0.22)';
    } else if (v < 0.72) {
      cCtx.fillStyle = 'rgba(176,222,126,0.20)';
    } else {
      cCtx.fillStyle = 'rgba(104,162,92,0.18)';
    }
    cCtx.beginPath();
    cCtx.ellipse(x, y, rx, ry, hash2D(i, 6, 88) * Math.PI, 0, Math.PI * 2);
    cCtx.fill();

    const hv = Math.floor(96 + v * 64);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.28)`;
    hCtx.beginPath();
    hCtx.ellipse(x, y, rx * 0.85, ry * 0.85, 0, 0, Math.PI * 2);
    hCtx.fill();
  }

  // Crisp woven meadow grass blade micro-texture (diffuse + height + roughness)
  cCtx.lineCap = 'round';
  hCtx.lineCap = 'round';
  for (let i = 0; i < 6200; i++) {
    const x = hash2D(i, 1, 55) * size;
    const y = hash2D(i, 2, 55) * size;
    const len = 4 + hash2D(i, 3, 55) * 11;
    const angle = -Math.PI * 0.5 + (hash2D(i, 4, 55) - 0.5) * 1.45;
    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * len;
    const v = hash2D(i, 5, 55);

    if (v < 0.34) {
      cCtx.strokeStyle = 'rgba(92,154,78,0.34)';
    } else if (v < 0.72) {
      cCtx.strokeStyle = 'rgba(164,218,118,0.36)';
    } else {
      cCtx.strokeStyle = 'rgba(222,244,164,0.32)';
    }
    cCtx.lineWidth = 1.1 + hash2D(i, 6, 55) * 1.3;
    cCtx.beginPath();
    cCtx.moveTo(x, y);
    cCtx.lineTo(x + dx, y + dy);
    cCtx.stroke();

    const hv = Math.floor(136 + v * 108);
    hCtx.strokeStyle = `rgba(${hv},${hv},${hv},0.48)`;
    hCtx.lineWidth = 1.3;
    hCtx.beginPath();
    hCtx.moveTo(x, y);
    hCtx.lineTo(x + dx, y + dy);
    hCtx.stroke();

    const rv = Math.floor(178 + (1 - v) * 62);
    rCtx.fillStyle = `rgba(${rv},${rv},${rv},0.22)`;
    rCtx.fillRect(x, y, 2, 2);
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(cCanvas), true, anisotropy, 15, 15),
    normalMap: heightCanvasToNormalTexture(hCanvas, 2.7, anisotropy, 15, 15),
    roughnessMap: configureTexture(new THREE.CanvasTexture(rCanvas), false, anisotropy, 15, 15),
  };
}

/**
 * Seamless multi-octave RGB alpine river normal map with crisp capillary wavelets & current streaks.
 */
export function createWaterNormalMap(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const hCanvas = document.createElement('canvas');
  hCanvas.width = hCanvas.height = size;
  const ctx = hCanvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const wave =
        Math.sin(u * 4 + v * 2) * 0.30 +
        Math.sin(u * 9 - v * 5 + 1.2) * 0.24 +
        Math.cos(u * 3 + v * 11) * 0.22 +
        Math.sin(u * 15 + v * 13) * 0.15 +
        Math.cos(u * 22 - v * 10) * 0.09;
      const val = Math.max(0, Math.min(255, Math.floor(128 + wave * 114)));
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return heightCanvasToNormalTexture(hCanvas, 3.2, anisotropy, 13, 24);
}

/**
 * Crisp overhead bridge portal clearance signage texture ("ALT. MÁX. 4.8 m").
 */
export function createPortalSignTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ffb703';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#14181e';
  for (let i = -h; i < w + h; i += 44) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 22, 0);
    ctx.lineTo(i + 22 - h, h);
    ctx.lineTo(i - h, h);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(108, 16, w - 216, h - 32);
  ctx.strokeStyle = '#18222d';
  ctx.lineWidth = 6;
  ctx.strokeRect(112, 20, w - 224, h - 40);

  ctx.fillStyle = '#141c24';
  ctx.font = 'bold 42px Barlow, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ALT. MÁX. 4.8 m', w / 2, h / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft elliptical radial contact shadow texture for grounding vehicles on the deck.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.48);
  grad.addColorStop(0, 'rgba(10,14,20,0.74)');
  grad.addColorStop(0.55, 'rgba(10,14,20,0.38)');
  grad.addColorStop(1, 'rgba(10,14,20,0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft circular radial puff sprite for subtle structural rupture dust/sparks & water splash foam.
 */
export function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.72)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Architectural riveted steel bridge nameplate texture ("PUENTE WARREN · LUZ 48 m").
 */
export function createBridgeNameplateTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 96;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1c2630';
  ctx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y += 2) {
    ctx.fillStyle = y % 4 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(0, y, w, 1);
  }

  ctx.strokeStyle = '#f2be42';
  ctx.lineWidth = 4.5;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  ctx.fillStyle = '#e6b032';
  for (const rx of [20, w - 20]) {
    for (const ry of [20, h - 20]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = '#fff5db';
  ctx.font = 'bold 31px Barlow, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PUENTE WARREN  ·  LUZ 48 m', w / 2, h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}
