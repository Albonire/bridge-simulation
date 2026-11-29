import { useEffect, useRef, useState, useCallback } from 'react';
import { MaterialId } from './simulation/trussEngine';
import { DEFAULT_SOLAR_HOUR } from './simulation/dayNightCycle';
import { BridgeSceneController, TelemetryUpdate } from './three/BridgeSceneController';
import { TelemetryHud } from './components/TelemetryHud';
import { ControlPanel } from './components/ControlPanel';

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

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<BridgeSceneController | null>(null);

  const [loadTons, setLoadTons] = useState<number>(45);
  const [loadPosition, setLoadPosition] = useState<number>(0.42);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [windKmh, setWindKmh] = useState<number>(20);
  const [solarHour, setSolarHour] = useState<number>(DEFAULT_SOLAR_HOUR);
  const [dayNightAuto, setDayNightAuto] = useState<boolean>(true);
  const [material, setMaterial] = useState<MaterialId>('a36');
  const [stressMap, setStressMap] = useState<boolean>(false);
  const [followTruck, setFollowTruck] = useState<boolean>(false);
  const [slowMoOnFailure, setSlowMoOnFailure] = useState<boolean>(false);
  const [audioMuted, setAudioMuted] = useState<boolean>(false);
  const [telemetry, setTelemetry] = useState<TelemetryUpdate>(INITIAL_TELEMETRY);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Mount Three.js WebGLRenderer & scene strictly once with cross-browser error resilience
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    let controller: BridgeSceneController | null = null;
    try {
      controller = new BridgeSceneController(
        mountEl,
        {
          loadTons: 45,
          loadPosition: 0.42,
          isPlaying: false,
          windKmh: 20,
          solarHour: DEFAULT_SOLAR_HOUR,
          dayNightAuto: true,
          material: 'a36',
          stressMap: false,
          followTruck: false,
          slowMoOnFailure: false,
        },
        (nextTelemetry) => setTelemetry(nextTelemetry),
        (nextPos) => setLoadPosition(nextPos),
        (nextSolarHour) => setSolarHour(nextSolarHour),
        (errMsg) => setWebglError(errMsg)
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
  }, []);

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

  const handleToggleSlowMoOnFailure = useCallback(() => {
    controllerRef.current?.unlockAudio();
    setSlowMoOnFailure((prev) => {
      const next = !prev;
      controllerRef.current?.updateState({ slowMoOnFailure: next });
      return next;
    });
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
    setIsPlaying(false);
    controllerRef.current?.updateState({ isPlaying: false });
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
        slowMoOnFailure={slowMoOnFailure}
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
        onToggleSlowMoOnFailure={handleToggleSlowMoOnFailure}
        onToggleAudio={handleToggleAudio}
        onResetBridge={handleResetBridge}
      />
    </main>
  );
}
