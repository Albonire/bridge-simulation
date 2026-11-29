import * as THREE from 'three';
import {
  SPAN_LENGTH,
  HALF_WIDTH,
  WATER_LEVEL_Y,
} from '../simulation/trussEngine';

const HALF_SPAN = SPAN_LENGTH * 0.5;

interface MetalShardSlot {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  sx: number;
  sy: number;
  sz: number;
  bounced: boolean;
}

interface ConcreteDustSlot {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  vrx: number;
  vry: number;
  baseScale: number;
  maxScale: number;
}

const _dummyPos = new THREE.Vector3();
const _dummyEuler = new THREE.Euler();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3();
const _dummyMat = new THREE.Matrix4();
const _zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
const _tmpColor = new THREE.Color();

// Vivid steel/paint/hot-spark shard palette
const SHARD_PALETTE = [
  new THREE.Color('#ffbe3b'), // glowing hot shear spark shard
  new THREE.Color('#ff7b1c'), // incandescent molten steel chip
  new THREE.Color('#ec481c'), // torn vermilion chord splinter
  new THREE.Color('#1a72c8'), // torn cobalt diagonal splinter
  new THREE.Color('#c8d4e0'), // bright sheared galvanized bolt / bare steel sliver
  new THREE.Color('#34404d'), // dark gunmetal gusset shrapnel
];

const DUST_PALETTE = [
  new THREE.Color('#d8cfc0'), // pulverized concrete abutment/curb dust
  new THREE.Color('#c9bfb0'), // warm aggregate mortar cloud
  new THREE.Color('#e3ded4'), // bright fine silica smoke puff
  new THREE.Color('#b6b0a6'), // darker asphalt/concrete dust
];

/**
 * Creates a jagged beveled metallic splinter geometry for 3D InstancedMesh structural shards.
 */
function createMetalShardGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.14, -0.04);
  shape.lineTo(0.06, -0.065);
  shape.lineTo(0.18, 0.01);
  shape.lineTo(0.05, 0.055);
  shape.lineTo(-0.11, 0.035);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.028,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.007,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

/**
 * Dual InstancedMesh 3D structural failure particle system:
 * 1. Tumbling metallic shards, sheared bolts & paint splinters with deck bounce and river plunge.
 * 2. Expanding volumetric concrete dust & crushed mortar clouds carried downwind.
 * Zero per-frame allocations; 2 draw calls total regardless of particle count.
 */
export class FailureDebrisSystem {
  public readonly group: THREE.Group;

  private readonly metalMesh: THREE.InstancedMesh;
  private readonly dustMesh: THREE.InstancedMesh;
  private readonly metalGeo: THREE.BufferGeometry;
  private readonly dustGeo: THREE.BufferGeometry;
  private readonly metalMat: THREE.MeshPhysicalMaterial;
  private readonly dustMat: THREE.MeshStandardMaterial;

  private readonly metalSlots: MetalShardSlot[] = [];
  private readonly dustSlots: ConcreteDustSlot[] = [];

  private metalCursor = 0;
  private dustCursor = 0;

  constructor(maxShards = 260, maxDust = 150) {
    this.group = new THREE.Group();

    // 1. Metallic Shards & Sheared Rivets InstancedMesh (high-specularity physical steel)
    this.metalGeo = createMetalShardGeometry();
    this.metalMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      roughness: 0.22,
      metalness: 0.90,
      clearcoat: 0.55,
      clearcoatRoughness: 0.18,
      envMapIntensity: 1.65,
    });
    this.metalMesh = new THREE.InstancedMesh(this.metalGeo, this.metalMat, maxShards);
    this.metalMesh.castShadow = true;
    this.metalMesh.receiveShadow = false;
    this.metalMesh.frustumCulled = false;

    for (let i = 0; i < maxShards; i++) {
      this.metalMesh.setMatrixAt(i, _zeroMat);
      this.metalMesh.setColorAt(i, SHARD_PALETTE[i % SHARD_PALETTE.length]);
      this.metalSlots.push({
        active: false,
        life: 0,
        maxLife: 1,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        sx: 1,
        sy: 1,
        sz: 1,
        bounced: false,
      });
    }
    this.metalMesh.instanceMatrix.needsUpdate = true;
    if (this.metalMesh.instanceColor) this.metalMesh.instanceColor.needsUpdate = true;
    this.group.add(this.metalMesh);

    // 2. Volumetric Concrete Dust & Mortar Clouds InstancedMesh
    this.dustGeo = new THREE.IcosahedronGeometry(0.28, 1);
    this.dustMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.96,
      metalness: 0.0,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.dustMesh = new THREE.InstancedMesh(this.dustGeo, this.dustMat, maxDust);
    this.dustMesh.castShadow = false;
    this.dustMesh.receiveShadow = true;
    this.dustMesh.frustumCulled = false;

    for (let i = 0; i < maxDust; i++) {
      this.dustMesh.setMatrixAt(i, _zeroMat);
      this.dustMesh.setColorAt(i, DUST_PALETTE[i % DUST_PALETTE.length]);
      this.dustSlots.push({
        active: false,
        life: 0,
        maxLife: 1,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        vrx: 0,
        vry: 0,
        baseScale: 0.4,
        maxScale: 2.2,
      });
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;
    if (this.dustMesh.instanceColor) this.dustMesh.instanceColor.needsUpdate = true;
    this.group.add(this.dustMesh);
  }

  /**
   * Fires a high-intensity radial burst of 3D tumbling metallic splinters & expanding concrete dust
   * from a structural fracture point (plus extra pulverized concrete cloud near the deck/abutments).
   */
  public spawnFailureBurst(
    x: number,
    y: number,
    z: number,
    mode: 'tension' | 'buckling',
    intensity = 1.0
  ): void {
    const shardCount = Math.round((mode === 'tension' ? 30 : 24) * intensity);
    const dustCount = Math.round(16 * intensity);

    // Spawn 3D tumbling metal splinters & sheared bolt chunks
    for (let k = 0; k < shardCount; k++) {
      const idx = this.metalCursor;
      this.metalCursor = (this.metalCursor + 1) % this.metalSlots.length;
      const slot = this.metalSlots[idx];

      const theta = (k / Math.max(1, shardCount)) * Math.PI * 2 + (Math.random() - 0.5) * 0.65;
      const speed = (mode === 'tension' ? 4.2 : 3.0) + Math.random() * 7.8;

      slot.active = true;
      slot.life = 0;
      slot.maxLife = 1.35 + Math.random() * 1.15;
      slot.x = x + (Math.random() - 0.5) * 0.42;
      slot.y = y + (Math.random() - 0.5) * 0.32;
      slot.z = z + (Math.random() - 0.5) * 0.42;
      slot.vx = Math.cos(theta) * speed;
      slot.vy = 2.0 + Math.random() * 6.4;
      slot.vz = Math.sin(theta) * speed;
      slot.rx = Math.random() * Math.PI * 2;
      slot.ry = Math.random() * Math.PI * 2;
      slot.rz = Math.random() * Math.PI * 2;
      slot.vrx = (Math.random() - 0.5) * 18;
      slot.vry = (Math.random() - 0.5) * 18;
      slot.vrz = (Math.random() - 0.5) * 18;

      const s = 0.55 + Math.random() * 1.25;
      slot.sx = s * (0.85 + Math.random() * 0.75);
      slot.sy = s * (0.7 + Math.random() * 0.5);
      slot.sz = s * (0.8 + Math.random() * 0.6);
      slot.bounced = false;

      // Bias hot bright sparks & metallic paint shards
      const palIdx =
        k % 4 === 0
          ? 0
          : k % 5 === 0
          ? 1
          : 2 + (k % (SHARD_PALETTE.length - 2));
      _tmpColor.copy(SHARD_PALETTE[palIdx]);
      this.metalMesh.setColorAt(idx, _tmpColor);
    }
    if (this.metalMesh.instanceColor) {
      this.metalMesh.instanceColor.needsUpdate = true;
    }

    // Spawn volumetric concrete/mortar dust puffs around fracture & deck curb
    for (let k = 0; k < dustCount; k++) {
      const idx = this.dustCursor;
      this.dustCursor = (this.dustCursor + 1) % this.dustSlots.length;
      const slot = this.dustSlots[idx];

      const theta = Math.random() * Math.PI * 2;
      const speed = 0.8 + Math.random() * 2.8;
      const nearDeck = k < dustCount * 0.4;

      slot.active = true;
      slot.life = 0;
      slot.maxLife = 1.45 + Math.random() * 1.25;
      slot.x = x + (Math.random() - 0.5) * (nearDeck ? 1.3 : 0.7);
      slot.y = nearDeck ? Math.max(0.35, y - 0.7) : y + (Math.random() - 0.5) * 0.4;
      slot.z = z + (Math.random() - 0.5) * 0.7;
      slot.vx = Math.cos(theta) * speed;
      slot.vy = 0.45 + Math.random() * 1.75;
      slot.vz = Math.sin(theta) * speed;
      slot.rx = Math.random() * Math.PI * 2;
      slot.ry = Math.random() * Math.PI * 2;
      slot.vrx = (Math.random() - 0.5) * 2.2;
      slot.vry = (Math.random() - 0.5) * 2.2;
      slot.baseScale = 0.42 + Math.random() * 0.35;
      slot.maxScale = 2.0 + Math.random() * 1.65;

      this.dustMesh.setColorAt(idx, DUST_PALETTE[k % DUST_PALETTE.length]);
    }
    if (this.dustMesh.instanceColor) {
      this.dustMesh.instanceColor.needsUpdate = true;
    }
  }

  /**
   * Spawns pulverized concrete dust clouds when collapsing bridge sections or abutments experience heavy shock.
   */
  public spawnConcreteDustBurst(x: number, y: number, z: number, count = 12): void {
    for (let k = 0; k < count; k++) {
      const idx = this.dustCursor;
      this.dustCursor = (this.dustCursor + 1) % this.dustSlots.length;
      const slot = this.dustSlots[idx];

      const theta = Math.random() * Math.PI * 2;
      const speed = 1.0 + Math.random() * 3.1;
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 1.5 + Math.random() * 1.1;
      slot.x = x + (Math.random() - 0.5) * 1.2;
      slot.y = y + (Math.random() - 0.5) * 0.45;
      slot.z = z + (Math.random() - 0.5) * 1.2;
      slot.vx = Math.cos(theta) * speed;
      slot.vy = 0.8 + Math.random() * 2.1;
      slot.vz = Math.sin(theta) * speed;
      slot.rx = Math.random() * Math.PI * 2;
      slot.ry = Math.random() * Math.PI * 2;
      slot.vrx = (Math.random() - 0.5) * 2.0;
      slot.vry = (Math.random() - 0.5) * 2.0;
      slot.baseScale = 0.55 + Math.random() * 0.4;
      slot.maxScale = 2.4 + Math.random() * 1.8;

      this.dustMesh.setColorAt(idx, DUST_PALETTE[k % DUST_PALETTE.length]);
    }
    if (this.dustMesh.instanceColor) {
      this.dustMesh.instanceColor.needsUpdate = true;
    }
  }

  public update(
    dt: number,
    windKmh: number,
    onWaterImpact?: (x: number, z: number, energy: number) => void
  ): void {
    if (dt <= 0) return;
    const windVelZ = (windKmh / 140) * 6.5;

    // 1. Step 3D tumbling metallic shards
    let metalDirty = false;
    for (let i = 0; i < this.metalSlots.length; i++) {
      const p = this.metalSlots[i];
      if (!p.active) continue;
      metalDirty = true;

      p.life += dt;
      if (p.y <= WATER_LEVEL_Y + 0.1 && Math.abs(p.x) < 16.5) {
        if (onWaterImpact && Math.abs(p.vy) > 4.5 && (i % 3 === 0)) {
          onWaterImpact(p.x, p.z, Math.min(1.1, Math.abs(p.vy) / 14));
        }
        p.active = false;
        this.metalMesh.setMatrixAt(i, _zeroMat);
        continue;
      }
      if (p.life >= p.maxLife || p.y < WATER_LEVEL_Y - 0.4) {
        p.active = false;
        this.metalMesh.setMatrixAt(i, _zeroMat);
        continue;
      }

      p.vy -= 17.5 * dt;
      p.vz += (windVelZ - p.vz) * 0.35 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      // Realistic metallic bounce off the bridge asphalt roadway deck
      if (
        !p.bounced &&
        p.vy < 0 &&
        p.y <= 0.32 &&
        p.y >= -0.3 &&
        Math.abs(p.x) <= HALF_SPAN &&
        Math.abs(p.z) <= HALF_WIDTH - 0.2
      ) {
        p.y = 0.32;
        p.vy = -p.vy * 0.38;
        p.vx *= 0.65;
        p.vz *= 0.65;
        p.vrx *= 0.5;
        p.vry *= 0.5;
        p.bounced = true;
      }

      p.rx += p.vrx * dt;
      p.ry += p.vry * dt;
      p.rz += p.vrz * dt;

      const t = p.life / p.maxLife;
      const shrink = t > 0.72 ? Math.max(0.01, 1 - (t - 0.72) / 0.28) : 1.0;

      _dummyPos.set(p.x, p.y, p.z);
      _dummyEuler.set(p.rx, p.ry, p.rz);
      _dummyQuat.setFromEuler(_dummyEuler);
      _dummyScale.set(p.sx * shrink, p.sy * shrink, p.sz * shrink);
      _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
      this.metalMesh.setMatrixAt(i, _dummyMat);
    }
    if (metalDirty) {
      this.metalMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Step expanding volumetric concrete dust clouds
    let dustDirty = false;
    for (let i = 0; i < this.dustSlots.length; i++) {
      const d = this.dustSlots[i];
      if (!d.active) continue;
      dustDirty = true;

      d.life += dt;
      if (d.life >= d.maxLife) {
        d.active = false;
        this.dustMesh.setMatrixAt(i, _zeroMat);
        continue;
      }

      const drag = Math.exp(-1.95 * dt);
      d.vx *= drag;
      d.vy = d.vy * drag - 0.55 * dt; // dust settles gently after initial burst
      d.vz = d.vz * drag + windVelZ * 0.55 * dt;

      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;

      const t = d.life / d.maxLife;
      // Billows outward smoothly then dissipates cleanly at the end of life
      const grow = d.baseScale + (d.maxScale - d.baseScale) * Math.pow(t, 0.55);
      const fadeShrink = t > 0.65 ? Math.max(0.01, 1 - (t - 0.65) / 0.35) : 1.0;
      const scale = grow * fadeShrink;

      _dummyPos.set(d.x, d.y, d.z);
      _dummyEuler.set(d.rx, d.ry, 0);
      _dummyQuat.setFromEuler(_dummyEuler);
      _dummyScale.set(scale, scale * 0.78, scale);
      _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
      this.dustMesh.setMatrixAt(i, _dummyMat);
    }
    if (dustDirty) {
      this.dustMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public clear(): void {
    for (let i = 0; i < this.metalSlots.length; i++) {
      this.metalSlots[i].active = false;
      this.metalMesh.setMatrixAt(i, _zeroMat);
    }
    this.metalMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.dustSlots.length; i++) {
      this.dustSlots[i].active = false;
      this.dustMesh.setMatrixAt(i, _zeroMat);
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.metalGeo.dispose();
    this.dustGeo.dispose();
    this.metalMat.dispose();
    this.dustMat.dispose();
  }
}
