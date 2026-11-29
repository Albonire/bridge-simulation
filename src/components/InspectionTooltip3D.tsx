import React from 'react';
import { X } from 'lucide-react';
import { InspectedElementSnapshot } from '../simulation/inspection';

interface InspectionTooltip3DProps {
  data: InspectedElementSnapshot | null;
  boxRef: React.RefObject<HTMLDivElement | null>;
  connectorLineRef: React.RefObject<SVGLineElement | null>;
  connectorDotRef: React.RefObject<SVGCircleElement | null>;
  onClose: () => void;
}

export const InspectionTooltip3D: React.FC<InspectionTooltip3DProps> = ({
  data,
  boxRef,
  connectorLineRef,
  connectorDotRef,
  onClose,
}) => {
  if (!data) return null;

  const isTension = data.regime === 'Tracción';
  const isCompression = data.regime === 'Compresión';
  const isFailed = data.failed || data.regime === 'Fractura' || data.regime === 'Pandeo';

  const accentHex = isFailed
    ? '#c81d18'
    : isCompression
      ? '#d94826'
      : isTension
        ? '#1468bd'
        : '#5a6b7c';

  const regimeBadgeClass = isFailed
    ? 'bg-[#fde8e8] text-[#b91c1c] border-[#f5b7b7]'
    : isCompression
      ? 'bg-[#fff0e6] text-[#c2410c] border-[#f4c6a8]'
      : isTension
        ? 'bg-[#e6f1fc] text-[#0f4c8a] border-[#b4d2f0]'
        : 'bg-[#e9eef3] text-[#475569] border-[#cbd5e1]';

  const signStress = data.stressMpa > 0.05 ? '+' : '';
  const signForce = data.axialForceKn > 0.05 ? '+' : '';
  const utilClamped = Math.max(0, Math.min(100, data.utilizationPercent));

  return (
    <div
      className="pointer-events-none fixed inset-0 z-15 overflow-hidden select-none"
      aria-live="polite"
    >
      {/* Crisp 3D-projected SVG leader stem tying the floating card straight to the highlighted structural node */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        aria-hidden="true"
      >
        <line
          ref={connectorLineRef}
          x1={-100}
          y1={-100}
          x2={-100}
          y2={-100}
          stroke={accentHex}
          strokeWidth={1.6}
          strokeDasharray="3 2"
          strokeOpacity={0.85}
        />
        <circle
          ref={connectorDotRef}
          cx={-100}
          cy={-100}
          r={4}
          fill="#ffffff"
          stroke={accentHex}
          strokeWidth={2}
        />
      </svg>

      {/* 3D-anchored compact industrial inspection readout (positioned via transform at 60fps with zero React rerenders) */}
      <div
        ref={boxRef}
        role="region"
        aria-label="Inspección de elemento estructural"
        data-testid="inspection-tooltip-3d"
        data-member-id={data.memberId}
        data-node-id={data.nodeId}
        style={{
          transform: 'translate3d(-9999px, -9999px, 0)',
          willChange: 'transform',
        }}
        className="pointer-events-auto absolute top-0 left-0 w-[238px] sm:w-[252px] overflow-hidden rounded-[4px] border border-[#9db0c3] bg-[#f5f7f9]/96 shadow-[0_8px_24px_rgba(14,24,36,0.24)] text-[#162029]"
      >
        <div
          className="h-[2.5px] w-full"
          style={{ backgroundColor: accentHex }}
          aria-hidden="true"
        />

        {/* Element header */}
        <div className="flex items-start justify-between gap-2 border-b border-[#d6dfe7] bg-[#ecf1f6]/90 px-2.5 py-1.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[12px] font-bold tracking-tight text-[#14202c]">
                {data.categoryLabel}
              </span>
              <span className="shrink-0 rounded-[2px] bg-[#dde5ee] px-1 py-[1px] font-mono text-[10px] font-semibold text-[#293948]">
                {data.memberCode}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] font-medium text-[#465666]">
              <span
                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: accentHex }}
                aria-hidden="true"
              />
              <span className="truncate">
                Nodo <strong className="font-mono text-[#172430]">{data.nodeCode}</strong> ·{' '}
                {data.nodeLabel}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar inspección"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] text-[#526272] hover:bg-[#dce4ec] hover:text-[#14202c] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Exact real-time Stress & Force metrics */}
        <div className="px-2.5 py-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-[3px] border border-[#dce4ec] bg-white/85 px-2 py-1.5">
              <div className="text-[10px] font-semibold tracking-tight text-[#526273]">
                Tensión (σ)
              </div>
              <div
                data-testid="inspection-stress-mpa"
                className="mt-0.5 font-mono text-[13px] font-bold tabular-nums text-[#141e27]"
              >
                {signStress}
                {data.stressMpa.toFixed(1)}{' '}
                <span className="text-[10.5px] font-semibold text-[#4e5f70]">MPa</span>
              </div>
            </div>

            <div className="rounded-[3px] border border-[#dce4ec] bg-white/85 px-2 py-1.5">
              <div className="text-[10px] font-semibold tracking-tight text-[#526273]">
                Fuerza axial
              </div>
              <div
                data-testid="inspection-force-kn"
                className="mt-0.5 font-mono text-[13px] font-bold tabular-nums text-[#141e27]"
              >
                {signForce}
                {data.axialForceKn.toFixed(1)}{' '}
                <span className="text-[10.5px] font-semibold text-[#4e5f70]">kN</span>
              </div>
            </div>
          </div>

          {/* Utilization bar + regime + node deflection */}
          <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px]">
            <span
              data-testid="inspection-regime"
              className={`inline-flex items-center rounded-[2px] border px-1.5 py-[1px] font-semibold ${regimeBadgeClass}`}
            >
              {data.regime}
            </span>
            <span className="font-mono font-semibold tabular-nums text-[#334352]">
              δ {data.nodeDeflectionMm.toFixed(1)} mm
            </span>
          </div>

          <div className="mt-1.5">
            <div className="flex items-center justify-between text-[10px] font-medium text-[#526273]">
              <span>Uso ({data.allowableMpa.toFixed(0)} MPa lím.)</span>
              <span
                data-testid="inspection-util-pct"
                className="font-mono font-bold tabular-nums text-[#182430]"
              >
                {Math.min(999, data.utilizationPercent).toFixed(1)} %
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-[2px] bg-[#dbe3eb]">
              <div
                className="h-full transition-[width] duration-100"
                style={{
                  width: `${utilClamped}%`,
                  backgroundColor: accentHex,
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
