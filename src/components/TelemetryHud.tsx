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

  return (
    <aside
      aria-label="Estado estructural"
      data-testid="telemetry-hud"
      data-status={telemetry.status}
      data-slowmo={slowMoActive ? 'active' : 'off'}
      className="pointer-events-none fixed top-3 left-3 sm:top-5 sm:left-5 z-10 select-none"
      style={{ marginTop: 'env(safe-area-inset-top)' }}
    >
      <div className="overflow-hidden rounded-[4px] bg-[#f5f7f9]/94 border border-[#bcc7d2] shadow-[0_3px_12px_rgba(16,26,36,0.12)]">
        {/* Hairline precision status bar */}
        <div
          className={`h-[2.5px] w-full transition-colors duration-200 ${statusAccentBar}`}
          aria-hidden="true"
        />

        <div className="flex items-center gap-3 px-3 py-1.5 sm:px-3.5 sm:py-2">
          <span className="text-[11px] sm:text-[12px] font-semibold tracking-tight text-[#4b5866] leading-tight">
            Estado
          </span>
          <span
            data-testid="telemetry-status"
            className={`inline-flex items-center gap-1.5 font-mono text-[12.5px] sm:text-[13px] font-bold tracking-tight leading-tight ${statusColor}`}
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
    </aside>
  );
};
