import * as THREE from 'three';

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
  ballastBlocks: THREE.Group[];
  setLoadTons: (tons: number) => void;
  advanceWheels: (deltaDistanceMeters: number) => void;
  triggerSuspensionBump: (strength: number) => void;
  updateDynamics: (dt: number, elapsed: number, isActiveWarning: boolean, engineVibration: number) => void;
}

/**
 * High-detail heavy industrial 4-axle ballast test truck (camión de carga pesada) with:
 * - Separate sprung chassis + leaf-spring packs that compress realistically with ballast load (5..150 t)
 *   and bounce with damped suspension inertia over bridge deck seams
 * - Rotating/strobing amber warning beacons when crossing or under structural alert
 * - Wheel fenders, mudflaps, cab steps, grab rails, windshield wipers, tie-down straps, and 16 calibrated ballast blocks
 * Pivoted at bottom-center (y = 0 sits flush on top of asphalt deck), facing +X.
 */
export function createIndustrialTestTruck(mats: TruckMaterials): TestTruckRig {
  const group = new THREE.Group();
  const sprungGroup = new THREE.Group();
  group.add(sprungGroup);

  const wheels: THREE.Object3D[] = [];
  const ballastBlocks: THREE.Group[] = [];

  // Ground contact shadow plane directly beneath chassis (y = 0.025 avoids Z-fighting)
  const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(10.8, 3.8), mats.contactShadow);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.025, 0);
  group.add(shadowPlane);

  // 1. Heavy twin I-rail chassis frame (mounted on sprungGroup so suspension compresses!)
  for (const sz of [-0.62, 0.62]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.34, 0.16), mats.graphiteSteel);
    rail.position.set(-0.1, 0.92, sz);
    rail.castShadow = true;
    rail.receiveShadow = true;
    sprungGroup.add(rail);
  }

  // Flatbed steel deck platform with side rub rails
  const bedPlatform = new THREE.Mesh(new THREE.BoxGeometry(6.48, 0.20, 2.68), mats.graphiteSteel);
  bedPlatform.position.set(-1.35, 1.18, 0);
  bedPlatform.castShadow = true;
  bedPlatform.receiveShadow = true;
  sprungGroup.add(bedPlatform);

  // Yellow/black hazard perimeter rub rails on flatbed
  for (const sz of [-1.35, 1.35]) {
    const sideTrim = new THREE.Mesh(new THREE.BoxGeometry(6.50, 0.16, 0.05), mats.hazardStripes);
    sideTrim.position.set(-1.35, 1.18, sz);
    sprungGroup.add(sideTrim);

    // Heavy steel rear tridem wheel fenders & mudflaps
    const fender = new THREE.Mesh(new THREE.BoxGeometry(4.15, 0.08, 0.52), mats.graphiteSteel);
    fender.position.set(-1.95, 1.12, sz * 0.85);
    sprungGroup.add(fender);

    const mudflap = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.56, 0.54), mats.rubberTire);
    mudflap.position.set(-4.18, 0.68, sz * 0.84);
    sprungGroup.add(mudflap);
  }

  // Rear hazard underrun bumper + twin taillights
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.32, 2.68), mats.hazardStripes);
  rearBumper.position.set(-4.62, 0.86, 0);
  rearBumper.castShadow = true;
  sprungGroup.add(rearBumper);

  for (const sz of [-1.05, 1.05]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.28), mats.taillight);
    tail.position.set(-4.72, 0.88, sz);
    sprungGroup.add(tail);
  }

  // Under-chassis cylindrical diesel & pneumatic brake tanks
  const tankGeo = new THREE.CylinderGeometry(0.24, 0.24, 1.25, 16);
  tankGeo.rotateZ(Math.PI / 2);
  for (const sz of [-0.98, 0.98]) {
    const tank = new THREE.Mesh(tankGeo, mats.machinedSteel);
    tank.position.set(1.2, 0.78, sz);
    tank.castShadow = true;
    sprungGroup.add(tank);

    for (const sx of [0.85, 1.55]) {
      const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.252, 0.252, 0.06, 16), mats.graphiteSteel);
      strap.rotation.z = Math.PI / 2;
      strap.position.set(sx, 0.78, sz);
      sprungGroup.add(strap);
    }
  }

  // Heavy headache rack / cab protection bulkhead behind cab
  const bulkhead = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.78, 2.54), mats.graphiteSteel);
  bulkhead.position.set(1.88, 2.06, 0);
  bulkhead.castShadow = true;
  sprungGroup.add(bulkhead);

  // 2. Industrial Yellow Cab (Extruded chamfered heavy-truck profile)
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

  const cabGeo = new THREE.ExtrudeGeometry(cabShape, {
    depth: 2.34,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  cabGeo.translate(0, 0, -1.17);
  const cabMesh = new THREE.Mesh(cabGeo, mats.yellowPaint);
  cabMesh.position.set(2.05, 1.05, 0);
  cabMesh.castShadow = true;
  cabMesh.receiveShadow = true;
  sprungGroup.add(cabMesh);

  // Front radiator grille, chrome slats & industrial sun visor over windshield
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 1.56), mats.graphiteSteel);
  grille.position.set(4.56, 1.54, 0);
  sprungGroup.add(grille);

  for (let i = 0; i < 5; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.04, 1.44), mats.machinedSteel);
    slat.position.set(4.58, 1.26 + i * 0.14, 0);
    sprungGroup.add(slat);
  }

  const sunVisor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 2.38), mats.graphiteSteel);
  sunVisor.position.set(3.48, 3.06, 0);
  sunVisor.rotation.z = -0.18;
  sprungGroup.add(sunVisor);

  // Front heavy hazard bumper + headlights
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 2.68), mats.hazardStripes);
  frontBumper.position.set(4.64, 0.92, 0);
  frontBumper.castShadow = true;
  sprungGroup.add(frontBumper);

  for (const sz of [-0.95, 0.95]) {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.18, 0.30), mats.headlight);
    lamp.position.set(4.56, 1.28, sz);
    sprungGroup.add(lamp);
  }

  // Windshield, wipers, side windows, entry steps & grab rails
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.78, 2.02), mats.cabGlass);
  windshield.position.set(3.49, 2.57, 0);
  windshield.rotation.z = 0.29;
  sprungGroup.add(windshield);

  for (const wz of [-0.42, 0.42]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.46, 0.03), mats.graphiteSteel);
    wiper.position.set(3.64, 2.38, wz);
    wiper.rotation.set(0.22, 0, 0.29);
    sprungGroup.add(wiper);
  }

  for (const sz of [-1.21, 1.21]) {
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.72, 0.06), mats.cabGlass);
    sideWin.position.set(2.74, 2.56, sz);
    sprungGroup.add(sideWin);

    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.44, 0.18), mats.graphiteSteel);
    mirror.position.set(3.26, 2.50, sz * 1.18);
    sprungGroup.add(mirror);

    const step = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.22), mats.machinedSteel);
    step.position.set(2.65, 0.72, sz * 1.04);
    sprungGroup.add(step);

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.68, 8), mats.machinedSteel);
    handle.position.set(2.24, 1.88, sz * 1.04);
    sprungGroup.add(handle);
  }

  // Vertical chrome exhaust stack + perforated heat shield
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 2.55, 12), mats.machinedSteel);
  exhaust.position.set(2.02, 2.42, -1.28);
  exhaust.castShadow = true;
  sprungGroup.add(exhaust);

  const heatShield = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 1.15, 12), mats.graphiteSteel);
  heatShield.position.set(2.02, 2.08, -1.28);
  sprungGroup.add(heatShield);

  // Twin amber safety roof beacons mounted on roof light bar
  const lightBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 1.48), mats.graphiteSteel);
  lightBar.position.set(2.72, 3.12, 0);
  sprungGroup.add(lightBar);

  const beaconGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.16, 12);
  for (const sz of [-0.62, 0.62]) {
    const beacon = new THREE.Mesh(beaconGeo, mats.amberBeacon);
    beacon.position.set(2.72, 3.22, sz);
    sprungGroup.add(beacon);
  }

  // 3. Four heavy unsprung axles + leaf-spring suspension packs (remain grounded flush on asphalt)
  const axleConfigs = [
    { x: 3.45, dual: false },
    { x: -0.45, dual: true },
    { x: -1.95, dual: true },
    { x: -3.45, dual: true },
  ];

  const tireRadius = 0.56;
  const singleTireGeo = new THREE.CylinderGeometry(tireRadius, tireRadius, 0.34, 24);
  singleTireGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.30, 0.30, 0.36, 14);
  rimGeo.rotateX(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.13, 0.15, 0.40, 8);
  hubGeo.rotateX(Math.PI / 2);
  const axleShaftGeo = new THREE.CylinderGeometry(0.11, 0.11, 2.24, 10);
  axleShaftGeo.rotateX(Math.PI / 2);
  const leafSpringGeo = new THREE.BoxGeometry(1.12, 0.14, 0.12);

  for (const cfg of axleConfigs) {
    const shaft = new THREE.Mesh(axleShaftGeo, mats.graphiteSteel);
    shaft.position.set(cfg.x, tireRadius, 0);
    group.add(shaft);

    // Steel leaf-spring suspension packs bridging axle to frame rails
    for (const sz of [-0.62, 0.62]) {
      const springPack = new THREE.Mesh(leafSpringGeo, mats.graphiteSteel);
      springPack.position.set(cfg.x, tireRadius + 0.16, sz);
      group.add(springPack);
    }

    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(cfg.x, tireRadius, 0);

    for (const sideSign of [-1, 1]) {
      const zOffsets = cfg.dual ? [sideSign * 0.94, sideSign * 1.32] : [sideSign * 1.12];
      for (const zOff of zOffsets) {
        const tire = new THREE.Mesh(singleTireGeo, mats.rubberTire);
        tire.position.z = zOff;
        tire.castShadow = true;
        tire.receiveShadow = true;
        wheelGroup.add(tire);

        const rim = new THREE.Mesh(rimGeo, mats.machinedSteel);
        rim.position.z = zOff;
        wheelGroup.add(rim);
      }

      const hub = new THREE.Mesh(hubGeo, mats.yellowPaint);
      hub.position.z = sideSign * (cfg.dual ? 1.33 : 1.13);
      wheelGroup.add(hub);
    }

    group.add(wheelGroup);
    wheels.push(wheelGroup);
  }

  // 4. Modular calibrated ballast weight blocks (16 slots: 2 layers × 2 rows × 4 columns) + tie-down straps
  const blockW = 1.34;
  const blockH = 0.66;
  const blockD = 1.06;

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

  const blockBodyGeo = new THREE.ExtrudeGeometry(blkShape, {
    depth: blockD - 0.08,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  blockBodyGeo.translate(0, 0, -(blockD - 0.08) / 2);

  const bandGeo = new THREE.BoxGeometry(blockW + 0.02, 0.12, blockD + 0.02);
  const strapGeo = new THREE.BoxGeometry(0.08, blockH + 0.03, blockD + 0.04);
  const lugGeo = new THREE.TorusGeometry(0.085, 0.024, 8, 12, Math.PI);

  const colOrder = [1, 2, 0, 3];
  const colXs = [-3.65, -2.18, -0.71, 0.76];
  const rowZs = [-0.62, 0.62];

  for (let layer = 0; layer < 2; layer++) {
    for (const cIdx of colOrder) {
      for (const rz of rowZs) {
        const blkGroup = new THREE.Group();
        const body = new THREE.Mesh(blockBodyGeo, mats.concreteBallast);
        body.castShadow = true;
        body.receiveShadow = true;
        blkGroup.add(body);

        const band = new THREE.Mesh(bandGeo, mats.hazardStripes);
        band.position.y = -blockH * 0.22;
        blkGroup.add(band);

        const strap = new THREE.Mesh(strapGeo, mats.graphiteSteel);
        blkGroup.add(strap);

        for (const lx of [-0.36, 0.36]) {
          const lug = new THREE.Mesh(lugGeo, mats.graphiteSteel);
          lug.position.set(lx, blockH * 0.5, 0);
          blkGroup.add(lug);
        }

        blkGroup.position.set(colXs[cIdx], 1.28 + blockH * 0.5 + layer * (blockH + 0.03), rz);
        sprungGroup.add(blkGroup);
        ballastBlocks.push(blkGroup);
      }
    }
  }

  // Suspension spring-damper kinematic state
  let targetSagY = 0;
  let targetRearPitch = 0;
  let currentBounceY = 0;
  let bounceVelY = 0;

  const setLoadTons = (tons: number) => {
    const clamped = Math.max(5, Math.min(150, tons));
    const loadNorm = (clamped - 5) / 145;
    // Heavy ballast compresses chassis suspension up to 13 cm & pitches slightly nose-up
    const nextSag = -loadNorm * 0.13;
    if (Math.abs(nextSag - targetSagY) > 0.008) {
      bounceVelY += (nextSag - targetSagY) * 2.2;
    }
    targetSagY = nextSag;
    targetRearPitch = loadNorm * 0.016;

    const exactCount = 1 + loadNorm * (ballastBlocks.length - 1);
    const fullCount = Math.floor(exactCount);
    const partial = exactCount - fullCount;

    for (let i = 0; i < ballastBlocks.length; i++) {
      const blk = ballastBlocks[i];
      if (i < fullCount) {
        blk.visible = true;
        blk.scale.set(1, 1, 1);
      } else if (i === fullCount && partial > 0.08) {
        blk.visible = true;
        const s = 0.55 + partial * 0.45;
        blk.scale.set(1, s, 1);
      } else {
        blk.visible = false;
      }
    }
  };

  const advanceWheels = (deltaDistanceMeters: number) => {
    const angleDelta = -deltaDistanceMeters / tireRadius;
    for (const w of wheels) {
      w.rotation.z += angleDelta;
    }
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
    // Second-order damped leaf-spring suspension solver
    const clampedDt = Math.min(0.05, dt);
    const springK = 52;
    const dampC = 9.2;
    const accel = (targetSagY - currentBounceY) * springK - bounceVelY * dampC;
    bounceVelY += accel * clampedDt;
    currentBounceY += bounceVelY * clampedDt;

    // Subtle diesel engine idle/rolling micro-rumble on cab/chassis
    const rumble = Math.sin(elapsed * 42) * 0.0022 * engineVibration;
    sprungGroup.position.y = currentBounceY + rumble;
    sprungGroup.rotation.z = THREE.MathUtils.damp(
      sprungGroup.rotation.z,
      targetRearPitch + bounceVelY * 0.04,
      8,
      clampedDt
    );

    // Amber safety warning beacons pulse brightly when driving or under structural Alert/Failure
    if (isActiveWarning) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 11.5);
      mats.amberBeacon.emissiveIntensity = 0.45 + pulse * 1.45;
    } else {
      mats.amberBeacon.emissiveIntensity = 0.52;
    }
  };

  setLoadTons(45);
  currentBounceY = targetSagY;
  sprungGroup.position.y = currentBounceY;
  sprungGroup.rotation.z = targetRearPitch;

  return {
    group,
    wheels,
    ballastBlocks,
    setLoadTons,
    advanceWheels,
    triggerSuspensionBump,
    updateDynamics,
  };
}
