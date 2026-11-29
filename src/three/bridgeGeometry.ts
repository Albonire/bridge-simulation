import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Builds a true extruded wide-flange I or H steel beam profile with subtle edge bevels
 * and optional integrated web stiffener ribs (rigidizadores de alma) along its span!
 * Centered at origin and normalized to unit length 1.0 along local +Z (-0.5 .. +0.5).
 */
export function createProfiledBeamUnitGeometry(
  flangeWidth: number,
  sectionHeight: number,
  flangeThickness: number,
  webThickness: number,
  withStiffeners = false
): THREE.BufferGeometry {
  const hw = flangeWidth / 2;
  const hh = sectionHeight / 2;
  const ft = flangeThickness;
  const wt = webThickness / 2;
  const fillet = Math.min(ft * 0.45, wt * 0.65);

  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, -hh + ft);
  shape.lineTo(wt + fillet, -hh + ft);
  shape.lineTo(wt, -hh + ft + fillet);
  shape.lineTo(wt, hh - ft - fillet);
  shape.lineTo(wt + fillet, hh - ft);
  shape.lineTo(hw, hh - ft);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.lineTo(-hw, hh - ft);
  shape.lineTo(-wt - fillet, hh - ft);
  shape.lineTo(-wt, hh - ft - fillet);
  shape.lineTo(-wt, -hh + ft + fillet);
  shape.lineTo(-wt - fillet, -hh + ft);
  shape.lineTo(-hw, -hh + ft);
  shape.closePath();

  const bevelSize = Math.min(0.012, flangeThickness * 0.16);
  const extrudeLength = 1.0 - bevelSize * 2;
  const mainGeo = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeLength,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelSegments: 2,
  });
  mainGeo.translate(0, 0, -extrudeLength / 2);

  if (!withStiffeners) {
    mainGeo.computeVertexNormals();
    return mainGeo;
  }

  // Merge 3 subtle transverse web stiffener plates into the H-beam unit geometry for studio close-up detail
  const basePart = mainGeo.index ? mainGeo.toNonIndexed() : mainGeo;
  if (basePart !== mainGeo) mainGeo.dispose();
  const parts: THREE.BufferGeometry[] = [basePart];

  const stiffH = sectionHeight - flangeThickness * 2.05;
  const stiffW = flangeWidth - 0.03;
  for (const zOff of [-0.26, 0.0, 0.26]) {
    const rawRib = new THREE.BoxGeometry(stiffW, stiffH, 0.014);
    const rib = rawRib.index ? rawRib.toNonIndexed() : rawRib;
    if (rib !== rawRib) rawRib.dispose();
    rib.translate(0, 0, zOff);
    parts.push(rib);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds a beveled structural gusset plate (placa de unión) with chamfered trapezoidal silhouette.
 */
export function createGussetPlateGeometry(
  width: number,
  height: number,
  thickness: number,
  isTopNode: boolean
): THREE.BufferGeometry {
  const hw = width / 2;
  const hh = height / 2;
  const chamfer = Math.min(width, height) * 0.26;

  const shape = new THREE.Shape();
  if (isTopNode) {
    shape.moveTo(-hw, hh * 0.42);
    shape.lineTo(hw, hh * 0.42);
    shape.lineTo(hw, -hh * 0.15);
    shape.lineTo(hw - chamfer, -hh);
    shape.lineTo(-hw + chamfer, -hh);
    shape.lineTo(-hw, -hh * 0.15);
    shape.closePath();
  } else {
    shape.moveTo(-hw, -hh * 0.42);
    shape.lineTo(hw, -hh * 0.42);
    shape.lineTo(hw, hh * 0.15);
    shape.lineTo(hw - chamfer, hh);
    shape.lineTo(-hw + chamfer, hh);
    shape.lineTo(-hw, hh * 0.15);
    shape.closePath();
  }

  const bevel = 0.009;
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geom.translate(0, 0, -thickness / 2);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a realistic hexagonal structural bolt head + circular washer for InstancedMesh rendering.
 */
export function createHexBoltGeometry(): THREE.BufferGeometry {
  const washer = new THREE.CylinderGeometry(0.056, 0.06, 0.014, 12);
  washer.rotateX(Math.PI / 2);
  washer.translate(0, 0, 0.007);

  const hexHead = new THREE.CylinderGeometry(0.044, 0.046, 0.036, 6);
  hexHead.rotateX(Math.PI / 2);
  hexHead.translate(0, 0, 0.032);

  const merged = mergeGeometries([washer, hexHead], false);
  washer.dispose();
  hexHead.dispose();
  merged.computeVertexNormals();
  return merged;
}

export interface BearingMaterials {
  graphiteSteel: THREE.Material;
  machinedSteel: THREE.Material;
  accentTeal: THREE.Material;
  bronzeBushing: THREE.Material;
}

/**
 * High-detail fixed pin mechanical bearing (apoyo fijo) with cast-steel cheek plates,
 * anchor bolts, machined steel hinge pin, and bronze thrust collars.
 */
export function createFixedPinBearing(mats: BearingMaterials): THREE.Group {
  const group = new THREE.Group();

  // Grout leveling pad + heavy anchor baseplate
  const basePlate = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.12, 1.12), mats.graphiteSteel);
  basePlate.position.y = 0.06;
  basePlate.castShadow = true;
  basePlate.receiveShadow = true;
  group.add(basePlate);

  // 4 hex anchor bolts with washers
  const anchorGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.16, 6);
  for (const sx of [-0.46, 0.46]) {
    for (const sz of [-0.40, 0.40]) {
      const bolt = new THREE.Mesh(anchorGeo, mats.machinedSteel);
      bolt.position.set(sx, 0.15, sz);
      group.add(bolt);
    }
  }

  // Twin vertical cast-steel clevis cheek plates
  const cheekShape = new THREE.Shape();
  cheekShape.moveTo(-0.38, 0);
  cheekShape.lineTo(0.38, 0);
  cheekShape.lineTo(0.25, 0.46);
  cheekShape.absarc(0, 0.48, 0.22, 0, Math.PI, false);
  cheekShape.lineTo(-0.38, 0);
  const cheekGeo = new THREE.ExtrudeGeometry(cheekShape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  cheekGeo.translate(0, 0, -0.06);

  for (const sz of [-0.27, 0.27]) {
    const cheek = new THREE.Mesh(cheekGeo, mats.accentTeal);
    cheek.position.set(0, 0.12, sz);
    cheek.castShadow = true;
    cheek.receiveShadow = true;
    group.add(cheek);
  }

  // Upper rocker saddle engaging the truss lower chord
  const upperSaddle = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.24, 0.36), mats.graphiteSteel);
  upperSaddle.position.set(0, 0.72, 0);
  upperSaddle.castShadow = true;
  group.add(upperSaddle);

  // Large machined steel hinge pin
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.90, 20), mats.machinedSteel);
  pin.rotation.x = Math.PI / 2;
  pin.position.set(0, 0.58, 0);
  pin.castShadow = true;
  group.add(pin);

  // Bronze thrust bushings & graphite retaining caps
  const bronzeGeo = new THREE.CylinderGeometry(0.152, 0.152, 0.045, 18);
  const capGeo = new THREE.CylinderGeometry(0.165, 0.165, 0.036, 16);
  for (const sz of [-0.36, 0.36]) {
    const collar = new THREE.Mesh(bronzeGeo, mats.bronzeBushing);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.58, sz);
    group.add(collar);
  }
  for (const sz of [-0.45, 0.45]) {
    const cap = new THREE.Mesh(capGeo, mats.graphiteSteel);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(0, 0.58, sz);
    group.add(cap);
  }

  return group;
}

/**
 * High-detail roller expansion mechanical bearing (apoyo de rodillos) with machined sliding plate,
 * 4 steel rollers in side cage bars, bronze pin bushings, and animated expansion carriage.
 */
export function createRollerBearing(mats: BearingMaterials): {
  group: THREE.Group;
  rollerCarriage: THREE.Group;
  rollers: THREE.Mesh[];
} {
  const group = new THREE.Group();

  const basePlate = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.1, 1.12), mats.graphiteSteel);
  basePlate.position.y = 0.05;
  basePlate.castShadow = true;
  basePlate.receiveShadow = true;
  group.add(basePlate);

  // Guide tracks along sliding bedplate
  for (const sz of [-0.46, 0.46]) {
    const guide = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.045, 0.06), mats.machinedSteel);
    guide.position.set(0, 0.115, sz);
    group.add(guide);
  }

  const anchorGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.14, 6);
  for (const sx of [-0.57, 0.57]) {
    for (const sz of [-0.42, 0.42]) {
      const bolt = new THREE.Mesh(anchorGeo, mats.machinedSteel);
      bolt.position.set(sx, 0.13, sz);
      group.add(bolt);
    }
  }

  const rollerCarriage = new THREE.Group();
  const rollers: THREE.Mesh[] = [];
  const rollerGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.74, 18);
  const rollerXs = [-0.36, -0.12, 0.12, 0.36];

  for (const rx of rollerXs) {
    const roller = new THREE.Mesh(rollerGeo, mats.machinedSteel);
    roller.rotation.x = Math.PI / 2;
    roller.position.set(rx, 0.205, 0);
    roller.castShadow = true;
    rollerCarriage.add(roller);
    rollers.push(roller);
  }

  // Side alignment spacer bars & retaining pins
  const sideBarGeo = new THREE.BoxGeometry(0.94, 0.085, 0.045);
  for (const sz of [-0.39, 0.39]) {
    const bar = new THREE.Mesh(sideBarGeo, mats.accentTeal);
    bar.position.set(0, 0.205, sz);
    rollerCarriage.add(bar);
  }

  const upperPlate = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.12, 0.86), mats.graphiteSteel);
  upperPlate.position.set(0, 0.37, 0);
  upperPlate.castShadow = true;
  rollerCarriage.add(upperPlate);

  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.36, 0.56), mats.accentTeal);
  saddle.position.set(0, 0.61, 0);
  saddle.castShadow = true;
  rollerCarriage.add(saddle);

  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.78, 18), mats.machinedSteel);
  pin.rotation.x = Math.PI / 2;
  pin.position.set(0, 0.58, 0);
  rollerCarriage.add(pin);

  const collarGeo = new THREE.CylinderGeometry(0.138, 0.138, 0.04, 16);
  for (const sz of [-0.34, 0.34]) {
    const collar = new THREE.Mesh(collarGeo, mats.bronzeBushing);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.58, sz);
    rollerCarriage.add(collar);
  }

  group.add(rollerCarriage);
  return { group, rollerCarriage, rollers };
}

/**
 * Metallic comb/finger expansion joint (junta de dilatación metálica) at bridge ends.
 */
export function createExpansionJoint(width: number, metalMat: THREE.Material): THREE.Group {
  const group = new THREE.Group();

  const plateGeo = new THREE.BoxGeometry(0.28, 0.04, width);
  const leftPlate = new THREE.Mesh(plateGeo, metalMat);
  leftPlate.position.set(-0.22, 0.02, 0);
  leftPlate.receiveShadow = true;
  group.add(leftPlate);

  const rightPlate = new THREE.Mesh(plateGeo, metalMat);
  rightPlate.position.set(0.22, 0.02, 0);
  rightPlate.receiveShadow = true;
  group.add(rightPlate);

  const fingerCount = 28;
  const spacing = (width - 0.3) / fingerCount;
  const fingerGeo = new THREE.BoxGeometry(0.22, 0.036, spacing * 0.44);
  for (let i = 0; i < fingerCount; i++) {
    const z = -width / 2 + 0.2 + i * spacing;
    const f1 = new THREE.Mesh(fingerGeo, metalMat);
    f1.position.set(-0.04, 0.021, z);
    group.add(f1);

    const f2 = new THREE.Mesh(fingerGeo, metalMat);
    f2.position.set(0.04, 0.021, z + spacing * 0.5);
    group.add(f2);
  }

  return group;
}

/**
 * Overhead portal clearance fascia gantry with knee-braces and "ALT. MÁX. 4.8 m" sign plate.
 */
export function createPortalClearanceSign(
  width: number,
  signMat: THREE.Material,
  graphiteMat: THREE.Material
): THREE.Group {
  const group = new THREE.Group();

  // Backing steel sign frame
  const backing = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.58, width - 1.15), graphiteMat);
  backing.position.set(0, -0.44, 0);
  backing.castShadow = true;
  group.add(backing);

  // Dual-sided clearance sign faces (+X and -X)
  const faceGeo = new THREE.PlaneGeometry(width - 1.32, 0.48);
  const facePos = new THREE.Mesh(faceGeo, signMat);
  facePos.position.set(0.052, -0.44, 0);
  facePos.rotation.y = Math.PI / 2;
  group.add(facePos);

  const faceNeg = new THREE.Mesh(faceGeo, signMat);
  faceNeg.position.set(-0.052, -0.44, 0);
  faceNeg.rotation.y = -Math.PI / 2;
  group.add(faceNeg);

  // Diagonal corner knee-braces (cartelas de pórtico)
  const braceGeo = new THREE.BoxGeometry(0.12, 0.95, 0.14);
  for (const sz of [-1, 1]) {
    const brace = new THREE.Mesh(braceGeo, graphiteMat);
    brace.position.set(0, -0.62, sz * (width / 2 - 0.55));
    brace.rotation.x = sz * 0.68;
    brace.castShadow = true;
    group.add(brace);
  }

  return group;
}

/**
 * Sleek architectural industrial bridge luminaire mast mounted cleanly on top-chord gusset nodes.
 */
export function createBridgeLampPost(
  graphiteMat: THREE.Material,
  glassMat: THREE.Material,
  inwardSignZ: number
): THREE.Group {
  const group = new THREE.Group();

  const baseFlange = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.24), graphiteMat);
  baseFlange.position.y = 0.04;
  group.add(baseFlange);

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.062, 2.35, 10), graphiteMat);
  pole.position.y = 1.22;
  pole.castShadow = true;
  group.add(pole);

  // Angled cantilever arm extending cleanly inward over the bridge roadway
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 1.15, 8), graphiteMat);
  arm.position.set(0, 2.52, inwardSignZ * 0.48);
  arm.rotation.x = inwardSignZ * 1.18;
  group.add(arm);

  // Industrial luminaire hood & diffused lens
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.56), graphiteMat);
  hood.position.set(0, 2.74, inwardSignZ * 0.98);
  hood.castShadow = true;
  group.add(hood);

  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.44), glassMat);
  lens.position.set(0, 2.68, inwardSignZ * 0.98);
  group.add(lens);

  return group;
}

/**
 * Architectural riveted steel bridge nameplate mounted cleanly at mid-span upper chord fascia.
 */
export function createMidSpanNameplate(
  plateMat: THREE.Material,
  graphiteMat: THREE.Material,
  zFacingSign: number
): THREE.Group {
  const group = new THREE.Group();

  const frame = new THREE.Mesh(new THREE.BoxGeometry(3.48, 0.62, 0.08), graphiteMat);
  frame.castShadow = true;
  group.add(frame);

  const face = new THREE.Mesh(new THREE.PlaneGeometry(3.34, 0.52), plateMat);
  face.position.z = zFacingSign * 0.044;
  if (zFacingSign < 0) {
    face.rotation.y = Math.PI;
  }
  group.add(face);

  return group;
}

