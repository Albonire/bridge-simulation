import React, { useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  CloudSun,
  Crosshair,
  Eye,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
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

type DockTab = 'ensayo' | 'ambiente' | 'vista';

const MATERIAL_ORDER: MaterialId[] = ['a36', 'high_strength', 'aluminum'];

const TABS: Array<{ id: DockTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'ensayo', label: 'Ensayo', icon: SlidersHorizontal },
  { id: 'ambiente', label: 'Ambiente', icon: CloudSun },
  { id: 'vista', label: 'Vista', icon: Eye },
];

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
  const [activeTab, setActiveTab] = useState<DockTab>('ensayo');
  const [collapsed, setCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  const positionPercent = Math.round(loadPosition * 100);
  const isFailed = status === 'Falla';

  const handleSelectTab = (tab: DockTab) => {
    setActiveTab(tab);
    if (collapsed) {
      setCollapsed(false);
    }
  };

  return (
    <section
      aria-label="Controles de ensayo"
      data-testid="control-dock"
      className="fixed bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 w-[calc(100vw-24px)] max-w-[640px] z-20 overflow-hidden rounded-[5px] bg-[#f6f8fa]/96 border border-[#bcc7d2] shadow-[0_8px_24px_rgba(16,26,36,0.16)] text-[#1a232b]"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* Slim precision accent rail */}
      <div className="h-[2px] w-full bg-[#1f5b8c]" aria-hidden="true" />

      {/* Minimalist dock bar: 3 intuitive category tabs + always-accessible transport & collapse actions */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#eef2f6]/90 border-b border-[#d8e0e8]">
        <div
          role="tablist"
          aria-label="Secciones de control"
          className="flex items-center gap-1 min-w-0"
        >
          {TABS.map(({ id, label, icon: Icon }) => {
            const selected = !collapsed && activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`tab-${id}`}
                aria-selected={selected}
                aria-controls={`panel-${id}`}
                onClick={() => handleSelectTab(id)}
                className={`inline-flex min-h-[34px] sm:min-h-[30px] items-center gap-1.5 rounded-[3px] px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                  selected
                    ? 'bg-[#1f5b8c] text-white shadow-xs'
                    : 'text-[#394857] hover:bg-[#e1e7ee] hover:text-[#151e27]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Primary Play / Pausa transport control */}
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pausar cruce del vehículo' : 'Reproducir cruce del vehículo'}
            className={`inline-flex min-h-[34px] sm:min-h-[30px] items-center gap-1 rounded-[3px] px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
              isPlaying
                ? 'bg-[#1e7a74] text-white hover:bg-[#17645f]'
                : 'bg-[#dde4eb] text-[#1c2731] hover:bg-[#ced8e2]'
            }`}
          >
            {isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden xs:inline sm:inline">Pausa</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden xs:inline sm:inline">Play</span>
              </>
            )}
          </button>

          {/* Reset bridge */}
          <button
            type="button"
            onClick={onResetBridge}
            aria-label="Reiniciar puente"
            title="Reiniciar puente"
            className={`inline-flex min-h-[34px] sm:min-h-[30px] items-center gap-1 rounded-[3px] px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
              isFailed
                ? 'bg-[#d94826] text-white hover:bg-[#be3c1d] shadow-xs'
                : 'bg-[#dde4eb] text-[#1c2731] hover:bg-[#ced8e2]'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Reiniciar</span>
          </button>

          {/* Audio mute/unmute */}
          <button
            type="button"
            onClick={onToggleAudio}
            aria-pressed={!audioMuted}
            aria-label={audioMuted ? 'Activar audio' : 'Silenciar audio'}
            title={audioMuted ? 'Activar audio' : 'Silenciar audio'}
            className={`inline-flex min-h-[34px] min-w-[34px] sm:min-h-[30px] sm:min-w-[30px] items-center justify-center rounded-[3px] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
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

          {/* Collapse / expand dock */}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expandir controles' : 'Plegar controles'}
            title={collapsed ? 'Expandir controles' : 'Plegar controles'}
            className="inline-flex min-h-[34px] min-w-[34px] sm:min-h-[30px] sm:min-w-[30px] items-center justify-center rounded-[3px] bg-[#dde4eb] text-[#394857] hover:bg-[#ced8e2] hover:text-[#151e27] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c]"
          >
            {collapsed ? (
              <ChevronUp className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Compact single-surface tab content */}
      {!collapsed && (
        <div className="px-3.5 py-2.5">
          {activeTab === 'ensayo' && (
            <div
              id="panel-ensayo"
              role="tabpanel"
              aria-labelledby="tab-ensayo"
              className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start"
            >
              {/* Peso de carga */}
              <div className="sm:col-span-4 flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="slider-peso" className="text-[11.5px] font-semibold text-[#3a4a58]">
                    Carga
                  </label>
                  <span className="font-mono text-[12px] font-semibold tabular-nums text-[#151e27]">
                    {loadTons} t
                  </span>
                </div>
                <div className="flex h-[30px] sm:h-[28px] items-center">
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
              </div>

              {/* Posición sobre el puente */}
              <div className="sm:col-span-4 flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="slider-posicion" className="text-[11.5px] font-semibold text-[#3a4a58]">
                    Posición
                  </label>
                  <span className="font-mono text-[12px] font-semibold tabular-nums text-[#151e27]">
                    {positionPercent} %
                  </span>
                </div>
                <div className="flex h-[30px] sm:h-[28px] items-center">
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
              </div>

              {/* Material estructural */}
              <div className="sm:col-span-4 flex flex-col gap-1">
                <span className="text-[11.5px] font-semibold text-[#3a4a58]">Material</span>
                <div
                  role="group"
                  aria-label="Material estructural"
                  className="grid grid-cols-3 gap-0.5 rounded-[3px] bg-[#dfe5ec] p-0.5"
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
                        className={`min-h-[26px] sm:min-h-[24px] rounded-[2px] px-1 py-0.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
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
            </div>
          )}

          {activeTab === 'ambiente' && (
            <div
              id="panel-ambiente"
              role="tabpanel"
              aria-labelledby="tab-ambiente"
              className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
            >
              {/* Viento lateral */}
              <div className="sm:col-span-5 flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="slider-viento" className="text-[11.5px] font-semibold text-[#3a4a58]">
                    Viento lateral
                  </label>
                  <span className="font-mono text-[12px] font-semibold tabular-nums text-[#151e27]">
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

              {/* Ciclo solar */}
              <div className="sm:col-span-7 flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="slider-hora-solar" className="text-[11.5px] font-semibold text-[#3a4a58]">
                    Ciclo solar
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11.5px] font-semibold tabular-nums text-[#151e27]">
                      {formatSolarClock(solarHour)} · {getDayNightPhaseLabel(solarHour)}
                    </span>
                    <button
                      type="button"
                      id="toggle-ciclo-auto"
                      aria-pressed={dayNightAuto}
                      onClick={onToggleDayNightAuto}
                      className={`inline-flex min-h-[24px] items-center rounded-[3px] px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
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
            </div>
          )}

          {activeTab === 'vista' && (
            <div
              id="panel-vista"
              role="tabpanel"
              aria-labelledby="tab-vista"
              className="flex flex-col gap-2"
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <button
                  id="toggle-mapa-esfuerzos"
                  type="button"
                  role="switch"
                  aria-checked={stressMap}
                  onClick={onToggleStressMap}
                  className={`inline-flex min-h-[36px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded-[3px] border px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                    stressMap
                      ? 'bg-[#1f5b8c] border-[#16456b] text-white shadow-xs'
                      : 'bg-[#e8edf2] border-[#ccd5de] text-[#2c3a47] hover:bg-[#dde4eb]'
                  }`}
                >
                  <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Esfuerzos</span>
                </button>

                <button
                  id="toggle-seguimiento-carga"
                  type="button"
                  role="switch"
                  aria-checked={followTruck}
                  onClick={onToggleFollowTruck}
                  className={`inline-flex min-h-[36px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded-[3px] border px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                    followTruck
                      ? 'bg-[#1e7a74] border-[#155a56] text-white shadow-xs'
                      : 'bg-[#e8edf2] border-[#ccd5de] text-[#2c3a47] hover:bg-[#dde4eb]'
                  }`}
                >
                  <Video className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Seguir carga</span>
                </button>

                <button
                  id="toggle-camara-lenta"
                  type="button"
                  role="switch"
                  aria-checked={slowMoOnFailure}
                  onClick={onToggleSlowMoOnFailure}
                  className={`inline-flex min-h-[36px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded-[3px] border px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                    slowMoOnFailure
                      ? 'bg-[#d94826] border-[#b1381b] text-white shadow-xs'
                      : 'bg-[#e8edf2] border-[#ccd5de] text-[#2c3a47] hover:bg-[#dde4eb]'
                  }`}
                >
                  <Gauge className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Cámara lenta</span>
                </button>

                <button
                  id="toggle-inspeccion"
                  type="button"
                  role="switch"
                  aria-checked={inspectMode}
                  onClick={onToggleInspectMode}
                  className={`inline-flex min-h-[36px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded-[3px] border px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1f5b8c] ${
                    inspectMode
                      ? 'bg-[#0284c7] border-[#0369a1] text-white shadow-xs'
                      : 'bg-[#e8edf2] border-[#ccd5de] text-[#2c3a47] hover:bg-[#dde4eb]'
                  }`}
                >
                  <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Inspección</span>
                </button>
              </div>

              {(stressMap || inspectMode) && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#dde4ec] text-[11px] font-medium text-[#475569]">
                  {stressMap && (
                    <div className="flex items-center gap-3">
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
                  {inspectMode && (
                    <span className="text-[10.5px] text-[#3a4a58]">
                      Haz clic en una barra o nodo para inspeccionar su tensión y fuerza axial.
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
