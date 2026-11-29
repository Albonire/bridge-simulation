import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Play, Pause, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { MaterialId, MATERIALS, StructuralStatus } from '../simulation/trussEngine';
import { formatSolarClock, getDayNightPhaseLabel } from '../simulation/dayNightCycle';

interface ControlPanelProps {
  loadTons: number;
  loadPosition: number;
  isPlaying: boolean;
  windKmh: number;
  solarHour: number;
  dayNightAuto: boolean;
  material: MaterialId;
  stressMap: boolean;
  followTruck: boolean;
  slowMoOnFailure: boolean;
  inspectMode: boolean;
  audioMuted: boolean;
  status: StructuralStatus;
  onChangeLoadTons: (tons: number) => void;
  onChangeLoadPosition: (pos: number) => void;
  onTogglePlay: () => void;
  onChangeWindKmh: (wind: number) => void;
  onChangeSolarHour: (hour: number) => void;
  onToggleDayNightAuto: () => void;
  onChangeMaterial: (material: MaterialId) => void;
  onToggleStressMap: () => void;
  onToggleFollowTruck: () => void;
  onToggleSlowMoOnFailure: () => void;
  onToggleInspectMode: () => void;
  onToggleAudio: () => void;
  onResetBridge: () => void;
}

const MATERIAL_ORDER: MaterialId[] = ['a36', 'high_strength', 'aluminum'];

function sliderPercentStyle(value: number, min: number, max: number): React.CSSProperties {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  return { '--slider-pct': `${pct.toFixed(1)}%` } as React.CSSProperties;
}

export const ControlPanel: React.FC<ControlPanelProps> = ({
  loadTons,
  loadPosition,
  isPlaying,
  windKmh,
  solarHour,
  dayNightAuto,
  material,
  stressMap,
  followTruck,
  slowMoOnFailure,
  inspectMode,
  audioMuted,
  status,
  onChangeLoadTons,
  onChangeLoadPosition,
  onTogglePlay,
  onChangeWindKmh,
  onChangeSolarHour,
  onToggleDayNightAuto,
  onChangeMaterial,
  onToggleStressMap,
  onToggleFollowTruck,
  onToggleSlowMoOnFailure,
  onToggleInspectMode,
  onToggleAudio,
  onResetBridge,
}) => {
  // Start collapsed on narrow mobile phones so the full 3D bridge is unobstructed on initial load
  const [collapsed, setCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  const positionPercent = Math.round(loadPosition * 100);
  const isFailed = status === 'Falla';

  return (
    <section
      aria-label="Panel de controles estructurales"
      className="fixed bottom-3 left-3 right-3 sm:right-auto sm:bottom-5 sm:left-5 sm:w-[318px] z-20 overflow-hidden rounded-[4px] bg-[#f5f7f9]/96 border border-[#b8c4d0] shadow-[0_8px_26px_rgba(16,26,36,0.16)] text-[#1a232b]"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* Subtle machined industrial top trim */}
      <div className="h-[2.5px] w-full bg-[#1f5b8c]" aria-hidden="true" />

      {/* Compact instrument header with collapse toggle & always-accessible reset */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#d6dfe7] bg-[#eef2f6]/80">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expandir controles' : 'Plegar controles'}
          className="flex flex-1 min-h-[36px] sm:min-h-0 items-center gap-1.5 text-left text-[13px] font-semibold tracking-tight text-[#1a2530] hover:text-[#1f5b8c] focus-visible:outline-2 focus-visible:outline-[#1f5b8c] rounded py-0.5 cursor-pointer"
        >
          {collapsed ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-[#455463]" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-[#455463]" aria-hidden="true" />
          )}
          <span className="whitespace-nowrap">Controles de ensayo</span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleAudio}
            aria-pressed={!audioMuted}
            aria-label={audioMuted ? 'Activar audio' : 'Silenciar audio'}
            title={audioMuted ? 'Activar audio ambiental y estructural' : 'Silenciar audio'}
            className={`inline-flex min-h-[36px] min-w-[36px] sm:min-h-[28px] sm:min-w-[28px] items-center justify-center rounded-[3px] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
              audioMuted
                ? 'bg-[#e3e9ef] text-[#607080] hover:bg-[#d5dde6]'
                : 'bg-[#dde4eb] text-[#1f5b8c] hover:bg-[#ced8e2]'
            }`}
          >
            {audioMuted ? (
              <VolumeX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onResetBridge}
            className={`inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 rounded-[3px] px-2.5 py-1.5 sm:py-1 text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
              isFailed
                ? 'bg-[#d94826] text-white hover:bg-[#be3c1d] shadow-xs'
                : 'bg-[#dde4eb] text-[#1c2731] hover:bg-[#ced8e2]'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Reiniciar puente</span>
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="flex flex-col gap-3 px-3.5 py-3 max-h-[62dvh] overflow-y-auto overscroll-contain">
          {/* 1. Peso de la carga */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between">
              <label htmlFor="slider-peso" className="text-[12px] font-semibold text-[#31404e]">
                Peso de la carga
              </label>
              <span className="font-mono text-[12.5px] font-semibold tabular-nums text-[#151e27]">
                {loadTons} t
              </span>
            </div>
            <input
              id="slider-peso"
              type="range"
              min={5}
              max={150}
              step={1}
              value={loadTons}
              style={sliderPercentStyle(loadTons, 5, 150)}
              onChange={(e) => onChangeLoadTons(Number(e.target.value))}
              className="industrial-slider"
            />
          </div>

          {/* 2. Posición de la carga + Play/Pausa */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="slider-posicion" className="text-[12px] font-semibold text-[#31404e]">
                Posición de la carga
              </label>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[12.5px] font-semibold tabular-nums text-[#151e27]">
                  {positionPercent} %
                </span>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pausar cruce del vehículo' : 'Reproducir cruce del vehículo'}
                  className={`inline-flex min-h-[32px] sm:min-h-0 items-center gap-1 rounded-[3px] px-2.5 py-1 sm:px-2 sm:py-0.5 text-[11.5px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                    isPlaying
                      ? 'bg-[#1f5b8c] text-white hover:bg-[#184a73]'
                      : 'bg-[#dde4eb] text-[#1c2731] hover:bg-[#ced8e2]'
                  }`}
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Pausa</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Play</span>
                    </>
                  )}
                </button>
              </div>
            </div>
            <input
              id="slider-posicion"
              type="range"
              min={0}
              max={100}
              step={1}
              value={positionPercent}
              style={sliderPercentStyle(positionPercent, 0, 100)}
              onChange={(e) => onChangeLoadPosition(Number(e.target.value) / 100)}
              className="industrial-slider"
            />
          </div>

          {/* 3. Viento lateral */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between">
              <label htmlFor="slider-viento" className="text-[12px] font-semibold text-[#31404e]">
                Viento lateral
              </label>
              <span className="font-mono text-[12.5px] font-semibold tabular-nums text-[#151e27]">
                {windKmh} km/h
              </span>
            </div>
            <input
              id="slider-viento"
              type="range"
              min={0}
              max={140}
              step={1}
              value={windKmh}
              style={sliderPercentStyle(windKmh, 0, 140)}
              onChange={(e) => onChangeWindKmh(Number(e.target.value))}
              className="industrial-slider"
            />
          </div>

          {/* 3b. Ciclo solar (día-noche procedimental) */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="slider-hora-solar" className="text-[12px] font-semibold text-[#31404e]">
                Ciclo solar
              </label>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[12px] font-semibold tabular-nums text-[#151e27]">
                  {formatSolarClock(solarHour)} · {getDayNightPhaseLabel(solarHour)}
                </span>
                <button
                  type="button"
                  id="toggle-ciclo-auto"
                  aria-pressed={dayNightAuto}
                  onClick={onToggleDayNightAuto}
                  className={`inline-flex min-h-[28px] sm:min-h-0 items-center rounded-[3px] px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                    dayNightAuto
                      ? 'bg-[#1f5b8c] text-white hover:bg-[#184a73]'
                      : 'bg-[#dde4eb] text-[#1c2731] hover:bg-[#ced8e2]'
                  }`}
                >
                  Auto
                </button>
              </div>
            </div>
            <input
              id="slider-hora-solar"
              type="range"
              min={0}
              max={24}
              step={0.1}
              value={Number(solarHour.toFixed(1))}
              style={sliderPercentStyle(solarHour, 0, 24)}
              onChange={(e) => onChangeSolarHour(Number(e.target.value))}
              className="industrial-slider"
            />
          </div>

          {/* 4. Material estructural */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold text-[#31404e]">
              Material estructural
            </span>
            <div
              role="group"
              aria-label="Material estructural"
              className="grid grid-cols-3 gap-1 rounded-[3px] bg-[#dfe5ec] p-0.5"
            >
              {MATERIAL_ORDER.map((matId) => {
                const spec = MATERIALS[matId];
                const active = material === matId;
                return (
                  <button
                    key={matId}
                    type="button"
                    aria-pressed={active}
                    title={spec.label}
                    onClick={() => onChangeMaterial(matId)}
                    className={`min-h-[36px] sm:min-h-0 rounded-[2px] px-1.5 py-1.5 text-[11.5px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                      active
                        ? 'bg-[#1f5b8c] text-white shadow-xs'
                        : 'text-[#364554] hover:bg-[#eef2f6] hover:text-[#151e27]'
                    }`}
                  >
                    {spec.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5. Interruptores técnicos: Mapa de esfuerzos, Seguimiento de carga y Cámara lenta */}
          <div className="flex flex-col gap-2 pt-2 border-t border-[#d6dfe7]">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="toggle-mapa-esfuerzos"
                className="text-[12px] font-semibold text-[#31404e] cursor-pointer"
              >
                Mapa de esfuerzos
              </label>
              <button
                id="toggle-mapa-esfuerzos"
                type="button"
                role="switch"
                aria-checked={stressMap}
                onClick={onToggleStressMap}
                className={`relative inline-flex h-6 w-10 sm:h-5 sm:w-9 shrink-0 items-center rounded-[3px] border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                  stressMap
                    ? 'bg-[#1f5b8c] border-[#16456b]'
                    : 'bg-[#ccd5de] border-[#b2beca]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 sm:h-3.5 sm:w-3.5 rounded-[2px] bg-white shadow-xs transition-transform ${
                    stressMap ? 'translate-x-5 sm:translate-x-4.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {stressMap && (
              <div className="flex items-center justify-between text-[11px] font-medium text-[#475569]">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2 w-2.5 rounded-[1px] bg-[#1360b0]" aria-hidden="true" />
                  Tracción
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2 w-2.5 rounded-[1px] bg-[#95a3b0] border border-[#7c8a97]" aria-hidden="true" />
                  Neutro
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2 w-2.5 rounded-[1px] bg-[#e05212]" aria-hidden="true" />
                  Compresión
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="toggle-seguimiento-carga"
                className="text-[12px] font-semibold text-[#31404e] cursor-pointer"
              >
                Seguimiento de carga
              </label>
              <button
                id="toggle-seguimiento-carga"
                type="button"
                role="switch"
                aria-checked={followTruck}
                onClick={onToggleFollowTruck}
                className={`relative inline-flex h-6 w-10 sm:h-5 sm:w-9 shrink-0 items-center rounded-[3px] border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                  followTruck
                    ? 'bg-[#1e7a74] border-[#155a56]'
                    : 'bg-[#ccd5de] border-[#b2beca]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 sm:h-3.5 sm:w-3.5 rounded-[2px] bg-white shadow-xs transition-transform ${
                    followTruck ? 'translate-x-5 sm:translate-x-4.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="toggle-camara-lenta"
                className="text-[12px] font-semibold text-[#31404e] cursor-pointer"
              >
                Cámara lenta en falla
              </label>
              <button
                id="toggle-camara-lenta"
                type="button"
                role="switch"
                aria-checked={slowMoOnFailure}
                onClick={onToggleSlowMoOnFailure}
                className={`relative inline-flex h-6 w-10 sm:h-5 sm:w-9 shrink-0 items-center rounded-[3px] border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                  slowMoOnFailure
                    ? 'bg-[#d94826] border-[#b1381b]'
                    : 'bg-[#ccd5de] border-[#b2beca]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 sm:h-3.5 sm:w-3.5 rounded-[2px] bg-white shadow-xs transition-transform ${
                    slowMoOnFailure ? 'translate-x-5 sm:translate-x-4.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="toggle-inspeccion"
                className="text-[12px] font-semibold text-[#31404e] cursor-pointer"
              >
                Inspección de nodos
              </label>
              <button
                id="toggle-inspeccion"
                type="button"
                role="switch"
                aria-checked={inspectMode}
                onClick={onToggleInspectMode}
                className={`relative inline-flex h-6 w-10 sm:h-5 sm:w-9 shrink-0 items-center rounded-[3px] border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                  inspectMode
                    ? 'bg-[#0284c7] border-[#0369a1]'
                    : 'bg-[#ccd5de] border-[#b2beca]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 sm:h-3.5 sm:w-3.5 rounded-[2px] bg-white shadow-xs transition-transform ${
                    inspectMode ? 'translate-x-5 sm:translate-x-4.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {inspectMode && (
              <p className="text-[10.5px] leading-snug font-medium text-[#475569]">
                Haz clic en cualquier barra o nodo para inspeccionar su tensión y fuerza axial.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
