import { sampleRiverSurface, computeWaterBodyForces } from './waterPhysics';

export type MaterialId = 'a36' | 'high_strength' | 'aluminum';

export type StructuralStatus = 'Estable' | 'Alerta' | 'Falla';

export type MemberCategory =
  | 'bottom_chord'
  | 'top_chord'
  | 'diagonal'
  | 'floor_beam'
  | 'top_strut'
  | 'upper_bracing'
  | 'lower_bracing'
  | 'portal_strut';

export interface MaterialSpec {
  id: MaterialId;
  label: string;
  shortLabel: string;
  /** Young's modulus in Pa */
  E: number;
  /** Yield stress in Pa */
  yieldStress: number;
  /** Density in kg/m³ */
  density: number;
}

export const MATERIALS: Record<MaterialId, MaterialSpec> = {
  a36: {
    id: 'a36',
    label: 'Acero A36',
    shortLabel: 'Acero A36',
    E: 200e9,
    yieldStress: 250e6,
    density: 7850,
  },
  high_strength: {
    id: 'high_strength',
    label: 'Acero Alta Resistencia',
    shortLabel: 'Alta Resist.',
    E: 210e9,
    yieldStress: 460e6,
    density: 7850,
  },
  aluminum: {
    id: 'aluminum',
    label: 'Aluminio',
    shortLabel: 'Aluminio',
    E: 69e9,
    yieldStress: 165e6,
    density: 2700,
  },
};

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrussNode {
  id: number;
  /** Initial undeformed coordinates in meters */
  rest: Vec3;
  /** Physical displacement in meters (exact engineering scale) */
  disp: Vec3;
  /** Visual world position in meters (with calibrated visual deflection scale or collapse) */
  pos: Vec3;
  /** Velocity used during dynamic modal oscillation and collapse (m/s) */
  vel: Vec3;
  /** Support constraints */
  fixedX: boolean;
  fixedY: boolean;
  fixedZ: boolean;
  /** Structural plane tag */
  side: 'left' | 'right';
  tier: 'bottom' | 'top';
  indexAlongSpan: number;
  /** Lumped nodal mass in kg */
  mass: number;
}

export interface TrussMember {
  id: number;
  nodeA: number;
  nodeB: number;
  category: MemberCategory;
  /** Rest length in meters */
  restLength: number;
  /** Cross-sectional area in m² */
  area: number;
  /** Minimum moment of inertia in m⁴ (for Euler buckling check) */
  inertia: number;
  /** Axial force in Newtons (+ tension, - compression) */
  axialForce: number;
  /** Axial stress in Pa (+ tension, - compression) */
  stress: number;
  /** Signed utilization ratio: +1.0 = yield tension, -1.0 = yield/buckling compression */
  signedUtilization: number;
  /** Absolute utilization ratio (0..∞, >= 1.0 triggers failure) */
  utilization: number;
  /** Accumulated permanent plastic damage ratio (0..1) when stressed in 85..100% plastic range */
  plasticDamage: number;
  /** Failure state */
  failed: boolean;
  failureMode: 'none' | 'tension' | 'buckling';
  /** Progress of visual rupture/buckling (0..1) */
  failureProgress: number;
  /** Out-of-plane buckling direction sign (+1 or -1) */
  buckleDir: number;
  /** Effective tangent stiffness factor (1.0 elastic, softens in plastic zone, drops near 0 when failed) */
  stiffnessFactor: number;
}

export interface SimulationParams {
  /** Truck load weight in metric tons (5..150) */
  loadTons: number;
  /** Normalized longitudinal position of truck along span (0..1) */
  loadPosition: number;
  /** Lateral wind speed in km/h (0..140) */
  windKmh: number;
  /** Structural material ID */
  material: MaterialId;
  /** Optional truck speed in m/s for dynamic axle impact allowance */
  truckSpeedMs?: number;
}

export interface FailureEvent {
  x: number;
  y: number;
  z: number;
  mode: 'tension' | 'buckling';
}

export interface SimulationTelemetry {
  /** Maximum physical vertical/total deflection in millimeters */
  maxDeflectionMm: number;
  /** Maximum stress utilization percentage (0..200+) */
  maxStressPercent: number;
  /** Structural health status */
  status: StructuralStatus;
  /** Number of failed bars */
  failedMembers: number;
  /** Whether global collapse physics is active */
  collapsed: boolean;
  /** Roller bearing horizontal displacement in meters (visual scale) */
  rollerShiftX: number;
}

// Bridge geometric constants (meters)
export const SPAN_LENGTH = 48.0;
export const NUM_BAYS = 8;
export const BAY_LENGTH = SPAN_LENGTH / NUM_BAYS; // 6.0 m
export const BRIDGE_WIDTH = 7.6; // z = -3.8 and +3.8
export const HALF_WIDTH = BRIDGE_WIDTH / 2;
export const TRUSS_HEIGHT = 5.4;
export const WATER_LEVEL_Y = -11.5;

// Visual exaggeration for elastic deflections so 15-60mm is clearly legible on a 48m bridge
export const ELASTIC_VISUAL_SCALE = 7.5;

/**
 * Cross-section library calibrated so that:
 * - Acero A36 (250 MPa) is Estable at 45t (~43%), Alerta at 110-130t (~78-88%), Falla at 142-150t (+ wind)
 * - Acero Alta Resistencia (460 MPa) survives 150t safely (~54-66%)
 * - Aluminio (E=69 GPa, fy=165 MPa) shows ~2.5-3x larger elastic deflection and fails around 98-110t
 */
const SECTION_PROPS: Record<MemberCategory, { area: number; inertia: number }> = {
  bottom_chord: { area: 0.0065, inertia: 0.00018 },
  top_chord: { area: 0.0061, inertia: 0.00015 },
  diagonal: { area: 0.0047, inertia: 0.000095 },
  floor_beam: { area: 0.0074, inertia: 0.00017 },
  top_strut: { area: 0.0044, inertia: 0.000078 },
  upper_bracing: { area: 0.0036, inertia: 0.000060 },
  lower_bracing: { area: 0.0038, inertia: 0.000064 },
  portal_strut: { area: 0.0044, inertia: 0.000080 },
};

export class WarrenTrussEngine {
  public nodes: TrussNode[] = [];
  public members: TrussMember[] = [];
  public bottomLeftIds: number[] = [];
  public bottomRightIds: number[] = [];
  public topLeftIds: number[] = [];
  public topRightIds: number[] = [];

  public elapsed = 0;
  public collapsed = false;
  public collapseTime = 0;
  private failureCooldown = 0;

  /** Queued structural rupture events consumed by the 3D renderer for localized sparks/dust */
  public pendingFailureEvents: FailureEvent[] = [];
  /** Queued water splash positions when collapsing members hit the river surface */
  public pendingSplashEvents: Vec3[] = [];
  private nodeSplashed: boolean[] = [];

  // Dynamic modal oscillation state for smooth elastic bounce & aeroelastic wind flutter
  private smoothDisp: Float64Array;
  private smoothVel: Float64Array;
  // Reusable linear solver buffers (zero GC per step)
  private dofCount = 0;
  private K: Float64Array;
  private F: Float64Array;
  private U: Float64Array;
  private augA: Float64Array;
  private augB: Float64Array;

  public telemetry: SimulationTelemetry = {
    maxDeflectionMm: 0,
    maxStressPercent: 0,
    status: 'Estable',
    failedMembers: 0,
    collapsed: false,
    rollerShiftX: 0,
  };

  constructor() {
    this.buildTopology();
    this.dofCount = this.nodes.length * 3;
    this.smoothDisp = new Float64Array(this.dofCount);
    this.smoothVel = new Float64Array(this.dofCount);
    this.K = new Float64Array(this.dofCount * this.dofCount);
    this.F = new Float64Array(this.dofCount);
    this.U = new Float64Array(this.dofCount);
    this.augA = new Float64Array(this.dofCount * this.dofCount);
    this.augB = new Float64Array(this.dofCount);
    this.nodeSplashed = new Array(this.nodes.length).fill(false);
  }

  private buildTopology(): void {
    this.nodes = [];
    this.members = [];
    this.bottomLeftIds = [];
    this.bottomRightIds = [];
    this.topLeftIds = [];
    this.topRightIds = [];

    const addNode = (
      x: number,
      y: number,
      z: number,
      side: 'left' | 'right',
      tier: 'bottom' | 'top',
      indexAlongSpan: number,
      fixedX: boolean,
      fixedY: boolean,
      fixedZ: boolean
    ): number => {
      const id = this.nodes.length;
      this.nodes.push({
        id,
        rest: { x, y, z },
        disp: { x: 0, y: 0, z: 0 },
        pos: { x, y, z },
        vel: { x: 0, y: 0, z: 0 },
        fixedX,
        fixedY,
        fixedZ,
        side,
        tier,
        indexAlongSpan,
        mass: tier === 'bottom' ? 4200 : 2100,
      });
      return id;
    };

    // 9 bottom nodes per side (x = -24, -18, ..., +24)
    for (let i = 0; i <= NUM_BAYS; i++) {
      const x = -SPAN_LENGTH / 2 + i * BAY_LENGTH;
      const isLeftSupport = i === 0;
      const isRightSupport = i === NUM_BAYS;

      // Left support: fixed pin (X, Y, Z constrained)
      // Right support: roller bearing (Y, Z constrained, X free for thermal/elastic expansion)
      const fixX = isLeftSupport;
      const fixY = isLeftSupport || isRightSupport;
      const fixZ = isLeftSupport || isRightSupport;

      this.bottomLeftIds.push(addNode(x, 0, -HALF_WIDTH, 'left', 'bottom', i, fixX, fixY, fixZ));
      this.bottomRightIds.push(addNode(x, 0, HALF_WIDTH, 'right', 'bottom', i, fixX, fixY, fixZ));
    }

    // 8 staggered top nodes per side (x = -21, -15, ..., +21) — classic Warren geometry
    for (let j = 0; j < NUM_BAYS; j++) {
      const x = -SPAN_LENGTH / 2 + (j + 0.5) * BAY_LENGTH;
      this.topLeftIds.push(addNode(x, TRUSS_HEIGHT, -HALF_WIDTH, 'left', 'top', j, false, false, false));
      this.topRightIds.push(addNode(x, TRUSS_HEIGHT, HALF_WIDTH, 'right', 'top', j, false, false, false));
    }

    const addMember = (nodeA: number, nodeB: number, category: MemberCategory): void => {
      const a = this.nodes[nodeA].rest;
      const b = this.nodes[nodeB].rest;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const restLength = Math.hypot(dx, dy, dz);
      const sec = SECTION_PROPS[category];
      const id = this.members.length;
      this.members.push({
        id,
        nodeA,
        nodeB,
        category,
        restLength,
        area: sec.area,
        inertia: sec.inertia,
        axialForce: 0,
        stress: 0,
        signedUtilization: 0,
        utilization: 0,
        plasticDamage: 0,
        failed: false,
        failureMode: 'none',
        failureProgress: 0,
        buckleDir: id % 2 === 0 ? 1 : -1,
        stiffnessFactor: 1.0,
      });
    };

    // 1. Lower chords (8 per side)
    for (let i = 0; i < NUM_BAYS; i++) {
      addMember(this.bottomLeftIds[i], this.bottomLeftIds[i + 1], 'bottom_chord');
      addMember(this.bottomRightIds[i], this.bottomRightIds[i + 1], 'bottom_chord');
    }

    // 2. Upper chords (7 per side)
    for (let j = 0; j < NUM_BAYS - 1; j++) {
      addMember(this.topLeftIds[j], this.topLeftIds[j + 1], 'top_chord');
      addMember(this.topRightIds[j], this.topRightIds[j + 1], 'top_chord');
    }

    // 3. Warren diagonals (16 per side: ascending and descending legs)
    for (let j = 0; j < NUM_BAYS; j++) {
      addMember(this.bottomLeftIds[j], this.topLeftIds[j], 'diagonal');
      addMember(this.topLeftIds[j], this.bottomLeftIds[j + 1], 'diagonal');

      addMember(this.bottomRightIds[j], this.topRightIds[j], 'diagonal');
      addMember(this.topRightIds[j], this.bottomRightIds[j + 1], 'diagonal');
    }

    // 4. Transverse floor beams under deck (9)
    for (let i = 0; i <= NUM_BAYS; i++) {
      addMember(this.bottomLeftIds[i], this.bottomRightIds[i], 'floor_beam');
    }

    // 5. Transverse top struts (8)
    for (let j = 0; j < NUM_BAYS; j++) {
      addMember(this.topLeftIds[j], this.topRightIds[j], 'top_strut');
    }

    // 6. Upper lateral X-bracing (7 bays × 2 diagonals = 14)
    for (let j = 0; j < NUM_BAYS - 1; j++) {
      addMember(this.topLeftIds[j], this.topRightIds[j + 1], 'upper_bracing');
      addMember(this.topRightIds[j], this.topLeftIds[j + 1], 'upper_bracing');
    }

    // 7. Lower lateral X-bracing under deck (8 bays × 2 diagonals = 16)
    for (let i = 0; i < NUM_BAYS; i++) {
      addMember(this.bottomLeftIds[i], this.bottomRightIds[i + 1], 'lower_bracing');
      addMember(this.bottomRightIds[i], this.bottomLeftIds[i + 1], 'lower_bracing');
    }

    // 8. End portal lateral X-bracing (connects inclined end posts transversely for lateral wind rigidity)
    addMember(this.bottomLeftIds[0], this.topRightIds[0], 'portal_strut');
    addMember(this.bottomRightIds[0], this.topLeftIds[0], 'portal_strut');
    addMember(this.bottomLeftIds[NUM_BAYS], this.topRightIds[NUM_BAYS - 1], 'portal_strut');
    addMember(this.bottomRightIds[NUM_BAYS], this.topLeftIds[NUM_BAYS - 1], 'portal_strut');
  }

  public reset(): void {
    this.elapsed = 0;
    this.collapsed = false;
    this.collapseTime = 0;
    this.failureCooldown = 0;
    this.smoothDisp.fill(0);
    this.smoothVel.fill(0);
    this.pendingFailureEvents.length = 0;
    this.pendingSplashEvents.length = 0;
    this.nodeSplashed.fill(false);

    for (const node of this.nodes) {
      node.disp.x = 0;
      node.disp.y = 0;
      node.disp.z = 0;
      node.pos.x = node.rest.x;
      node.pos.y = node.rest.y;
      node.pos.z = node.rest.z;
      node.vel.x = 0;
      node.vel.y = 0;
      node.vel.z = 0;
    }

    for (const m of this.members) {
      m.axialForce = 0;
      m.stress = 0;
      m.signedUtilization = 0;
      m.utilization = 0;
      m.plasticDamage = 0;
      m.failed = false;
      m.failureMode = 'none';
      m.failureProgress = 0;
      m.stiffnessFactor = 1.0;
    }

    this.telemetry = {
      maxDeflectionMm: 0,
      maxStressPercent: 0,
      status: 'Estable',
      failedMembers: 0,
      collapsed: false,
      rollerShiftX: 0,
    };
  }

  /**
   * Computes allowable compressive stress using Euler / Johnson inelastic column buckling curve.
   */
  public computeCompressiveLimit(member: TrussMember, mat: MaterialSpec): number {
    // Effective length factor K = 0.85 for gusseted bolted truss joints
    const kL = 0.85 * member.restLength;
    const sigmaEuler = (Math.PI * Math.PI * mat.E * member.inertia) / (member.area * kL * kL);
    if (sigmaEuler >= 0.5 * mat.yieldStress) {
      return Math.min(mat.yieldStress, mat.yieldStress * (1 - mat.yieldStress / (4 * sigmaEuler)));
    }
    return Math.max(0.15 * mat.yieldStress, sigmaEuler);
  }

  private recordMemberFailure(m: TrussMember, mode: 'tension' | 'buckling'): void {
    if (m.failed) return;
    m.failed = true;
    m.failureMode = mode;
    m.stiffnessFactor = 0.025;
    m.failureProgress = 0.22;
    const a = this.nodes[m.nodeA].pos;
    const b = this.nodes[m.nodeB].pos;
    this.pendingFailureEvents.push({
      x: 0.5 * (a.x + b.x),
      y: 0.5 * (a.y + b.y),
      z: 0.5 * (a.z + b.z),
      mode,
    });
  }

  /**
   * Advances structural simulation by dt seconds.
   */
  public step(dt: number, params: SimulationParams): SimulationTelemetry {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    this.elapsed += safeDt;

    const mat = MATERIALS[params.material];

    if (this.collapsed) {
      this.stepCollapsePhysics(safeDt, params);
      return this.telemetry;
    }

    // 1. Assemble nodal forces (dead weight + dynamic truck axles + lateral wind + gusts)
    this.assembleForces(params, mat);

    // 2. Assemble 3D global stiffness matrix K (incorporating elasto-plastic softening) and solve K * U = F
    const solved = this.solveDirectStiffness(mat);

    if (!solved) {
      this.enterCollapseState();
      this.stepCollapsePhysics(safeDt, params);
      return this.telemetry;
    }

    // 3. Apply snappy damped second-order dynamic modal response + coupled aeroelastic wind flutter
    const omegaRatio = Math.sqrt((mat.E / mat.density) / (200e9 / 7850));
    const naturalFreq = 16.5 * omegaRatio; // rad/s
    const damping = 13.5 * omegaRatio;
    const windSpeedMs = params.windKmh / 3.6;

    // Coupled vortex-shedding lateral sway + subtle torsional twist between windward/leeward trusses
    const windFreq = 2.6 + (params.windKmh / 140) * 4.1; // rad/s
    const windSwayAmp = 0.0000105 * windSpeedMs * windSpeedMs * (200e9 / mat.E);
    const torsionAmp = 0.0000032 * windSpeedMs * windSpeedMs * (200e9 / mat.E);

    let maxDeflectionM = 0;
    const modalSubsteps = 4;
    const modalDt = safeDt / modalSubsteps;

    for (let i = 0; i < this.nodes.length; i++) {
      const node = this.nodes[i];
      const baseIdx = i * 3;
      const targetX = this.U[baseIdx];
      let targetY = this.U[baseIdx + 1];
      let targetZ = this.U[baseIdx + 2];

      if (windSpeedMs > 1) {
        const spanNorm = (node.rest.x + SPAN_LENGTH / 2) / SPAN_LENGTH;
        const modeShape = Math.sin(Math.PI * spanNorm);
        const topBoost = node.tier === 'top' ? 1.38 : 0.85;
        const sidePhase = node.side === 'left' ? 0 : 0.35;
        const gustWave =
          Math.sin(this.elapsed * windFreq + sidePhase) * 0.65 +
          Math.sin(this.elapsed * windFreq * 1.73 + 0.9) * 0.35;

        if (!node.fixedZ) {
          targetZ += windSwayAmp * modeShape * topBoost * gustWave;
        }
        // Subtle aeroelastic deck roll / torsion at high wind speeds (> 60 km/h)
        if (!node.fixedY && params.windKmh > 55) {
          const sideSign = node.side === 'right' ? 1 : -1;
          targetY += torsionAmp * modeShape * sideSign * Math.cos(this.elapsed * windFreq * 1.25);
        }
      }

      const targets = [targetX, targetY, targetZ];
      for (let c = 0; c < 3; c++) {
        const idx = baseIdx + c;
        let curr = this.smoothDisp[idx];
        let vel = this.smoothVel[idx];
        for (let s = 0; s < modalSubsteps; s++) {
          const acc = naturalFreq * naturalFreq * (targets[c] - curr) - damping * vel;
          vel += acc * modalDt;
          curr += vel * modalDt;
        }
        this.smoothVel[idx] = Math.max(-6, Math.min(6, vel));
        this.smoothDisp[idx] = Math.max(-2, Math.min(2, curr));
      }

      node.disp.x = node.fixedX ? 0 : this.smoothDisp[baseIdx];
      node.disp.y = node.fixedY ? 0 : this.smoothDisp[baseIdx + 1];
      node.disp.z = node.fixedZ ? 0 : this.smoothDisp[baseIdx + 2];

      const deflMag = Math.hypot(node.disp.y, node.disp.z * 0.5);
      if (deflMag > maxDeflectionM) {
        maxDeflectionM = deflMag;
      }

      node.pos.x = node.rest.x + node.disp.x * ELASTIC_VISUAL_SCALE;
      node.pos.y = node.rest.y + node.disp.y * ELASTIC_VISUAL_SCALE;
      node.pos.z = node.rest.z + node.disp.z * ELASTIC_VISUAL_SCALE;
    }

    // 4. Evaluate axial forces, elasto-plastic yielding softening, and progressive failure
    let maxUtil = 0;
    let failedCount = 0;
    let worstNewFailure: TrussMember | null = null;
    let worstNewUtil = 1.0;

    for (const m of this.members) {
      const a = this.nodes[m.nodeA];
      const b = this.nodes[m.nodeB];

      if (m.failed) {
        failedCount++;
        m.failureProgress = Math.min(1, m.failureProgress + safeDt * 3.4);
        m.stiffnessFactor = Math.max(0.015, m.stiffnessFactor - safeDt * 2.5);
        m.utilization = Math.max(m.utilization, 1.05);
        maxUtil = Math.max(maxUtil, m.utilization);
        continue;
      }

      const dx0 = b.rest.x - a.rest.x;
      const dy0 = b.rest.y - a.rest.y;
      const dz0 = b.rest.z - a.rest.z;
      const lx = dx0 / m.restLength;
      const ly = dy0 / m.restLength;
      const lz = dz0 / m.restLength;

      const dux = b.disp.x - a.disp.x;
      const duy = b.disp.y - a.disp.y;
      const duz = b.disp.z - a.disp.z;
      const elongation = lx * dux + ly * duy + lz * duz;

      const strain = elongation / m.restLength;
      // Elastic trial stress (used to measure true demand against yield/buckling envelope)
      const stress = mat.E * strain * (0.65 + 0.35 * m.stiffnessFactor);
      const force = stress * m.area;

      m.axialForce = force;
      m.stress = stress;

      const limit = stress >= 0 ? mat.yieldStress : this.computeCompressiveLimit(m, mat);
      const signedUtil = stress / limit;
      const absUtil = Math.abs(signedUtil);

      // Elasto-plastic bilinear softening when stress enters 86%..100% of limit
      if (absUtil > 0.86 && absUtil < 1.0) {
        const plasticFrac = (absUtil - 0.86) / 0.14; // 0..1
        m.plasticDamage = Math.min(0.45, Math.max(m.plasticDamage, plasticFrac * 0.45));
        m.stiffnessFactor = 1.0 - m.plasticDamage * 0.55;
      } else if (m.plasticDamage > 0 && absUtil <= 0.86) {
        // Elastic unloading retains slight permanent stiffness degradation until bridge reset
        m.stiffnessFactor = Math.min(1.0, 1.0 - m.plasticDamage * 0.35);
      }

      m.signedUtilization = signedUtil;
      m.utilization = absUtil;

      if (absUtil > maxUtil) {
        maxUtil = absUtil;
      }

      if (absUtil >= 1.0 && absUtil > worstNewUtil) {
        worstNewUtil = absUtil;
        worstNewFailure = m;
      }
    }

    // Trigger progressive member failure (cascade failing bars smoothly across frames)
    this.failureCooldown = Math.max(0, this.failureCooldown - safeDt);
    if (worstNewFailure && this.failureCooldown <= 0) {
      this.recordMemberFailure(
        worstNewFailure,
        worstNewFailure.stress >= 0 ? 'tension' : 'buckling'
      );
      failedCount++;
      this.failureCooldown = 0.075;
    }

    // Check if progressive failure has cascaded into global collapse
    const primaryFailed = this.members.filter(
      (m) =>
        m.failed &&
        (m.category === 'bottom_chord' ||
          m.category === 'top_chord' ||
          m.category === 'diagonal')
    ).length;

    if (primaryFailed >= 2 || failedCount >= 4 || maxDeflectionM > 0.32) {
      this.enterCollapseState();
    }

    const maxStressPercent = maxUtil * 100;
    let status: StructuralStatus = 'Estable';
    if (failedCount > 0 || maxStressPercent >= 100 || this.collapsed) {
      status = 'Falla';
    } else if (maxStressPercent >= 75) {
      status = 'Alerta';
    }

    const rollerNodeL = this.nodes[this.bottomLeftIds[NUM_BAYS]];
    const rollerNodeR = this.nodes[this.bottomRightIds[NUM_BAYS]];
    const rollerShiftX =
      0.5 * (rollerNodeL.pos.x - rollerNodeL.rest.x + (rollerNodeR.pos.x - rollerNodeR.rest.x));

    this.telemetry = {
      maxDeflectionMm: maxDeflectionM * 1000,
      maxStressPercent,
      status,
      failedMembers: failedCount,
      collapsed: this.collapsed,
      rollerShiftX,
    };

    return this.telemetry;
  }

  /**
   * Forces an immediate static equilibrium solve (useful on initial load and deterministic tests).
   */
  public solveStaticImmediate(params: SimulationParams): SimulationTelemetry {
    const mat = MATERIALS[params.material];
    this.assembleForces(params, mat);
    const solved = this.solveDirectStiffness(mat);
    if (!solved) {
      this.enterCollapseState();
      return this.telemetry;
    }

    for (let i = 0; i < this.nodes.length; i++) {
      const idx = i * 3;
      this.smoothDisp[idx] = this.U[idx];
      this.smoothDisp[idx + 1] = this.U[idx + 1];
      this.smoothDisp[idx + 2] = this.U[idx + 2];
      this.smoothVel[idx] = 0;
      this.smoothVel[idx + 1] = 0;
      this.smoothVel[idx + 2] = 0;
    }

    return this.step(0.016, params);
  }

  private assembleForces(params: SimulationParams, mat: MaterialSpec): void {
    this.F.fill(0);
    const g = 9.81;

    // 1. Dead weight of bridge deck & structural steel (~72t total, scales with material density)
    const steelWeightRatio = mat.density / 7850;
    const deckNodeDeadN = (2100 + 1300 * steelWeightRatio) * g;
    const topNodeDeadN = (850 * steelWeightRatio) * g;

    for (const node of this.nodes) {
      const idx = node.id * 3;
      this.F[idx + 1] -= node.tier === 'bottom' ? deckNodeDeadN : topNodeDeadN;
    }

    // 2. Heavy test truck live load distributed across 4 axles + AASHTO dynamic impact factor when moving
    const clampedPos = Math.max(0, Math.min(1, params.loadPosition));
    const truckCenterX = -SPAN_LENGTH / 2 + clampedPos * SPAN_LENGTH;
    const speedMs = Math.abs(params.truckSpeedMs ?? 0);
    // Subtle realistic dynamic impact amplification (up to +7.5% when driving across deck joints)
    const dynamicImpact =
      speedMs > 0.2
        ? 1.0 + Math.min(0.075, speedMs * 0.012) * (0.65 + 0.35 * Math.sin(this.elapsed * 14.0))
        : 1.0;
    const totalLoadN = params.loadTons * 1000 * g * dynamicImpact;

    const axleOffsets = [-3.6, -0.8, 1.4, 3.2];
    const axleShares = [0.14, 0.28, 0.30, 0.28];

    for (let a = 0; a < axleOffsets.length; a++) {
      const ax = truckCenterX + axleOffsets[a];
      if (ax < -SPAN_LENGTH / 2 || ax > SPAN_LENGTH / 2) continue;

      const bayFloat = (ax + SPAN_LENGTH / 2) / BAY_LENGTH;
      const bayIdx = Math.max(0, Math.min(NUM_BAYS - 1, Math.floor(bayFloat)));
      const frac = Math.max(0, Math.min(1, bayFloat - bayIdx));

      const axleForce = totalLoadN * axleShares[a];
      const fLeftEnd = axleForce * (1 - frac);
      const fRightEnd = axleForce * frac;

      const nL0 = this.bottomLeftIds[bayIdx];
      const nR0 = this.bottomRightIds[bayIdx];
      const nL1 = this.bottomLeftIds[bayIdx + 1];
      const nR1 = this.bottomRightIds[bayIdx + 1];

      this.F[nL0 * 3 + 1] -= fLeftEnd * 0.5;
      this.F[nR0 * 3 + 1] -= fLeftEnd * 0.5;
      this.F[nL1 * 3 + 1] -= fRightEnd * 0.5;
      this.F[nR1 * 3 + 1] -= fRightEnd * 0.5;
    }

    // 3. Lateral aerodynamic wind drag (+Z) + gust harmonic
    const windMs = Math.max(0, params.windKmh) / 3.6;
    const qWind = 0.5 * 1.225 * windMs * windMs;
    const windGustFactor = 1.0 + 0.18 * Math.sin(this.elapsed * 2.1) + 0.1 * Math.cos(this.elapsed * 3.7);
    const nodalWindForce = qWind * 2.15 * 26.0 * windGustFactor;

    for (const node of this.nodes) {
      if (node.fixedZ) continue;
      const idx = node.id * 3;
      const shieldFactor = node.side === 'left' ? 1.16 : 0.72;
      const heightFactor = node.tier === 'top' ? 1.18 : 1.0;
      this.F[idx + 2] += nodalWindForce * shieldFactor * heightFactor;
    }

    // Wind drag + overturning couple on the tall ballast truck profile
    if (windMs > 1) {
      const truckBayFloat = (truckCenterX + SPAN_LENGTH / 2) / BAY_LENGTH;
      const bayIdx = Math.max(0, Math.min(NUM_BAYS - 1, Math.floor(truckBayFloat)));
      const frac = Math.max(0, Math.min(1, truckBayFloat - bayIdx));
      const truckWindForce = qWind * 1.65 * 28.0 * windGustFactor;
      const overturnDeltaY = truckWindForce * 0.32; // Wind pushes truck slightly heavier onto leeward (+Z) truss

      const nL0 = this.bottomLeftIds[bayIdx];
      const nR0 = this.bottomRightIds[bayIdx];
      const nL1 = this.bottomLeftIds[bayIdx + 1];
      const nR1 = this.bottomRightIds[bayIdx + 1];

      this.F[nL0 * 3 + 2] += truckWindForce * (1 - frac) * 0.5;
      this.F[nR0 * 3 + 2] += truckWindForce * (1 - frac) * 0.5;
      this.F[nL1 * 3 + 2] += truckWindForce * frac * 0.5;
      this.F[nR1 * 3 + 2] += truckWindForce * frac * 0.5;

      // Subtle overturning load transfer from windward (-Z) to leeward (+Z) truss
      this.F[nL0 * 3 + 1] += overturnDeltaY * (1 - frac);
      this.F[nR0 * 3 + 1] -= overturnDeltaY * (1 - frac);
      this.F[nL1 * 3 + 1] += overturnDeltaY * frac;
      this.F[nR1 * 3 + 1] -= overturnDeltaY * frac;
    }
  }

  private solveDirectStiffness(mat: MaterialSpec): boolean {
    const n = this.dofCount;
    this.K.fill(0);

    for (const m of this.members) {
      const a = this.nodes[m.nodeA].rest;
      const b = this.nodes[m.nodeB].rest;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const L = m.restLength;
      const c = [dx / L, dy / L, dz / L];
      const kBar = (mat.E * m.area * m.stiffnessFactor) / L;

      const idxA = m.nodeA * 3;
      const idxB = m.nodeB * 3;

      for (let r = 0; r < 3; r++) {
        for (let col = 0; col < 3; col++) {
          const val = kBar * c[r] * c[col];
          this.K[(idxA + r) * n + (idxA + col)] += val;
          this.K[(idxB + r) * n + (idxB + col)] += val;
          this.K[(idxA + r) * n + (idxB + col)] -= val;
          this.K[(idxB + r) * n + (idxA + col)] -= val;
        }
      }
    }

    const regStiff = mat.E * 1e-6;
    for (let i = 0; i < n; i++) {
      this.K[i * n + i] += regStiff;
    }

    this.augA.set(this.K);
    this.augB.set(this.F);

    for (const node of this.nodes) {
      const base = node.id * 3;
      const fixed = [node.fixedX, node.fixedY, node.fixedZ];
      for (let c = 0; c < 3; c++) {
        if (fixed[c]) {
          const dof = base + c;
          for (let j = 0; j < n; j++) {
            this.augA[dof * n + j] = 0;
            this.augA[j * n + dof] = 0;
          }
          this.augA[dof * n + dof] = 1;
          this.augB[dof] = 0;
        }
      }
    }

    const A = this.augA;
    const b = this.augB;

    for (let col = 0; col < n; col++) {
      let pivotRow = col;
      let maxVal = Math.abs(A[col * n + col]);
      for (let row = col + 1; row < n; row++) {
        const val = Math.abs(A[row * n + col]);
        if (val > maxVal) {
          maxVal = val;
          pivotRow = row;
        }
      }

      if (maxVal < 1e-4) {
        return false;
      }

      if (pivotRow !== col) {
        for (let j = col; j < n; j++) {
          const tmp = A[col * n + j];
          A[col * n + j] = A[pivotRow * n + j];
          A[pivotRow * n + j] = tmp;
        }
        const tmpB = b[col];
        b[col] = b[pivotRow];
        b[pivotRow] = tmpB;
      }

      const pivot = A[col * n + col];
      for (let row = col + 1; row < n; row++) {
        const factor = A[row * n + col] / pivot;
        if (factor === 0) continue;
        A[row * n + col] = 0;
        for (let j = col + 1; j < n; j++) {
          A[row * n + j] -= factor * A[col * n + j];
        }
        b[row] -= factor * b[col];
      }
    }

    for (let i = n - 1; i >= 0; i--) {
      let sum = b[i];
      for (let j = i + 1; j < n; j++) {
        sum -= A[i * n + j] * this.U[j];
      }
      const val = sum / A[i * n + i];
      if (!Number.isFinite(val) || Math.abs(val) > 5.0) {
        return false;
      }
      this.U[i] = val;
    }

    return true;
  }

  private enterCollapseState(): void {
    if (this.collapsed) return;
    this.collapsed = true;
    this.collapseTime = 0;

    let failSumX = 0;
    let failCount = 0;
    for (const m of this.members) {
      if (m.failed) {
        const a = this.nodes[m.nodeA].pos;
        const b = this.nodes[m.nodeB].pos;
        failSumX += 0.5 * (a.x + b.x);
        failCount++;
      }
    }
    const failCenterX = failCount > 0 ? failSumX / failCount : 0;

    for (const node of this.nodes) {
      if (node.fixedY) continue;
      const dist = Math.abs(node.rest.x - failCenterX);
      const weight = Math.max(0.22, 1.0 - dist / (SPAN_LENGTH * 0.65));
      node.vel.y = -2.1 * weight;
      // Asymmetric torsional roll & lateral drift during progressive collapse
      node.vel.z = (node.side === 'right' ? 0.52 : 0.16) * weight;
    }
  }

  /**
   * Coherent structural collapse physics (Position-Based Dynamics constraint relaxation)
   * keeps surviving steel triangles rigid while failed bars rupture/buckle and hinge into the river.
   */
  private stepCollapsePhysics(dt: number, params: SimulationParams): void {
    this.collapseTime += dt;
    const substeps = 4;
    const subDt = dt / substeps;
    const gravity = -9.81;
    const windAccelZ = ((params.windKmh / 140) ** 2) * 2.6;

    const clampedPos = Math.max(0, Math.min(1, params.loadPosition));
    const truckCenterX = -SPAN_LENGTH / 2 + clampedPos * SPAN_LENGTH;

    for (const m of this.members) {
      if (m.failed) {
        m.failureProgress = Math.min(1, m.failureProgress + dt * 2.8);
      }
    }

    for (let s = 0; s < substeps; s++) {
      for (const node of this.nodes) {
        if (node.fixedY) continue;

        const distTruck = Math.abs(node.rest.x - truckCenterX);
        const truckFactor =
          distTruck < 9 ? 1 + (params.loadTons / 95) * (1 - distTruck / 9) * 0.65 : 1;

        node.vel.y += gravity * truckFactor * subDt;
        node.vel.z += windAccelZ * subDt;

        const waterSample = sampleRiverSurface(
          node.pos.x,
          node.pos.z,
          this.elapsed,
          params.windKmh
        );

        // Detect first impact with animated river surface to trigger expanding physical splash waves
        if (node.pos.y <= waterSample.surfaceY + 0.15 && !this.nodeSplashed[node.id]) {
          this.nodeSplashed[node.id] = true;
          this.pendingSplashEvents.push({
            x: node.pos.x,
            y: waterSample.surfaceY + 0.05,
            z: node.pos.z,
          });
        }

        // Physical Archimedes buoyancy, quadratic hydrodynamic drag & downstream river current push
        const hydro = computeWaterBodyForces(node.pos.y, node.vel, waterSample, 0.55);
        if (hydro.submergedFraction > 0) {
          node.vel.x += hydro.ax * subDt;
          node.vel.y += hydro.ay * subDt;
          node.vel.z += hydro.az * subDt;
        } else {
          node.vel.x *= 0.996;
          node.vel.y *= 0.996;
          node.vel.z *= 0.996;
        }

        node.pos.x += node.vel.x * subDt;
        node.pos.y += node.vel.y * subDt;
        node.pos.z += node.vel.z * subDt;

        // Riverbed floor contact
        const riverbedY = WATER_LEVEL_Y - 1.5;
        if (node.pos.y < riverbedY) {
          node.pos.y = riverbedY;
          if (node.vel.y < 0) node.vel.y *= -0.14;
          node.vel.x *= 0.84;
          node.vel.z *= 0.84;
        }
      }

      const iterations = 6;
      for (let iter = 0; iter < iterations; iter++) {
        for (const m of this.members) {
          if (m.failed) continue;
          const a = this.nodes[m.nodeA];
          const b = this.nodes[m.nodeB];

          const dx = b.pos.x - a.pos.x;
          const dy = b.pos.y - a.pos.y;
          const dz = b.pos.z - a.pos.z;
          const dist = Math.hypot(dx, dy, dz) || 1e-6;
          const diff = dist - m.restLength;
          const strain = diff / m.restLength;

          // Cascade secondary member ruptures as collapse bends surviving truss bays
          if (Math.abs(strain) > 0.075 && this.collapseTime > 0.12) {
            this.recordMemberFailure(m, strain > 0 ? 'tension' : 'buckling');
            m.utilization = 1.48;
            m.signedUtilization = strain > 0 ? 1.48 : -1.48;
            continue;
          }

          const invMassA = a.fixedY ? 0 : 1 / a.mass;
          const invMassB = b.fixedY ? 0 : 1 / b.mass;
          const invSum = invMassA + invMassB;
          if (invSum === 0) continue;

          const corr = (diff / dist) * 0.74;
          const nx = dx * corr;
          const ny = dy * corr;
          const nz = dz * corr;

          if (!a.fixedY) {
            const wA = invMassA / invSum;
            a.pos.x += nx * wA;
            a.pos.y += ny * wA;
            a.pos.z += nz * wA;
          }
          if (!b.fixedY) {
            const wB = invMassB / invSum;
            b.pos.x -= nx * wB;
            b.pos.y -= ny * wB;
            b.pos.z -= nz * wB;
          }
        }
      }

      for (const node of this.nodes) {
        if (node.fixedX) node.pos.x = node.rest.x;
        if (node.fixedY) node.pos.y = node.rest.y;
        if (node.fixedZ) node.pos.z = node.rest.z;
      }
    }

    let maxDeflM = 0;
    for (const node of this.nodes) {
      const d = Math.hypot(node.pos.x - node.rest.x, node.pos.y - node.rest.y, node.pos.z - node.rest.z);
      if (d > maxDeflM) maxDeflM = d;
    }
    let failedCount = 0;
    for (const m of this.members) {
      if (m.failed) failedCount++;
    }

    this.telemetry = {
      maxDeflectionMm: maxDeflM * 1000,
      maxStressPercent: Math.max(118, this.telemetry.maxStressPercent),
      status: 'Falla',
      failedMembers: failedCount,
      collapsed: true,
      rollerShiftX: 0,
    };
  }

  /**
   * Computes deck surface elevation, longitudinal pitch, roll, and lateral Z offset at normalized x in [0, 1].
   */
  public sampleDeckTransform(normalizedPos: number): {
    x: number;
    y: number;
    z: number;
    pitchZ: number;
    rollX: number;
  } {
    const t = Math.max(0, Math.min(1, normalizedPos));
    const bayFloat = t * NUM_BAYS;
    const bayIdx = Math.max(0, Math.min(NUM_BAYS - 1, Math.floor(bayFloat)));
    const frac = bayFloat - bayIdx;

    const pL0 = this.nodes[this.bottomLeftIds[bayIdx]].pos;
    const pR0 = this.nodes[this.bottomRightIds[bayIdx]].pos;
    const pL1 = this.nodes[this.bottomLeftIds[bayIdx + 1]].pos;
    const pR1 = this.nodes[this.bottomRightIds[bayIdx + 1]].pos;

    const c0x = 0.5 * (pL0.x + pR0.x);
    const c0y = 0.5 * (pL0.y + pR0.y);
    const c0z = 0.5 * (pL0.z + pR0.z);

    const c1x = 0.5 * (pL1.x + pR1.x);
    const c1y = 0.5 * (pL1.y + pR1.y);
    const c1z = 0.5 * (pL1.z + pR1.z);

    const x = c0x + (c1x - c0x) * frac;
    const y = c0y + (c1y - c0y) * frac;
    const z = c0z + (c1z - c0z) * frac;

    const dx = c1x - c0x;
    const dy = c1y - c0y;
    const pitchZ = Math.atan2(dy, Math.max(0.5, dx));

    const leftY = pL0.y + (pL1.y - pL0.y) * frac;
    const rightY = pR0.y + (pR1.y - pR0.y) * frac;
    const rollX = Math.atan2(rightY - leftY, BRIDGE_WIDTH);

    return { x, y, z, pitchZ, rollX };
  }
}
