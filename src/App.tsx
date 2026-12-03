import { useEffect, useRef, useState, useCallback } from 'react';
import { MaterialId } from './simulation/trussEngine';
import { DEFAULT_SOLAR_HOUR } from './simulation/dayNightCycle';
import {
  InspectedElementSnapshot,
  ScreenAnchorPosition,
  computeClampedTooltipBox,
} from './simulation/inspection';
import {
  BridgeSceneController,
  SceneControlState,
  TelemetryUpdate,
} from './three/BridgeSceneController';
import { TelemetryHud } from './components/TelemetryHud';
import { ControlPanel } from './components/ControlPanel';
import { InspectionTooltip3D } from './components/InspectionTooltip3D';

const INITIAL_TELEMETRY: TelemetryUpdate = {
  maxDeflectionMm: 0,
  maxStressPercent: 0,
  status: 'Estable',
  failedMembers: 0,
  collapsed: false,
  rollerShiftX: 0,
  slowMoActive: false,
  timeScale: 1.0,
};

const DEFAULT_SCENE_STATE: SceneControlState = {
  loadTons: 45,
  loadPosition: 0.42,
  isPlaying: false,
  windKmh: 20,
  solarHour: DEFAULT_SOLAR_HOUR,
  dayNightAuto: true,
  material: 'a36',
  stressMap: false,
  followTruck: false,
  slowMoOnFailure: true,
  inspectMode: false,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<BridgeSceneController | null>(null);
  const tooltipBoxRef = useRef<HTMLDivElement | null>(null);
  const connectorLineRef = useRef<SVGLineElement | null>(null);
  const connectorDotRef = useRef<SVGCircleElement | null>(null);
  const latestAnchorRef = useRef<ScreenAnchorPosition | null>(null);

  const [loadTons, setLoadTons] = useState<number>(DEFAULT_SCENE_STATE.loadTons);
  const [loadPosition, setLoadPosition] = useState<number>(DEFAULT_SCENE_STATE.loadPosition);
  const [isPlaying, setIsPlaying] = useState<boolean>(DEFAULT_SCENE_STATE.isPlaying);
  const [windKmh, setWindKmh] = useState<number>(DEFAULT_SCENE_STATE.windKmh);
  const [solarHour, setSolarHour] = useState<number>(DEFAULT_SCENE_STATE.solarHour);
  const [dayNightAuto, setDayNightAuto] = useState<boolean>(DEFAULT_SCENE_STATE.dayNightAuto);
  const [material, setMaterial] = useState<MaterialId>(DEFAULT_SCENE_STATE.material);
  const [stressMap, setStressMap] = useState<boolean>(DEFAULT_SCENE_STATE.stressMap);
  const [followTruck, setFollowTruck] = useState<boolean>(DEFAULT_SCENE_STATE.followTruck);
  const [inspectMode, setInspectMode] = useState<boolean>(DEFAULT_SCENE_STATE.inspectMode);
  const [inspectedElement, setInspectedElement] = useState<InspectedElementSnapshot | null>(null);
  const [audioMuted, setAudioMuted] = useState<boolean>(false);
  const [telemetry, setTelemetry] = useState<TelemetryUpdate>(INITIAL_TELEMETRY);
  const [webglError, setWebglError] = useState<string | null>(null);

  const applyAnchorPosition = useCallback((anchor: ScreenAnchorPosition) => {
    latestAnchorRef.current = anchor;
    const box = tooltipBoxRef.current;
    const line = connectorLineRef.current;
    const dot = connectorDotRef.current;
    if (!box) return;

    if (!anchor.visible) {
      box.style.opacity = '0';
      box.style.pointerEvents = 'none';
      if (line) line.style.opacity = '0';
      if (dot) dot.style.opacity = '0';
      return;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const tooltipW = box.offsetWidth || (vw < 640 ? 238 : 252);
    const tooltipH = box.offsetHeight || 168;

    const placed = computeClampedTooltipBox(anchor.x, anchor.y, vw, vh, tooltipW, tooltipH);
    box.style.opacity = '1';
    box.style.pointerEvents = 'auto';
    box.style.transform = `translate3d(${Math.round(placed.left)}px, ${Math.round(placed.top)}px, 0)`;

    const stemX = placed.left + tooltipW * 0.5;
    const stemY = placed.placement === 'above' ? placed.top + tooltipH : placed.top;

    if (line) {
      line.style.opacity = '1';
      line.setAttribute('x1', stemX.toFixed(1));
      line.setAttribute('y1', stemY.toFixed(1));
      line.setAttribute('x2', anchor.nodeX.toFixed(1));
      line.setAttribute('y2', anchor.nodeY.toFixed(1));
    }
    if (dot) {
      dot.style.opacity = '1';
      dot.setAttribute('cx', anchor.nodeX.toFixed(1));
      dot.setAttribute('cy', anchor.nodeY.toFixed(1));
    }
  }, []);

  // Re-apply stored 3D anchor right after tooltip mounts so the first click positions instantaneously
  useEffect(() => {
    if (inspectedElement && latestAnchorRef.current) {
      applyAnchorPosition(latestAnchorRef.current);
    }
  }, [inspectedElement, applyAnchorPosition]);

  // Dismiss inspection readout cleanly with Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        controllerRef.current?.clearInspection();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Mount Three.js WebGLRenderer & scene strictly once with cross-browser error resilience
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    let controller: BridgeSceneController | null = null;
    try {
      controller = new BridgeSceneController(
        mountEl,
        { ...DEFAULT_SCENE_STATE },
        (nextTelemetry) => setTelemetry(nextTelemetry),
        (nextPos) => setLoadPosition(nextPos),
        (nextSolarHour) => setSolarHour(nextSolarHour),
        (errMsg) => setWebglError(errMsg),
        (nextInspected) => setInspectedElement(nextInspected),
        (anchor) => applyAnchorPosition(anchor)
      );
      controllerRef.current = controller;
      setWebglError(null);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo inicializar el motor gráfico WebGL en este dispositivo.';
      setWebglError(msg);
    }

    return () => {
      controller?.dispose();
      controllerRef.current = null;
    };
  }, [applyAnchorPosition]);

  const handleLoadTons = useCallback((tons: number) => {
    setLoadTons(tons);
    controllerRef.current?.unlockAudio();
    controllerRef.current?.updateState({ loadTons: tons });
  }, []);

  const handleLoadPosition = useCallback((pos: number) => {
    setLoadPosition(pos);
    controllerRef.current?.unlockAudio();
    controllerRef.current?.updateState({ loadPosition: pos });
  }, []);

  const handleTogglePlay = useCallback(() => {
    controllerRef.current?.unlockAudio();
    setIsPlaying((prev) => {
      const next = !prev;
      controllerRef.current?.updateState({ isPlaying: next });
      return next;
    });
  }, []);

  const handleWindKmh = useCallback((wind: number) => {
    setWindKmh(wind);
    controllerRef.current?.unlockAudio();
    controllerRef.current?.updateState({ windKmh: wind });
  }, []);

  const handleSolarHour = useCallback((hour: number) => {
    setSolarHour(hour);
    setDayNightAuto(false);
    controllerRef.current?.unlockAudio();
    controllerRef.current?.updateState({ solarHour: hour, dayNightAuto: false });
  }, []);

  const handleToggleDayNightAuto = useCallback(() => {
    controllerRef.current?.unlockAudio();
    setDayNightAuto((prev) => {
      const next = !prev;
      controllerRef.current?.updateState({ dayNightAuto: next });
      return next;
    });
  }, []);

  const handleMaterial = useCallback((mat: MaterialId) => {
    setMaterial(mat);
    controllerRef.current?.unlockAudio();
    controllerRef.current?.updateState({ material: mat });
  }, []);

  const handleToggleStressMap = useCallback(() => {
    controllerRef.current?.unlockAudio();
    setStressMap((prev) => {
      const next = !prev;
      controllerRef.current?.updateState({ stressMap: next });
      return next;
    });
  }, []);

  const handleToggleFollowTruck = useCallback(() => {
    controllerRef.current?.unlockAudio();
    setFollowTruck((prev) => {
      const next = !prev;
      controllerRef.current?.updateState({ followTruck: next });
      return next;
    });
  }, []);

  const handleToggleInspectMode = useCallback(() => {
    controllerRef.current?.unlockAudio();
    setInspectMode((prev) => {
      const next = !prev;
      controllerRef.current?.updateState({ inspectMode: next });
      return next;
    });
  }, []);

  const handleCloseInspection = useCallback(() => {
    controllerRef.current?.clearInspection();
  }, []);

  const handleToggleAudio = useCallback(() => {
    setAudioMuted((prev) => {
      const next = !prev;
      controllerRef.current?.setAudioMuted(next);
      return next;
    });
  }, []);

  const handleResetBridge = useCallback(() => {
    controllerRef.current?.unlockAudio();
    setLoadTons(DEFAULT_SCENE_STATE.loadTons);
    setLoadPosition(DEFAULT_SCENE_STATE.loadPosition);
    setIsPlaying(DEFAULT_SCENE_STATE.isPlaying);
    setWindKmh(DEFAULT_SCENE_STATE.windKmh);
    setSolarHour(DEFAULT_SCENE_STATE.solarHour);
    setDayNightAuto(DEFAULT_SCENE_STATE.dayNightAuto);
    setMaterial(DEFAULT_SCENE_STATE.material);
    setStressMap(DEFAULT_SCENE_STATE.stressMap);
    setFollowTruck(DEFAULT_SCENE_STATE.followTruck);
    setInspectMode(DEFAULT_SCENE_STATE.inspectMode);
    setInspectedElement(null);
    latestAnchorRef.current = null;
    controllerRef.current?.updateState({ ...DEFAULT_SCENE_STATE });
    controllerRef.current?.resetBridge();
  }, []);

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#c8dff0]">
      {/* Dedicated isolated WebGL canvas container (100vw x 100dvh, touch-action: none) */}
      <div
        ref={canvasMountRef}
        data-testid="bridge-canvas-container"
        className="webgl-viewport h-full w-full cursor-grab active:cursor-grabbing"
      />

      {/* Graceful Spanish fallback if WebGL is unsupported or context is interrupted */}
      {webglError && (
        <div
          role="alert"
          className="fixed inset-0 z-30 flex items-center justify-center bg-[#d7e5f0]/95 p-6"
        >
          <div className="max-w-sm rounded-[4px] border border-[#b8c4d0] bg-[#f5f7f9] p-5 text-center shadow-lg">
            <h1 className="text-[15px] font-semibold text-[#18222c]">
              Visualizador 3D no disponible
            </h1>
            <p className="mt-2 text-[13px] leading-relaxed text-[#455463]">
              {webglError}
            </p>
          </div>
        </div>
      )}

      {/* 3D-anchored live structural element & node inspection tooltip */}
      <InspectionTooltip3D
        data={inspectedElement}
        boxRef={tooltipBoxRef}
        connectorLineRef={connectorLineRef}
        connectorDotRef={connectorDotRef}
        onClose={handleCloseInspection}
      />

      {/* Discrete 3-metric telemetry readout (top bar on mobile, top-left on desktop) */}
      <TelemetryHud
        telemetry={telemetry}
        slowMoActive={telemetry.slowMoActive}
        timeScale={telemetry.timeScale}
      />

      {/* Compact collapsible industrial instrument controls */}
      <ControlPanel
        loadTons={loadTons}
        loadPosition={loadPosition}
        isPlaying={isPlaying}
        windKmh={windKmh}
        solarHour={solarHour}
        dayNightAuto={dayNightAuto}
        material={material}
        stressMap={stressMap}
        followTruck={followTruck}
        inspectMode={inspectMode}
        audioMuted={audioMuted}
        status={telemetry.status}
        onChangeLoadTons={handleLoadTons}
        onChangeLoadPosition={handleLoadPosition}
        onTogglePlay={handleTogglePlay}
        onChangeWindKmh={handleWindKmh}
        onChangeSolarHour={handleSolarHour}
        onToggleDayNightAuto={handleToggleDayNightAuto}
        onChangeMaterial={handleMaterial}
        onToggleStressMap={handleToggleStressMap}
        onToggleFollowTruck={handleToggleFollowTruck}
        onToggleInspectMode={handleToggleInspectMode}
        onToggleAudio={handleToggleAudio}
        onResetBridge={handleResetBridge}
      />
    </main>
  );
}
