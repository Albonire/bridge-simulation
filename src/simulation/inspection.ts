import {
  MATERIALS,
  MaterialId,
  MemberCategory,
  NUM_BAYS,
  TrussMember,
  TrussNode,
  Vec3,
  WarrenTrussEngine,
} from './trussEngine';

export type InspectionRegime =
  | 'Tracción'
  | 'Compresión'
  | 'Neutro'
  | 'Fractura'
  | 'Pandeo';

export interface InspectedElementSnapshot {
  memberId: number;
  memberCode: string;
  category: MemberCategory;
  categoryLabel: string;
  nodeId: number;
  otherNodeId: number;
  nodeCode: string;
  nodeLabel: string;
  nodeDeflectionMm: number;
  /** Signed axial force in kN (+ tension, - compression) */
  axialForceKn: number;
  /** Signed axial stress in MPa (+ tension, - compression) */
  stressMpa: number;
  /** Allowable stress limit in MPa for current loading direction */
  allowableMpa: number;
  /** Absolute utilization percentage (0..200+) */
  utilizationPercent: number;
  regime: InspectionRegime;
  failed: boolean;
}

export interface ScreenAnchorPosition {
  x: number;
  y: number;
  visible: boolean;
  /** Optional projected screen coordinates of the highlighted node for visual connector */
  nodeX: number;
  nodeY: number;
}

export const MEMBER_CATEGORY_LABELS: Record<MemberCategory, string> = {
  bottom_chord: 'Cordón inferior',
  top_chord: 'Cordón superior',
  diagonal: 'Diagonal Warren',
  floor_beam: 'Travesaño inferior',
  top_strut: 'Puntal superior',
  upper_bracing: 'Arriostramiento sup.',
  lower_bracing: 'Arriostramiento inf.',
  portal_strut: 'Arriostramiento portal',
};

export function formatMemberCode(memberId: number): string {
  return `B-${String(memberId + 1).padStart(2, '0')}`;
}

export function formatNodeCode(nodeId: number): string {
  return `N-${String(nodeId + 1).padStart(2, '0')}`;
}

export function describeStructuralNode(node: TrussNode): string {
  const tierLabel = node.tier === 'top' ? 'Sup.' : 'Inf.';
  const sideLabel = node.side === 'left' ? 'Izq.' : 'Der.';

  if (node.tier === 'bottom' && node.indexAlongSpan === 0) {
    return `${tierLabel} ${sideLabel} · Apoyo fijo`;
  }
  if (node.tier === 'bottom' && node.indexAlongSpan === NUM_BAYS) {
    return `${tierLabel} ${sideLabel} · Rodillo`;
  }
  return `${tierLabel} ${sideLabel} · Tramo ${node.indexAlongSpan + 1}`;
}

/**
 * Selects which endpoint node of a clicked structural member is closer to the 3D hit point.
 */
export function selectClosestNodeForHit(
  member: TrussMember,
  nodeA: TrussNode,
  nodeB: TrussNode,
  hitPoint: Vec3
): { primaryNodeId: number; otherNodeId: number } {
  const dASq =
    (nodeA.pos.x - hitPoint.x) ** 2 +
    (nodeA.pos.y - hitPoint.y) ** 2 +
    (nodeA.pos.z - hitPoint.z) ** 2;
  const dBSq =
    (nodeB.pos.x - hitPoint.x) ** 2 +
    (nodeB.pos.y - hitPoint.y) ** 2 +
    (nodeB.pos.z - hitPoint.z) ** 2;

  if (dASq <= dBSq) {
    return { primaryNodeId: member.nodeA, otherNodeId: member.nodeB };
  }
  return { primaryNodeId: member.nodeB, otherNodeId: member.nodeA };
}

/**
 * Picks the highest-utilization connected member when a user clicks directly on a structural node (gusset plate).
 */
export function selectDominantMemberForNode(
  engine: WarrenTrussEngine,
  nodeId: number
): number | null {
  let bestId: number | null = null;
  let bestScore = -1;

  for (const m of engine.members) {
    if (m.nodeA !== nodeId && m.nodeB !== nodeId) continue;
    const primaryBonus =
      m.category === 'bottom_chord' || m.category === 'top_chord' || m.category === 'diagonal'
        ? 0.05
        : 0;
    const score = m.utilization + primaryBonus + (m.failed ? 2.0 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestId = m.id;
    }
  }
  return bestId;
}

/**
 * Builds an exact real-time engineering snapshot for the currently inspected member and highlighted node.
 */
export function buildInspectedElementSnapshot(
  engine: WarrenTrussEngine,
  memberId: number,
  highlightedNodeId: number,
  materialId: MaterialId
): InspectedElementSnapshot | null {
  const member = engine.members[memberId];
  if (!member) return null;

  const validNodeId =
    highlightedNodeId === member.nodeA || highlightedNodeId === member.nodeB
      ? highlightedNodeId
      : member.nodeA;
  const otherNodeId = validNodeId === member.nodeA ? member.nodeB : member.nodeA;
  const node = engine.nodes[validNodeId];
  if (!node) return null;

  const mat = MATERIALS[materialId];
  const axialForceKn = member.axialForce / 1000;
  const stressMpa = member.stress / 1e6;
  const allowablePa =
    member.stress >= 0 ? mat.yieldStress : engine.computeCompressiveLimit(member, mat);
  const allowableMpa = allowablePa / 1e6;
  const utilizationPercent = member.utilization * 100;

  let regime: InspectionRegime = 'Neutro';
  if (member.failed) {
    regime = member.failureMode === 'buckling' ? 'Pandeo' : 'Fractura';
  } else if (Math.abs(stressMpa) >= 0.4) {
    regime = stressMpa > 0 ? 'Tracción' : 'Compresión';
  }

  const nodeDeflectionMm = engine.collapsed
    ? Math.hypot(
        node.pos.x - node.rest.x,
        node.pos.y - node.rest.y,
        node.pos.z - node.rest.z
      ) * 1000
    : Math.hypot(node.disp.x, node.disp.y, node.disp.z) * 1000;

  return {
    memberId: member.id,
    memberCode: formatMemberCode(member.id),
    category: member.category,
    categoryLabel: MEMBER_CATEGORY_LABELS[member.category],
    nodeId: node.id,
    otherNodeId,
    nodeCode: formatNodeCode(node.id),
    nodeLabel: describeStructuralNode(node),
    nodeDeflectionMm,
    axialForceKn,
    stressMpa,
    allowableMpa,
    utilizationPercent,
    regime,
    failed: member.failed,
  };
}

/**
 * Computes clamped viewport coordinates for the 3D-anchored tooltip so it never clips off-screen
 * or collides with the top telemetry strip.
 */
export function computeClampedTooltipBox(
  anchorX: number,
  anchorY: number,
  viewportW: number,
  viewportH: number,
  tooltipW: number,
  tooltipH: number
): { left: number; top: number; placement: 'above' | 'below' } {
  const marginX = 12;
  const topSafe = viewportW < 640 ? 68 : 20;
  const bottomSafe = viewportW < 640 ? 78 : 20;
  const offset = 24;

  const halfW = tooltipW * 0.5;
  const left = Math.max(
    marginX,
    Math.min(Math.max(marginX, viewportW - tooltipW - marginX), anchorX - halfW)
  );

  let placement: 'above' | 'below' = 'above';
  let top = anchorY - tooltipH - offset;

  if (top < topSafe) {
    placement = 'below';
    top = anchorY + offset;
  }

  const maxTop = Math.max(topSafe, viewportH - tooltipH - bottomSafe);
  top = Math.max(topSafe, Math.min(maxTop, top));

  return { left, top, placement };
}
