import React from 'react';
import { SimulationTelemetry } from '../simulation/trussEngine';

interface TelemetryHudProps {
  telemetry: SimulationTelemetry;
  slowMoActive?: boolean;
  timeScale?: number;
}

export const TelemetryHud: React.FC<TelemetryHudProps> = ({
  telemetry,
  slowMoActive = false,
  timeScale = 1.0,
}) => {
  const statusColor =
    telemetry.status === 'Falla'
      ? 'text-[#b91c1c]'
      : telemetry.status === 'Alerta'
        ? 'text-[#b45309]'
        : 'text-[#15654e]';

  const statusAccentBar =
    telemetry.status === 'Falla'
      ? 'bg-[#c81d18]'
      : telemetry.status === 'Alerta'
        ? 'bg-[#d97706]'
        : 'bg-[#1e7a74]';

  const stressColor =
    telemetry.maxStressPercent >= 100
      ? 'text-[#b91c1c]'
      : telemetry.maxStressPercent >= 75
        ? 'text-[#b45309]'
        : 'text-[#18212a]';

  return (
    <aside
      aria-label="Telemetría estructural"
      data-testid="telemetry-hud"
      data-status={telemetry.status}
      data-slowmo={slowMoActive ? 'active' : 'off'}
      className="pointer-events-none fixed top-3 left-3 right-3 sm:top-5 sm:left-5 sm:right-auto z-10 select-none"
      style={{ marginTop: 'env(safe-area-inset-top)' }}
    >
      <div className="overflow-hidden rounded-[4px] bg-[#f5f7f9]/92 border border-[#bcc7d2] shadow-[0_3px_14px_rgba(16,26,36,0.12)]">
        {/* Hairline precision status bar */}
        <div className={`h-[2.5px] w-full transition-colors duration-200 ${statusAccentBar}`} aria-hidden="true" />

        {/* Mobile: compact 3-column horizontal strip; Desktop: discrete stacked precision readout */}
        <div className="grid grid-cols-3 divide-x divide-[#d7dfe7] sm:flex sm:flex-col sm:divide-x-0 sm:divide-y sm:divide-[#dce3ea]">
          {/* 1. Deflexión máxima */}
          <div className="flex flex-col items-start justify-center px-2.5 py-1.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6 sm:px-3.5 sm:py-2">
            <span className="text-[10.5px] sm:text-[12px] font-semibold tracking-tight text-[#4b5866] leading-tight">
              <span className="sm:hidden">Deflexión</span>
              <span className="hidden sm:inline">Deflexión máxima</span>
            </span>
            <span
              data-testid="telemetry-deflection"
              className="font-mono text-[13px] sm:text-[14px] font-semibold tabular-nums text-[#151e27] leading-tight mt-0.5 sm:mt-0"
            >
              {telemetry.maxDeflectionMm.toFixed(1)} mm
            </span>
          </div>

          {/* 2. Esfuerzo máximo */}
          <div className="flex flex-col items-start justify-center px-2.5 py-1.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6 sm:px-3.5 sm:py-2">
            <span className="text-[10.5px] sm:text-[12px] font-semibold tracking-tight text-[#4b5866] leading-tight">
              <span className="sm:hidden">Esfuerzo</span>
              <span className="hidden sm:inline">Esfuerzo máximo</span>
            </span>
            <span
              data-testid="telemetry-stress"
              className={`font-mono text-[13px] sm:text-[14px] font-semibold tabular-nums leading-tight mt-0.5 sm:mt-0 ${stressColor}`}
            >
              {Math.min(999, telemetry.maxStressPercent).toFixed(1)} %
            </span>
          </div>

          {/* 3. Estado */}
          <div className="flex flex-col items-start justify-center px-2.5 py-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-3.5 sm:py-2">
            <span className="text-[10.5px] sm:text-[12px] font-semibold tracking-tight text-[#4b5866] leading-tight">
              Estado
            </span>
            <span
              data-testid="telemetry-status"
              className={`inline-flex items-center gap-1.5 font-mono text-[12.5px] sm:text-[13px] font-bold tracking-tight leading-tight mt-0.5 sm:mt-0 ${statusColor}`}
            >
              <span
                className={`inline-block h-2 w-2 rounded-[1px] shrink-0 ${statusAccentBar}`}
                aria-hidden="true"
              />
              {telemetry.status}
              {slowMoActive && (
                <span className="text-[10.5px] font-semibold text-[#64748b] tabular-nums">
                  {timeScale.toFixed(2)}×
                </span>
              )}
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
};
