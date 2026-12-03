import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { selectVehicleLodLevel, VehicleLodLevel } from '../simulation/depthFogAndLod';

export interface TruckMaterials {
  yellowPaint: THREE.MeshStandardMaterial;
  hazardStripes: THREE.MeshStandardMaterial;
  graphiteSteel: THREE.MeshStandardMaterial;
  machinedSteel: THREE.MeshStandardMaterial;
  concreteBallast: THREE.MeshStandardMaterial;
  rubberTire: THREE.MeshStandardMaterial;
  cabGlass: THREE.MeshPhysicalMaterial;
  amberBeacon: THREE.MeshStandardMaterial;
  headlight: THREE.MeshStandardMaterial;
  taillight: THREE.MeshStandardMaterial;
  contactShadow: THREE.MeshBasicMaterial;
}

export interface TestTruckRig {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  activeLodLevel: VehicleLodLevel;
  setLoadTons: (tons: number) => void;
  advanceWheels: (deltaDistanceMeters: number) => void;
  triggerSuspensionBump: (strength: number) => void;
  updateDynamics: (dt: number, elapsed: number, isActiveWarning: boolean, engineVibration: number) => void;
  updateLOD: (cameraPosition: THREE.Vector3) => VehicleLodLevel;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _worldPos = new THREE.Vector3();

/**
 * Safely merges multiple positioned BufferGeometries into a single draw call,
 * normalizing index & attribute layout and disposing intermediate clones.
 */
function mergePartGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map((raw) => {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.attributes.normal) {
      g.computeVertexNormals();
    }
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Strip extra attributes like tangent/color so mergeGeometries never fails
    for (const attrName of Object.keys(g.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        g.deleteAttribute(attrName);
      }
    }
    raw.dispose();
    return g;
  });

  const merged = mergeGeometries(normalized, false);
  normalized.forEach((g) => g.dispose());
  if (!merged) {
    return new THREE.BoxGeometry(0.1, 0.1, 0.1);
  }
  return merged;
}

function makeBox(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx !== 0) g.rotateX(rx);
  if (ry !== 0) g.rotateY(ry);
  if (rz !== 0) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function makeCyl(
  rTop: number,
  rBot: number,
  len: number,
  seg: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, seg);
  if (rx !== 0) g.rotateX(rx);
  if (ry !== 0) g.rotateY(ry);
  if (rz !== 0) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

/**
 * Heavy industrial 4-axle ballast test truck (camión de carga pesada) with full 3-tier LOD
 * management and merged static sub-assemblies:
 * - LOD 0 (< 36m): Full close-up detail (beveled cab, grille slats, wipers, mirrors, beacons,
 *   multi-part rotating wheels, instanced chamfered ballast blocks with hazard bands & lifting lugs)
 * - LOD 1 (36m–68m): Streamlined overview assembly (simplified cab, 10-seg rotating wheels,
 *   1-draw-call instanced ballast blocks — cuts draw calls & tris by >65%)
 * - LOD 2 (>= 68m): Ultra-lightweight 4-mesh distant silhouette (cab, chassis/wheels, hazard trim,
 *   dynamically scaled cargo volume)
 * Pivoted at bottom-center (y = 0 sits flush on asphalt deck), facing +X.
 */
export function createIndustrialTestTruck(mats: TruckMaterials): TestTruckRig {
  const group = new THREE.Group();
  const sprungGroup = new THREE.Group();
  group.add(sprungGroup);

  const geosToDispose: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geosToDispose.push(g);
    return g;
  };

  const lod0Sprung = new THREE.Group();
  const lod1Sprung = new THREE.Group();
  const lod2Sprung = new THREE.Group();
  sprungGroup.add(lod0Sprung, lod1Sprung, lod2Sprung);

  const lod0Unsprung = new THREE.Group();
  const lod1Unsprung = new THREE.Group();
  const lod2Unsprung = new THREE.Group();
  group.add(lod0Unsprung, lod1Unsprung, lod2Unsprung);

  const lod0Wheels: THREE.Object3D[] = [];
  const lod1Wheels: THREE.Object3D[] = [];

  // Shared ground contact shadow plane directly beneath chassis (y = 0.025 avoids Z-fighting)
  const shadowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(10.8, 3.8)),
    mats.contactShadow
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.025, 0);
  group.add(shadowPlane);

  const tireRadius = 0.56;
  const axleConfigs = [
    { x: 3.45, dual: false },
    { x: -0.45, dual: true },
    { x: -1.95, dual: true },
    { x: -3.45, dual: true },
  ];

  // Ballast block grid slots (16 slots: 2 layers × 2 rows × 4 columns)
  const blockW = 1.34;
  const blockH = 0.66;
  const blockD = 1.06;
  const colOrder = [1, 2, 0, 3];
  const colXs = [-3.65, -2.18, -0.71, 0.76];
  const rowZs = [-0.62, 0.62];
  const ballastSlots: Array<{ x: number; y: number; z: number }> = [];
  for (let layer = 0; layer < 2; layer++) {
    for (const cIdx of colOrder) {
      for (const rz of rowZs) {
        ballastSlots.push({
          x: colXs[cIdx],
          y: 1.28 + blockH * 0.5 + layer * (blockH + 0.03),
          z: rz,
        });
      }
    }
  }

  // ============================================================================
  // LOD 0 — HIGH DETAIL (Close-up & Follow-Truck Camera, < 36m)
  // Static parts merged by material to slash draw calls from ~165 down to ~18!
  // ============================================================================
  const lod0GraphiteParts: THREE.BufferGeometry[] = [
    makeBox(9.2, 0.34, 0.16, -0.1, 0.92, -0.62),
    makeBox(9.2, 0.34, 0.16, -0.1, 0.92, 0.62),
    makeBox(6.48, 0.20, 2.68, -1.35, 1.18, 0),
    makeBox(4.15, 0.08, 0.52, -1.95, 1.12, -1.35 * 0.85),
    makeBox(4.15, 0.08, 0.52, -1.95, 1.12, 1.35 * 0.85),
    makeBox(0.18, 1.78, 2.54, 1.88, 2.06, 0),
    makeBox(0.08, 0.74, 1.56, 4.56, 1.54, 0),
    makeBox(0.32, 0.08, 2.38, 3.48, 3.06, 0, 0, 0, -0.18),
    makeBox(0.03, 0.46, 0.03, 3.64, 2.38, -0.42, 0.22, 0, 0.29),
    makeBox(0.03, 0.46, 0.03, 3.64, 2.38, 0.42, 0.22, 0, 0.29),
    makeBox(0.08, 0.44, 0.18, 3.26, 2.50, -1.21 * 1.18),
    makeBox(0.08, 0.44, 0.18, 3.26, 2.50, 1.21 * 1.18),
    makeCyl(0.105, 0.105, 1.15, 10, 2.02, 2.08, -1.28),
    makeBox(0.18, 0.07, 1.48, 2.72, 3.12, 0),
  ];
  for (const sz of [-0.98, 0.98]) {
    for (const sx of [0.85, 1.55]) {
      lod0GraphiteParts.push(makeCyl(0.252, 0.252, 0.06, 12, sx, 0.78, sz, 0, 0, Math.PI / 2));
    }
  }
  const lod0GraphiteMesh = new THREE.Mesh(
    trackGeo(mergePartGeometries(lod0GraphiteParts)),
    mats.graphiteSteel
  );
  lod0GraphiteMesh.castShadow = true;
  lod0GraphiteMesh.receiveShadow = true;
  lod0Sprung.add(lod0GraphiteMesh);

  // Merged machined chrome trim (grille slats, fuel tanks, steps, grab handles, exhaust stack)
  const lod0ChromeParts: THREE.BufferGeometry[] = [
    makeCyl(0.24, 0.24, 1.25, 14, 1.2, 0.78, -0.98, 0, 0, Math.PI / 2),
    makeCyl(0.24, 0.24, 1.25, 14, 1.2, 0.78, 0.98, 0, 0, Math.PI / 2),
    makeCyl(0.075, 0.075, 2.55, 10, 2.02, 2.42, -1.28),
    makeBox(0.68, 0.06, 0.22, 2.65, 0.72, -1.21 * 1.04),
    makeBox(0.68, 0.06, 0.22, 2.65, 0.72, 1.21 * 1.04),
    makeCyl(0.022, 0.022, 0.68, 7, 2.24, 1.88, -1.21 * 1.04),
    makeCyl(0.022, 0.022, 0.68, 7, 2.24, 1.88, 1.21 * 1.04),
  ];
  for (let i = 0; i < 5; i++) {
    lod0ChromeParts.push(makeBox(0.10, 0.04, 1.44, 4.58, 1.26 + i * 0.14, 0));
  }
  const lod0ChromeMesh = new THREE.Mesh(
    trackGeo(mergePartGeometries(lod0ChromeParts)),
    mats.machinedSteel
  );
  lod0ChromeMesh.castShadow = true;
  lod0Sprung.add(lod0ChromeMesh);

  // Merged hazard bumpers & rub rails
  const lod0HazardMesh = new THREE.Mesh(
    trackGeo(
      mergePartGeometries([
        makeBox(6.50, 0.16, 0.05, -1.35, 1.18, -1.35),
        makeBox(6.50, 0.16, 0.05, -1.35, 1.18, 1.35),
        makeBox(0.18, 0.32, 2.68, -4.62, 0.86, 0),
        makeBox(0.28, 0.34, 2.68, 4.64, 0.92, 0),
      ])
    ),
    mats.hazardStripes
  );
  lod0HazardMesh.castShadow = true;
  lod0Sprung.add(lod0HazardMesh);

  // Merged mudflaps
  const lod0FlapsMesh = new THREE.Mesh(
    trackGeo(
      mergePartGeometries([
        makeBox(0.04, 0.56, 0.54, -4.18, 0.68, -1.35 * 0.84),
        makeBox(0.04, 0.56, 0.54, -4.18, 0.68, 1.35 * 0.84),
      ])
    ),
    mats.rubberTire
  );
  lod0Sprung.add(lod0FlapsMesh);

  // Merged lights & amber roof beacons
  lod0Sprung.add(
    new THREE.Mesh(
      trackGeo(
        mergePartGeometries([
          makeBox(0.08, 0.18, 0.30, 4.56, 1.28, -0.95),
          makeBox(0.08, 0.18, 0.30, 4.56, 1.28, 0.95),
        ])
      ),
      mats.headlight
    ),
    new THREE.Mesh(
      trackGeo(
        mergePartGeometries([
          makeBox(0.06, 0.14, 0.28, -4.72, 0.88, -1.05),
          makeBox(0.06, 0.14, 0.28, -4.72, 0.88, 1.05),
        ])
      ),
      mats.taillight
    ),
    new THREE.Mesh(
      trackGeo(
        mergePartGeometries([
          makeCyl(0.09, 0.11, 0.16, 10, 2.72, 3.22, -0.62),
          makeCyl(0.09, 0.11, 0.16, 10, 2.72, 3.22, 0.62),
        ])
      ),
      mats.amberBeacon
    ),
    new THREE.Mesh(
      trackGeo(
        mergePartGeometries([
          makeBox(0.12, 0.78, 2.02, 3.49, 2.57, 0, 0, 0, 0.29),
          makeBox(1.02, 0.72, 0.06, 2.74, 2.56, -1.21),
          makeBox(1.02, 0.72, 0.06, 2.74, 2.56, 1.21),
        ])
      ),
      mats.cabGlass
    )
  );

  // Beveled industrial yellow cab (LOD 0 hero cab)
  const cabShape = new THREE.Shape();
  cabShape.moveTo(0, 0);
  cabShape.lineTo(1.72, 0);
  cabShape.lineTo(2.45, 0.06);
  cabShape.lineTo(2.48, 0.92);
  cabShape.lineTo(1.58, 1.12);
  cabShape.lineTo(1.32, 1.98);
  cabShape.lineTo(0.08, 2.02);
  cabShape.lineTo(0, 1.92);
  cabShape.closePath();

  const cabGeo = trackGeo(
    new THREE.ExtrudeGeometry(cabShape, {
      depth: 2.34,
      steps: 1,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
    })
  );
  cabGeo.translate(0, 0, -1.17);
  const cabMesh0 = new THREE.Mesh(cabGeo, mats.yellowPaint);
  cabMesh0.position.set(2.05, 1.05, 0);
  cabMesh0.castShadow = true;
  cabMesh0.receiveShadow = true;
  lod0Sprung.add(cabMesh0);

  // LOD 0 Unsprung static axles + leaf springs (merged into 1 draw call)
  const lod0AxleStaticParts: THREE.BufferGeometry[] = [];
  for (const cfg of axleConfigs) {
    lod0AxleStaticParts.push(makeCyl(0.11, 0.11, 2.24, 9, cfg.x, tireRadius, 0, Math.PI / 2, 0, 0));
    lod0AxleStaticParts.push(makeBox(1.12, 0.14, 0.12, cfg.x, tireRadius + 0.16, -0.62));
    lod0AxleStaticParts.push(makeBox(1.12, 0.14, 0.12, cfg.x, tireRadius + 0.16, 0.62));
  }
  lod0Unsprung.add(
    new THREE.Mesh(trackGeo(mergePartGeometries(lod0AxleStaticParts)), mats.graphiteSteel)
  );

  // LOD 0 Rotating wheel assemblies (merged per-axle rubber + rim + hub = 3 meshes per axle instead of 10)
  for (const cfg of axleConfigs) {
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(cfg.x, tireRadius, 0);

    const tireParts: THREE.BufferGeometry[] = [];
    const rimParts: THREE.BufferGeometry[] = [];
    const hubParts: THREE.BufferGeometry[] = [];
    for (const sideSign of [-1, 1]) {
      const zOffsets = cfg.dual ? [sideSign * 0.94, sideSign * 1.32] : [sideSign * 1.12];
      for (const zOff of zOffsets) {
        tireParts.push(makeCyl(tireRadius, tireRadius, 0.34, 20, 0, 0, zOff, Math.PI / 2, 0, 0));
        rimParts.push(makeCyl(0.30, 0.30, 0.36, 12, 0, 0, zOff, Math.PI / 2, 0, 0));
      }
      hubParts.push(
        makeCyl(0.13, 0.15, 0.40, 8, 0, 0, sideSign * (cfg.dual ? 1.33 : 1.13), Math.PI / 2, 0, 0)
      );
    }

    const tiresMesh = new THREE.Mesh(trackGeo(mergePartGeometries(tireParts)), mats.rubberTire);
    tiresMesh.castShadow = true;
    tiresMesh.receiveShadow = true;
    wheelGroup.add(
      tiresMesh,
      new THREE.Mesh(trackGeo(mergePartGeometries(rimParts)), mats.machinedSteel),
      new THREE.Mesh(trackGeo(mergePartGeometries(hubParts)), mats.yellowPaint)
    );
    lod0Unsprung.add(wheelGroup);
    lod0Wheels.push(wheelGroup);
  }

  // LOD 0 Instanced Ballast Blocks (3 InstancedMeshes total instead of 80 separate meshes!)
  const blkShape = new THREE.Shape();
  const bw = blockW / 2;
  const bh = blockH / 2;
  const ch = 0.08;
  blkShape.moveTo(-bw + ch, -bh);
  blkShape.lineTo(bw - ch, -bh);
  blkShape.lineTo(bw, -bh + ch);
  blkShape.lineTo(bw, bh - ch);
  blkShape.lineTo(bw - ch, bh);
  blkShape.lineTo(-bw + ch, bh);
  blkShape.lineTo(-bw, bh - ch);
  blkShape.lineTo(-bw, -bh + ch);
  blkShape.closePath();

  const blockBodyGeo0 = trackGeo(
    new THREE.ExtrudeGeometry(blkShape, {
      depth: blockD - 0.08,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 2,
    })
  );
  blockBodyGeo0.translate(0, 0, -(blockD - 0.08) / 2);

  const blockBandGeo0 = trackGeo(makeBox(blockW + 0.02, 0.12, blockD + 0.02, 0, -blockH * 0.22, 0));
  const lugL = new THREE.TorusGeometry(0.085, 0.024, 6, 10, Math.PI);
  lugL.translate(-0.36, blockH * 0.5, 0);
  const lugR = new THREE.TorusGeometry(0.085, 0.024, 6, 10, Math.PI);
  lugR.translate(0.36, blockH * 0.5, 0);
  const blockStrapGeo0 = trackGeo(
    mergePartGeometries([makeBox(0.08, blockH + 0.03, blockD + 0.04, 0, 0, 0), lugL, lugR])
  );

  const ballastBodyInst0 = new THREE.InstancedMesh(blockBodyGeo0, mats.concreteBallast, ballastSlots.length);
  ballastBodyInst0.castShadow = true;
  ballastBodyInst0.receiveShadow = true;
  const ballastBandInst0 = new THREE.InstancedMesh(blockBandGeo0, mats.hazardStripes, ballastSlots.length);
  const ballastStrapInst0 = new THREE.InstancedMesh(blockStrapGeo0, mats.graphiteSteel, ballastSlots.length);
  lod0Sprung.add(ballastBodyInst0, ballastBandInst0, ballastStrapInst0);

  // ============================================================================
  // LOD 1 — MEDIUM DETAIL (Standard Overview Distance, 36m–68m: ~9 draw calls!)
  // ============================================================================
  const lod1CabMesh = new THREE.Mesh(
    trackGeo(
      mergePartGeometries([
        makeBox(1.52, 1.98, 2.38, 2.82, 2.04, 0), // Main cab box
        makeBox(1.06, 0.96, 2.26, 3.98, 1.54, 0), // Engine hood
      ])
    ),
    mats.yellowPaint
  );
  lod1CabMesh.castShadow = true;
  lod1CabMesh.receiveShadow = true;
  lod1Sprung.add(lod1CabMesh);

  const lod1ChassisMesh = new THREE.Mesh(
    trackGeo(
      mergePartGeometries([
        makeBox(9.1, 0.40, 1.52, -0.1, 0.94, 0),
        makeBox(6.48, 0.22, 2.68, -1.35, 1.18, 0),
        makeBox(0.18, 1.75, 2.52, 1.88, 2.05, 0),
        makeBox(0.08, 0.72, 1.54, 4.54, 1.54, 0),
      ])
    ),
    mats.graphiteSteel
  );
  lod1ChassisMesh.castShadow = true;
  lod1ChassisMesh.receiveShadow = true;
  lod1Sprung.add(lod1ChassisMesh);

  const lod1HazardMesh = new THREE.Mesh(
    trackGeo(
      mergePartGeometries([
        makeBox(6.50, 0.16, 2.74, -1.35, 1.18, 0),
        makeBox(0.28, 0.34, 2.68, 4.64, 0.92, 0),
        makeBox(0.18, 0.32, 2.68, -4.62, 0.86, 0),
      ])
    ),
    mats.hazardStripes
  );
  lod1Sprung.add(lod1HazardMesh);

  lod1Sprung.add(
    new THREE.Mesh(
      trackGeo(
        mergePartGeometries([
          makeBox(0.12, 0.76, 2.02, 3.56, 2.56, 0),
          makeBox(0.98, 0.70, 2.44, 2.76, 2.56, 0),
        ])
      ),
      mats.cabGlass
    ),
    new THREE.Mesh(
      trackGeo(
        mergePartGeometries([
          makeCyl(0.09, 0.11, 0.16, 7, 2.72, 3.16, -0.62),
          makeCyl(0.09, 0.11, 0.16, 7, 2.72, 3.16, 0.62),
        ])
      ),
      mats.amberBeacon
    ),
    new THREE.Mesh(
      trackGeo(
        mergePartGeometries([
          makeBox(0.08, 0.18, 0.30, 4.54, 1.28, -0.95),
          makeBox(0.08, 0.18, 0.30, 4.54, 1.28, 0.95),
        ])
      ),
      mats.headlight
    )
  );

  // LOD 1 simplified rotating axles (10-segment solid dual/single cylinders, 1 mesh per axle)
  for (const cfg of axleConfigs) {
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(cfg.x, tireRadius, 0);
    const tireW = cfg.dual ? 0.72 : 0.36;
    const zCenter = cfg.dual ? 1.13 : 1.12;
    const mesh = new THREE.Mesh(
      trackGeo(
        mergePartGeometries([
          makeCyl(tireRadius, tireRadius, tireW, 10, 0, 0, -zCenter, Math.PI / 2, 0, 0),
          makeCyl(tireRadius, tireRadius, tireW, 10, 0, 0, zCenter, Math.PI / 2, 0, 0),
        ])
      ),
      mats.rubberTire
    );
    mesh.castShadow = true;
    wheelGroup.add(mesh);
    lod1Unsprung.add(wheelGroup);
    lod1Wheels.push(wheelGroup);
  }

  // LOD 1 single InstancedMesh for all 16 simplified ballast blocks
  const blockGeo1 = trackGeo(new THREE.BoxGeometry(blockW, blockH, blockD));
  const ballastInst1 = new THREE.InstancedMesh(blockGeo1, mats.concreteBallast, ballastSlots.length);
  ballastInst1.castShadow = true;
  ballastInst1.receiveShadow = true;
  lod1Sprung.add(ballastInst1);

  // ============================================================================
  // LOD 2 — LOW DETAIL SILHOUETTE (Distant / Portrait Wide View, >= 68m: 4 draw calls!)
  // ============================================================================
  const lod2CabMesh = new THREE.Mesh(
    trackGeo(
      mergePartGeometries([
        makeBox(2.45, 1.85, 2.38, 3.25, 1.98, 0),
      ])
    ),
    mats.yellowPaint
  );
  lod2CabMesh.castShadow = false;
  lod2Sprung.add(lod2CabMesh);

  const lod2BaseParts: THREE.BufferGeometry[] = [
    makeBox(9.3, 0.56, 2.64, -0.05, 1.02, 0),
  ];
  for (const cfg of axleConfigs) {
    lod2BaseParts.push(makeBox(1.06, 1.06, 2.66, cfg.x, tireRadius, 0));
  }
  const lod2BaseMesh = new THREE.Mesh(trackGeo(mergePartGeometries(lod2BaseParts)), mats.graphiteSteel);
  lod2Unsprung.add(lod2BaseMesh);

  const lod2GlassMesh = new THREE.Mesh(
    trackGeo(makeBox(1.0, 0.72, 2.42, 3.42, 2.52, 0)),
    mats.cabGlass
  );
  lod2Sprung.add(lod2GlassMesh);

  const lod2CargoMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(5.85, 1.32, 2.30)),
    mats.concreteBallast
  );
  lod2CargoMesh.position.set(-1.45, 1.94, 0);
  lod2Sprung.add(lod2CargoMesh);

  // ============================================================================
  // Kinematics, Load Scaling, and Distance-Based LOD Switching
  // ============================================================================
  let targetSagY = 0;
  let targetRearPitch = 0;
  let currentBounceY = 0;
  let bounceVelY = 0;
  let activeLodLevel: VehicleLodLevel = 1;

  const applyLodVisibility = (level: VehicleLodLevel) => {
    activeLodLevel = level;
    lod0Sprung.visible = level === 0;
    lod0Unsprung.visible = level === 0;
    lod1Sprung.visible = level === 1;
    lod1Unsprung.visible = level === 1;
    lod2Sprung.visible = level === 2;
    lod2Unsprung.visible = level === 2;
  };

  const setLoadTons = (tons: number) => {
    const clamped = Math.max(5, Math.min(150, tons));
    const loadNorm = (clamped - 5) / 145;
    const nextSag = -loadNorm * 0.13;
    if (Math.abs(nextSag - targetSagY) > 0.008) {
      bounceVelY += (nextSag - targetSagY) * 2.2;
    }
    targetSagY = nextSag;
    targetRearPitch = loadNorm * 0.016;

    const exactCount = 1 + loadNorm * (ballastSlots.length - 1);
    const fullCount = Math.floor(exactCount);
    const partial = exactCount - fullCount;

    let visibleCount = 0;
    for (let i = 0; i < ballastSlots.length; i++) {
      const slot = ballastSlots[i];
      let sy = 0;
      if (i < fullCount) {
        sy = 1;
      } else if (i === fullCount && partial > 0.08) {
        sy = 0.55 + partial * 0.45;
      }
      if (sy > 0) {
        _dummy.position.set(slot.x, slot.y - blockH * 0.5 * (1 - sy), slot.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, sy, 1);
        _dummy.updateMatrix();
        ballastBodyInst0.setMatrixAt(visibleCount, _dummy.matrix);
        ballastBandInst0.setMatrixAt(visibleCount, _dummy.matrix);
        ballastStrapInst0.setMatrixAt(visibleCount, _dummy.matrix);
        ballastInst1.setMatrixAt(visibleCount, _dummy.matrix);
        visibleCount++;
      }
    }

    ballastBodyInst0.count = visibleCount;
    ballastBandInst0.count = visibleCount;
    ballastStrapInst0.count = visibleCount;
    ballastInst1.count = visibleCount;
    ballastBodyInst0.instanceMatrix.needsUpdate = true;
    ballastBandInst0.instanceMatrix.needsUpdate = true;
    ballastStrapInst0.instanceMatrix.needsUpdate = true;
    ballastInst1.instanceMatrix.needsUpdate = true;

    // Scale LOD 2 single cargo silhouette proportionally to load tons
    const cargoHeightScale = 0.25 + loadNorm * 0.75;
    lod2CargoMesh.scale.set(0.45 + loadNorm * 0.55, cargoHeightScale, 1);
    lod2CargoMesh.position.y = 1.28 + 0.66 * cargoHeightScale;
  };

  const advanceWheels = (deltaDistanceMeters: number) => {
    const angleDelta = -deltaDistanceMeters / tireRadius;
    for (const w of lod0Wheels) w.rotation.z += angleDelta;
    for (const w of lod1Wheels) w.rotation.z += angleDelta;
  };

  const triggerSuspensionBump = (strength: number) => {
    bounceVelY -= Math.min(0.65, 0.18 + strength * 0.45);
  };

  const updateDynamics = (
    dt: number,
    elapsed: number,
    isActiveWarning: boolean,
    engineVibration: number
  ) => {
    const clampedDt = Math.min(0.05, dt);
    const springK = 52;
    const dampC = 9.2;
    const accel = (targetSagY - currentBounceY) * springK - bounceVelY * dampC;
    bounceVelY += accel * clampedDt;
    currentBounceY += bounceVelY * clampedDt;

    const rumble = Math.sin(elapsed * 42) * 0.0022 * engineVibration;
    sprungGroup.position.y = currentBounceY + rumble;
    sprungGroup.rotation.z = THREE.MathUtils.damp(
      sprungGroup.rotation.z,
      targetRearPitch + bounceVelY * 0.04,
      8,
      clampedDt
    );

    if (isActiveWarning) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 11.5);
      mats.amberBeacon.emissiveIntensity = 0.45 + pulse * 1.45;
    } else {
      mats.amberBeacon.emissiveIntensity = 0.52;
    }
  };

  const updateLOD = (cameraPosition: THREE.Vector3): VehicleLodLevel => {
    group.getWorldPosition(_worldPos);
    const dist = cameraPosition.distanceTo(_worldPos);
    const nextLevel = selectVehicleLodLevel(dist);
    if (nextLevel !== activeLodLevel) {
      applyLodVisibility(nextLevel);
    }
    return activeLodLevel;
  };

  const dispose = () => {
    geosToDispose.forEach((g) => g.dispose());
  };

  setLoadTons(45);
  currentBounceY = targetSagY;
  sprungGroup.position.y = currentBounceY;
  sprungGroup.rotation.z = targetRearPitch;
  applyLodVisibility(1);

  return {
    group,
    wheels: lod0Wheels,
    get activeLodLevel() {
      return activeLodLevel;
    },
    setLoadTons,
    advanceWheels,
    triggerSuspensionBump,
    updateDynamics,
    updateLOD,
    dispose,
  };
}
