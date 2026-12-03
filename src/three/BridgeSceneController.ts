import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  WarrenTrussEngine,
  SimulationParams,
  SimulationTelemetry,
  MemberCategory,
  NUM_BAYS,
  BAY_LENGTH,
  BRIDGE_WIDTH,
  HALF_WIDTH,
  SPAN_LENGTH,
  WATER_LEVEL_Y,
} from '../simulation/trussEngine';
import {
  createPaintedSteelMaps,
  createGraphiteSteelMaps,
  createConcreteMaps,
  createBallastBlockMaps,
  createAsphaltDeckMaps,
  createHazardStripeMaps,
  createTerrainMaps,
  createWaterNormalMap,
  createPortalSignTexture,
  createBridgeNameplateTexture,
  createContactShadowTexture,
  createSoftParticleTexture,
  PBRMapSet,
} from './proceduralTextures';
import {
  createProfiledBeamUnitGeometry,
  createGussetPlateGeometry,
  createHexBoltGeometry,
  createFixedPinBearing,
  createRollerBearing,
  createExpansionJoint,
  createPortalClearanceSign,
  createBridgeLampPost,
  createMidSpanNameplate,
} from './bridgeGeometry';
import { createIndustrialTestTruck, TestTruckRig } from './testTruck';
import { createGorgeEnvironment, GorgeEnvironment } from './environment';
import { BridgeAudioEngine } from './BridgeAudioEngine';
import { FailureDebrisSystem } from './FailureDebrisSystem';
import { createCinematicPostProcessing, CinematicPostProcessing } from './postProcessing';
import {
  ScenicFailureState,
  Vec3Like,
  createInitialScenicFailureState,
  stepScenicFailure,
  computeFollowCameraGoal,
  computeFailureFocusCameraGoal,
} from '../simulation/cameraAndTime';
import {
  DayNightLightingState,
  DEFAULT_CYCLE_HOURS_PER_SEC,
  evaluateDayNightCycle,
  normalizeSolarHour,
} from '../simulation/dayNightCycle';
import {
  InspectedElementSnapshot,
  ScreenAnchorPosition,
  buildInspectedElementSnapshot,
  selectClosestNodeForHit,
  selectDominantMemberForNode,
} from '../simulation/inspection';
import { enforceCameraBounds } from '../simulation/terrain';
import { computeAdaptiveDepthFogRange, DepthFogParams } from '../simulation/depthFogAndLod';
import {
  computeRenderQualityProfile,
  RenderQualityProfile,
} from '../simulation/webglCapabilities';

export interface SceneControlState extends SimulationParams {
  isPlaying: boolean;
  stressMap: boolean;
  followTruck: boolean;
  slowMoOnFailure: boolean;
  inspectMode: boolean;
  solarHour: number;
  dayNightAuto: boolean;
}

export interface TelemetryUpdate extends SimulationTelemetry {
  slowMoActive: boolean;
  timeScale: number;
}

interface MemberVisual {
  memberIndex: number;
  category: MemberCategory;
  mainMesh: THREE.Mesh;
  halfMeshA: THREE.Mesh;
  halfMeshB: THREE.Mesh;
  material: THREE.MeshPhysicalMaterial;
  baseColor: THREE.Color;
  baseMap: THREE.Texture | null;
  baseMetalnessMap: THREE.Texture | null;
  baseMetalness: number;
  baseRoughness: number;
  baseClearcoat: number;
}

interface GussetVisual {
  nodeId: number;
  mesh: THREE.Mesh;
  isTop: boolean;
}

interface BoltBinding {
  nodeId: number;
  localOffset: THREE.Vector3;
  zSign: number;
}

interface DeckBayVisual {
  bayIndex: number;
  group: THREE.Group;
}

interface PortalSignBinding {
  leftNodeId: number;
  rightNodeId: number;
  group: THREE.Group;
}

interface LampPostBinding {
  nodeId: number;
  group: THREE.Group;
}

interface NameplateBinding {
  nodeA: number;
  nodeB: number;
  zFacingSign: number;
  group: THREE.Group;
}

interface WindStreakData {
  x: number;
  y: number;
  z: number;
  speedMul: number;
  phase: number;
  lengthMul: number;
}

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  g: number;
  b: number;
  gravity: number;
}

interface SplashRingSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
}

// Reusable scratch math objects (zero per-frame GC allocations)
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _altUp = new THREE.Vector3(1, 0, 0);
const _side = new THREE.Vector3();
const _orthoUp = new THREE.Vector3();
const _rotMat = new THREE.Matrix4();
const _endA = new THREE.Vector3();
const _endB = new THREE.Vector3();
const _boltMat = new THREE.Matrix4();
const _boltPos = new THREE.Vector3();
const _boltQuatPos = new THREE.Quaternion();
const _boltQuatNeg = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const _unitScale = new THREE.Vector3(1, 1, 1);
const _windMat = new THREE.Matrix4();
const _windPos = new THREE.Vector3();
const _windQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
const _windScale = new THREE.Vector3(1, 1, 1);
const _prevTarget = new THREE.Vector3();
const _targetDelta = new THREE.Vector3();
const _exhaustLocal = new THREE.Vector3(2.02, 3.72, -1.28);
const _exhaustWorld = new THREE.Vector3();
const _projNode = new THREE.Vector3();
const _projAnchor = new THREE.Vector3();
const _inspectNodeMat = new THREE.Matrix4();
const _inspectNodePos = new THREE.Vector3();
const _inspectNodeScale = new THREE.Vector3(1, 1, 1);

// Stress map engineering color stops (calibrated for ACES daylight contrast)
const COLOR_NEUTRAL = new THREE.Color('#95a3b0');
const COLOR_TENSION_MID = new THREE.Color('#1468bd');
const COLOR_TENSION_HIGH = new THREE.Color('#05347a');
const COLOR_COMP_MID = new THREE.Color('#f25c05');
const COLOR_COMP_HIGH = new THREE.Color('#b81111');
const COLOR_FAILED = new THREE.Color('#7f0409');
const COLOR_INSPECT_EMISSIVE = new THREE.Color('#0ea5e9');
const COLOR_RUPTURE_EMISSIVE = new THREE.Color('#ff5e00');
const _tmpColor = new THREE.Color();

interface WebGLProbe {
  supported: boolean;
  isSoftware: boolean;
}

/**
 * Cross-browser WebGL capability probe (Chrome, Safari, Firefox, Edge, iOS WebKit, Android Chrome).
 * Checks WebGL2 then falls back cleanly to WebGL1, safely handling privacy-restricted debug info.
 */
function probeWebGL(): WebGLProbe {
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
    if (!gl) {
      return { supported: false, isSoftware: true };
    }
    let gpu = '';
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      gpu = String(gl.getParameter(param) || '');
    } catch {
      gpu = '';
    }
    try {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      // Ignore cleanup errors on restricted mobile browsers
    }
    const isSoftware = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { supported: true, isSoftware };
  } catch {
    return { supported: false, isSoftware: true };
  }
}

/**
 * Safely merges multiple static positioned BufferGeometries into one draw call
 * and disposes the temporary source geometries.
 */
function mergeStaticPartGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map((raw) => {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.attributes.normal) {
      g.computeVertexNormals();
    }
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const attrName of Object.keys(g.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        g.deleteAttribute(attrName);
      }
    }
    raw.dispose();
    return g;
  });

  const merged = mergeGeometries(normalized, false);
  normalized.forEach((g) => g.dispose());
  return merged ?? new THREE.BoxGeometry(0.1, 0.1, 0.1);
}

export class BridgeSceneController {
  private container: HTMLElement;
  private isSoftwareGl: boolean;
  private qualityProfile!: RenderQualityProfile;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private postProcessing!: CinematicPostProcessing;
  private envTex: THREE.Texture | null = null;

  public engine: WarrenTrussEngine;
  private state: SceneControlState;
  private onTelemetry: (telemetry: TelemetryUpdate) => void;
  private onPositionSync: (pos: number) => void;
  private onSolarHourSync?: (hour: number) => void;
  private onWebGLError?: (message: string | null) => void;
  private onInspectionChange?: (snapshot: InspectedElementSnapshot | null) => void;
  private onInspectionAnchorMove?: (anchor: ScreenAnchorPosition) => void;

  // Dynamic day-night lighting & night luminaire handles
  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private bridgeNightLights: THREE.PointLight[] = [];
  private lampLensMat!: THREE.MeshStandardMaterial;
  private headlightMat!: THREE.MeshStandardMaterial;
  private taillightMat!: THREE.MeshStandardMaterial;
  private currentDayNight!: DayNightLightingState;
  private currentDepthFog: DepthFogParams = computeAdaptiveDepthFogRange(54.5, 0);
  private sceneFog!: THREE.Fog;

  private memberVisuals: MemberVisual[] = [];
  private gussetVisuals: GussetVisual[] = [];
  private boltInstanced!: THREE.InstancedMesh;
  private boltBindings: BoltBinding[] = [];
  private deckBays: DeckBayVisual[] = [];
  private portalSigns: PortalSignBinding[] = [];
  private lampPosts: LampPostBinding[] = [];
  private nameplates: NameplateBinding[] = [];
  private rollerBearings: Array<{ rollerCarriage: THREE.Group; rollers: THREE.Mesh[] }> = [];
  private truck!: TestTruckRig;
  private gorgeEnv!: GorgeEnvironment;
  private audioEngine!: BridgeAudioEngine;
  private debrisSystem!: FailureDebrisSystem;

  // Interactive 3D structural inspection state & dedicated raycast targets
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private inspectableMeshes: THREE.Object3D[] = [];
  private inspectedMemberId: number | null = null;
  private inspectedNodeId: number | null = null;
  private inspectedOtherNodeId: number | null = null;
  private pointerDownPos = { x: 0, y: 0, timeMs: 0, active: false };
  private lastHoverRaycastMs = 0;
  private isHoveringInspectable = false;

  // 3D precision node reticle & inspection mode joint markers
  private nodeHighlightGroup!: THREE.Group;
  private nodeHighlightCoreMat!: THREE.MeshBasicMaterial;
  private nodeHighlightRingMat!: THREE.MeshBasicMaterial;
  private nodeHighlightOuterRing!: THREE.Mesh;
  private otherNodeMarker!: THREE.Mesh;
  private inspectionNodesInstanced!: THREE.InstancedMesh;

  // Dynamic wind & structural failure/splash FX pools
  private windInstanced!: THREE.InstancedMesh;
  private windMat!: THREE.MeshBasicMaterial;
  private windStreaks: WindStreakData[] = [];

  private particleSlots: ParticleSlot[] = [];
  private particlePoints!: THREE.Points;
  private particlePosAttr!: THREE.BufferAttribute;
  private particleColAttr!: THREE.BufferAttribute;
  private splashRings: SplashRingSlot[] = [];

  private texturesToDispose: THREE.Texture[] = [];
  private geometriesToDispose: THREE.BufferGeometry[] = [];
  private materialsToDispose: THREE.Material[] = [];

  private frameId = 0;
  private disposed = false;
  private contextLost = false;
  private lastTimeMs = 0;
  private lastHudUpdateMs = 0;
  private lastTruckX = 0;
  private lastTruckSeamIdx = -999;
  private smoothedTruckSpeedMs = 0;
  private peakStressPos = { x: 0, y: 2.5, z: 0 };
  private playDirection = 1;
  private appliedStressMap = false;
  private lastLayoutBucket: 'portrait' | 'compact' | 'desktop' | null = null;
  private followCameraSettling = false;
  private overviewCameraSettling = false;
  private scenicFailure: ScenicFailureState = createInitialScenicFailureState();
  private isFocusingFailure = false;
  private latestFailureEventPos: Vec3Like | null = null;
  private cameraShakeAmp = 0;
  private currentTimeScale = 1.0;
  private isSlowMoActive = false;
  private exhaustSpawnTimer = 0;
  private abutmentShockDustFired = false;
  private shadowDirty = true;
  private shadowFrameCounter = 0;
  private lastNodePosChecksum = Number.NaN;
  private isOrbitDragging = false;

  constructor(
    container: HTMLElement,
    initialState: SceneControlState,
    onTelemetry: (telemetry: TelemetryUpdate) => void,
    onPositionSync: (pos: number) => void,
    onSolarHourSync?: (hour: number) => void,
    onWebGLError?: (message: string | null) => void,
    onInspectionChange?: (snapshot: InspectedElementSnapshot | null) => void,
    onInspectionAnchorMove?: (anchor: ScreenAnchorPosition) => void
  ) {
    this.container = container;
    this.state = { ...initialState };
    this.onTelemetry = onTelemetry;
    this.onPositionSync = onPositionSync;
    this.onSolarHourSync = onSolarHourSync;
    this.onWebGLError = onWebGLError;
    this.onInspectionChange = onInspectionChange;
    this.onInspectionAnchorMove = onInspectionAnchorMove;

    const probe = probeWebGL();
    if (!probe.supported) {
      throw new Error('Tu navegador no admite aceleración WebGL para renderizar la simulación 3D.');
    }
    this.isSoftwareGl = probe.isSoftware;
    this.engine = new WarrenTrussEngine();

    // 1. Renderer setup with studio ACES tone mapping & hardware capability budgeting
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const isMobileViewport = Math.min(width, height) < 640;

    const glCtx = this.renderer.getContext();
    const isWebGL2 = this.renderer.capabilities.isWebGL2;
    const supportsHalfFloatRT = isWebGL2
      ? Boolean(
          glCtx.getExtension('EXT_color_buffer_float') ||
            glCtx.getExtension('EXT_color_buffer_half_float')
        )
      : Boolean(
          glCtx.getExtension('OES_texture_half_float') &&
            glCtx.getExtension('EXT_color_buffer_half_float')
        );
    const supportsDepthTexture = isWebGL2 || Boolean(glCtx.getExtension('WEBGL_depth_texture'));

    this.qualityProfile = computeRenderQualityProfile({
      maxTextures: this.renderer.capabilities.maxTextures,
      isWebGL2,
      isSoftwareGl: this.isSoftwareGl,
      supportsHalfFloatRT,
      supportsDepthTexture,
      devicePixelRatio: window.devicePixelRatio || 1,
      viewportMinDim: Math.min(width, height),
    });

    this.renderer.setPixelRatio(this.qualityProfile.pixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = this.qualityProfile.useShadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = this.qualityProfile.useShadows;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // 2. Scene, linear depth-matched atmospheric fog & procedural outdoor sky PMREM reflections
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#9cd3f7');
    this.sceneFog = new THREE.Fog('#c2e2f7', this.currentDepthFog.near, this.currentDepthFog.far);
    this.scene.fog = this.sceneFog;

    if (this.qualityProfile.useEnvMap) {
      try {
        const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
        const envScene = new THREE.Scene();
        // Smooth outdoor sky-horizon-earth reflection dome (no boxy studio softbox blobs on the river)
        const domeGeo = new THREE.SphereGeometry(20, 32, 20);
        const domeMat = new THREE.ShaderMaterial({
          side: THREE.BackSide,
          vertexShader: `
            varying vec3 vDir;
            void main() {
              vDir = normalize(position);
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            varying vec3 vDir;
            void main() {
              vec3 d = normalize(vDir);
              float h = d.y;
              vec3 zenith = vec3(0.24, 0.56, 0.96);
              vec3 horizon = vec3(0.84, 0.92, 0.99);
              vec3 ground = vec3(0.32, 0.30, 0.26);
              vec3 col = h >= 0.0
                ? mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55))
                : mix(horizon * 0.72, ground, pow(clamp(-h, 0.0, 1.0), 0.45));
              // Soft diffused outdoor sky radiance (no mirror-like glare spikes on flat beam flanges)
              float highSun = pow(max(dot(d, normalize(vec3(0.45, 0.78, 0.42))), 0.0), 10.0);
              float oppSky = pow(max(dot(d, normalize(vec3(-0.62, 0.54, -0.56))), 0.0), 8.0);
              col += vec3(0.95, 0.92, 0.86) * highSun * 0.36;
              col += vec3(0.48, 0.70, 0.95) * oppSky * 0.24;
              gl_FragColor = vec4(col, 1.0);
            }
          `,
        });
        const domeMesh = new THREE.Mesh(domeGeo, domeMat);
        envScene.add(domeMesh);
        const envRT = pmremGenerator.fromScene(envScene, 0.045);
        this.envTex = envRT.texture;
        this.scene.environment = this.envTex;
        this.scene.environmentIntensity = 0.62;
        domeGeo.dispose();
        domeMat.dispose();
        pmremGenerator.dispose();
      } catch {
        // Graceful fallback on WebGL1 mobile devices where PMREM float targets may be unavailable
        this.envTex = null;
      }
    }

    // 3. Camera & Touch-Friendly OrbitControls with strict terrain-clearance guard
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.25, 360);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.065;
    this.controls.screenSpacePanning = false; // Keep panning horizontal so target never sinks underground
    this.controls.rotateSpeed = isMobileViewport ? 0.78 : 0.9;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 78;
    this.controls.minPolarAngle = 0.14;
    this.controls.maxPolarAngle = Math.PI * 0.465; // Keeps camera cleanly above horizon & river
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    this.controls.addEventListener('start', this.handleControlsStart);
    this.controls.addEventListener('end', this.handleControlsEnd);
    this.applyResponsiveCamera(width, height, true);

    // 4. Studio Outdoor Daylight Rig (Warm key sun + cool/warm Hemisphere + subtle sky rim fill)
    this.setupLighting();

    // 5. Build Procedural PBR Materials, Gorge Environment, Detailed Warren Bridge, Truck, Inspection Rig & FX Pools
    this.buildSceneAssets();
    this.buildInspectionVisuals();
    this.buildAtmosphericAndFailureFX();

    // 5b. HDR Cinematic Post-Processing (auto-gated on hardware texture units & HalfFloat/DepthTexture support)
    this.postProcessing = createCinematicPostProcessing(
      this.renderer,
      this.scene,
      this.camera,
      width,
      height,
      this.qualityProfile.pixelRatio,
      this.isSoftwareGl,
      this.qualityProfile.usePostProcessing
    );

    // 5c. Apply initial procedural solar lighting state
    this.currentDayNight = evaluateDayNightCycle(this.state.solarHour);
    this.applyDayNightLighting(this.currentDayNight);

    // 5c. Procedural 3D spatial audio engine attached to camera listener & test truck
    this.audioEngine = new BridgeAudioEngine(this.camera, this.scene, this.truck.group, false);

    // 6. Solve initial static equilibrium so bridge starts settled on frame 0
    const initTel = this.engine.solveStaticImmediate(this.state);
    this.engine.pendingFailureEvents.length = 0;
    this.engine.pendingSplashEvents.length = 0;
    this.syncVisualsFromEngine(0.016);
    this.onTelemetry({ ...initTel, slowMoActive: false, timeScale: 1.0 });

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown, { passive: true });
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp, { passive: true });
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    // 7. Start simulation & render loop
    this.lastTimeMs = performance.now();
    this.tick();
  }

  private applyResponsiveCamera(width: number, height: number, forceFrame: boolean): void {
    const aspect = Math.max(0.35, width / Math.max(1, height));
    const bucket: 'portrait' | 'compact' | 'desktop' =
      aspect < 0.85 ? 'portrait' : aspect < 1.25 ? 'compact' : 'desktop';

    this.camera.aspect = aspect;
    if (bucket === 'portrait') {
      this.camera.fov = 56;
      this.controls.maxDistance = 114;
    } else if (bucket === 'compact') {
      this.camera.fov = 44;
      this.controls.maxDistance = 84;
    } else {
      this.camera.fov = 40;
      this.controls.maxDistance = 78;
    }

    if (forceFrame || this.lastLayoutBucket !== bucket) {
      if (bucket === 'portrait') {
        // Compute distance so the full 48m bridge + both abutments sit cleanly inside narrow 390px phone screens
        this.camera.position.set(55.0, 23.0, 74.0);
        this.controls.target.set(0, -0.5, 0);
      } else if (bucket === 'compact') {
        this.camera.position.set(34.0, 15.8, 46.5);
        this.controls.target.set(0, 0.8, 0);
      } else {
        this.camera.position.set(32.5, 14.8, 41.5);
        this.controls.target.set(0, 1.0, 0);
      }
      this.lastLayoutBucket = bucket;
    }

    this.camera.updateProjectionMatrix();
    this.controls.update();
    if (enforceCameraBounds(this.camera.position, this.controls.target, 3.5)) {
      this.camera.lookAt(this.controls.target);
    }
  }

  private setupLighting(): void {
    // Dynamic sky / canyon earth hemisphere bounce driven by day-night cycle
    const hemi = new THREE.HemisphereLight('#9ed6ff', '#9c8566', 0.88);
    hemi.position.set(0, 60, 0);
    this.scene.add(hemi);
    this.hemiLight = hemi;

    // Crisp shadow-casting solar/lunar key directional light (2048 GPU = 3.2cm/texel on 66m frustum, 1024 software GL)
    const sun = new THREE.DirectionalLight('#fff5e0', 2.55);
    sun.position.set(34, 46, 28);
    sun.castShadow = this.qualityProfile.useShadows;
    const shadowSize = this.qualityProfile.shadowMapSize;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    sun.shadow.camera.near = 8;
    sun.shadow.camera.far = 148;
    sun.shadow.camera.left = -33;
    sun.shadow.camera.right = 33;
    sun.shadow.camera.top = 22;
    sun.shadow.camera.bottom = -18;
    sun.shadow.bias = -0.00028;
    sun.shadow.normalBias = 0.018;
    sun.shadow.radius = 2.2;
    this.scene.add(sun);
    this.sunLight = sun;

    // Sculpted opposing atmospheric rim light for crisp ray-traced-look metallic flange highlights
    const rim = new THREE.DirectionalLight('#7ac4ff', 0.65);
    rim.position.set(-32, 22, -34);
    this.scene.add(rim);
    this.rimLight = rim;

    // Architectural warm nocturnal bridge deck lighting pools (auto-ignite at dusk & night!)
    for (const lx of [-14.0, 0.0, 14.0]) {
      const lampPool = new THREE.PointLight('#ffca74', 0, 28, 1.5);
      lampPool.position.set(lx, 4.2, 0);
      this.scene.add(lampPool);
      this.bridgeNightLights.push(lampPool);
    }
  }

  private applyDayNightLighting(dn: DayNightLightingState): void {
    this.sunLight.position.set(dn.sunPosition.x, dn.sunPosition.y, dn.sunPosition.z);
    this.sunLight.color.setRGB(dn.keyLightColor.r, dn.keyLightColor.g, dn.keyLightColor.b);
    this.sunLight.intensity = dn.keyLightIntensity;

    this.hemiLight.color.setRGB(dn.hemiSkyColor.r, dn.hemiSkyColor.g, dn.hemiSkyColor.b);
    this.hemiLight.groundColor.setRGB(
      dn.hemiGroundColor.r,
      dn.hemiGroundColor.g,
      dn.hemiGroundColor.b
    );
    this.hemiLight.intensity = dn.hemiIntensity;

    this.rimLight.color.setRGB(dn.rimLightColor.r, dn.rimLightColor.g, dn.rimLightColor.b);
    this.rimLight.intensity = dn.rimLightIntensity;

    this.scene.environmentIntensity = dn.envIntensity;

    this.currentDepthFog = computeAdaptiveDepthFogRange(
      this.camera.position.length(),
      dn.nightLampFactor
    );
    this.sceneFog.color.setRGB(dn.fogColor.r, dn.fogColor.g, dn.fogColor.b);
    this.sceneFog.near = this.currentDepthFog.near;
    this.sceneFog.far = this.currentDepthFog.far;
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setRGB(
        dn.fogColor.r,
        dn.fogColor.g,
        dn.fogColor.b,
        THREE.SRGBColorSpace
      );
    }
    this.renderer.toneMappingExposure = dn.exposure;

    // Automatically ignite warm architectural bridge luminaires & brighter truck beams at dusk/night
    const lampIntensity = dn.nightLampFactor * 15.5;
    for (const pl of this.bridgeNightLights) {
      pl.intensity = lampIntensity;
    }
    if (this.lampLensMat) {
      this.lampLensMat.emissiveIntensity = 0.5 + dn.nightLampFactor * 2.2;
    }
    if (this.headlightMat) {
      this.headlightMat.emissiveIntensity = 0.65 + dn.nightLampFactor * 2.4;
    }
    if (this.taillightMat) {
      this.taillightMat.emissiveIntensity = 0.5 + dn.nightLampFactor * 1.9;
    }
    if (this.postProcessing) {
      this.postProcessing.updateForLighting(dn, this.currentDepthFog, this.cameraShakeAmp * 0.55);
    }
  }

  private trackMaps(maps: PBRMapSet): PBRMapSet {
    this.texturesToDispose.push(maps.map, maps.normalMap, maps.roughnessMap);
    if (maps.metalnessMap) {
      this.texturesToDispose.push(maps.metalnessMap);
    }
    return maps;
  }

  private buildSceneAssets(): void {
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);

    // Generate all vivid next-level procedural Canvas 2D PBR texture packs (Sobel RGB Normal + Metalness + Roughness)
    const vermilionMaps = this.trackMaps(createPaintedSteelMaps('#EC481C', maxAniso, 1));
    const cobaltMaps = this.trackMaps(createPaintedSteelMaps('#166CC2', maxAniso, 2));
    const tealMaps = this.trackMaps(createPaintedSteelMaps('#109A8E', maxAniso, 3));
    const yellowMaps = this.trackMaps(createPaintedSteelMaps('#FFB703', maxAniso, 4));
    const graphiteMaps = this.trackMaps(createGraphiteSteelMaps(maxAniso));
    const concreteMaps = this.trackMaps(createConcreteMaps(maxAniso));
    const ballastMaps = this.trackMaps(createBallastBlockMaps(maxAniso));
    const asphaltMaps = this.trackMaps(createAsphaltDeckMaps(maxAniso));
    const hazardMaps = this.trackMaps(createHazardStripeMaps(maxAniso));
    const terrainMaps = this.trackMaps(createTerrainMaps(maxAniso));
    const waterNormal = createWaterNormalMap(maxAniso);
    const portalSignTex = createPortalSignTexture(maxAniso);
    const bridgeNameplateTex = createBridgeNameplateTexture(maxAniso);
    const contactShadowTex = createContactShadowTexture();
    this.texturesToDispose.push(waterNormal, portalSignTex, bridgeNameplateTex, contactShadowTex);

    const qp = this.qualityProfile;

    // Shared calibrated industrial PBR set: authentic satin structural steel & epoxy paint
    // Texture channels strictly respect GPU MAX_TEXTURE_IMAGE_UNITS budget (zero Chrome overflow)
    const graphiteMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: graphiteMaps.map,
      normalMap: qp.useNormalMap ? graphiteMaps.normalMap : null,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: qp.useRoughnessMap ? graphiteMaps.roughnessMap : null,
      roughness: 0.56,
      metalness: 0.72,
      clearcoat: 0.06,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.88,
    });

    const machinedSteelMat = new THREE.MeshPhysicalMaterial({
      color: '#cfdbe6',
      roughness: 0.30,
      metalness: 0.86,
      clearcoat: 0.12,
      clearcoatRoughness: 0.36,
      envMapIntensity: 1.08,
    });

    const bronzeBushingMat = new THREE.MeshPhysicalMaterial({
      color: '#d29a46',
      roughness: 0.34,
      metalness: 0.82,
      clearcoat: 0.12,
      clearcoatRoughness: 0.38,
      envMapIntensity: 1.08,
    });

    // Galvanized hex bolts catch crisp subtle glints without blinding mirror spikes
    const boltSteelMat = new THREE.MeshPhysicalMaterial({
      color: '#b4c5d3',
      roughness: 0.32,
      metalness: 0.84,
      clearcoat: 0.10,
      clearcoatRoughness: 0.38,
      envMapIntensity: 1.05,
    });

    const tealMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: tealMaps.map,
      normalMap: qp.useNormalMap ? tealMaps.normalMap : null,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: qp.useRoughnessMap ? tealMaps.roughnessMap : null,
      metalnessMap: qp.useMetalnessMap ? (tealMaps.metalnessMap ?? null) : null,
      roughness: 0.70,
      metalness: 0.62,
      clearcoat: 0.08,
      clearcoatRoughness: 0.56,
      envMapIntensity: 0.78,
    });

    const yellowPaintMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: yellowMaps.map,
      normalMap: qp.useNormalMap ? yellowMaps.normalMap : null,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughnessMap: qp.useRoughnessMap ? yellowMaps.roughnessMap : null,
      metalnessMap: qp.useMetalnessMap ? (yellowMaps.metalnessMap ?? null) : null,
      roughness: 0.52,
      metalness: 0.45,
      clearcoat: 0.24,
      clearcoatRoughness: 0.38,
      envMapIntensity: 0.95,
    });

    const hazardMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: hazardMaps.map,
      normalMap: qp.useNormalMap ? hazardMaps.normalMap : null,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: qp.useRoughnessMap ? hazardMaps.roughnessMap : null,
      roughness: 0.48,
      metalness: 0.18,
      clearcoat: 0.12,
      clearcoatRoughness: 0.45,
    });

    const portalSignMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: portalSignTex,
      roughness: 0.44,
      metalness: 0.14,
    });

    const bridgeNameplateMat = new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: bridgeNameplateTex,
      roughness: 0.44,
      metalness: 0.52,
      clearcoat: 0.14,
      clearcoatRoughness: 0.42,
      envMapIntensity: 0.92,
    });

    const lampLensMat = new THREE.MeshStandardMaterial({
      color: '#fff8e1',
      emissive: '#ffd98a',
      emissiveIntensity: 0.55,
      roughness: 0.18,
      metalness: 0.08,
    });
    this.lampLensMat = lampLensMat;

    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: concreteMaps.map,
      normalMap: qp.useNormalMap ? concreteMaps.normalMap : null,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: qp.useRoughnessMap ? concreteMaps.roughnessMap : null,
      roughness: 0.86,
      metalness: 0.02,
    });

    const concreteBallastMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: ballastMaps.map,
      normalMap: qp.useNormalMap ? ballastMaps.normalMap : null,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: qp.useRoughnessMap ? ballastMaps.roughnessMap : null,
      roughness: 0.80,
      metalness: 0.06,
    });

    const asphaltMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: asphaltMaps.map,
      normalMap: qp.useNormalMap ? asphaltMaps.normalMap : null,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: qp.useRoughnessMap ? asphaltMaps.roughnessMap : null,
      roughness: 0.86,
      metalness: 0.06,
      envMapIntensity: 1.15,
    });

    const terrainMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: terrainMaps.map,
      normalMap: qp.useNormalMap ? terrainMaps.normalMap : null,
      normalScale: new THREE.Vector2(1.45, 1.45),
      roughnessMap: qp.useRoughnessMap ? terrainMaps.roughnessMap : null,
      roughness: 0.94,
      metalness: 0.0,
    });

    const rockMat = new THREE.MeshStandardMaterial({
      color: '#9b8d7d',
      roughness: 0.90,
      metalness: 0.04,
      flatShading: true,
    });

    const rubberMat = new THREE.MeshStandardMaterial({
      color: '#1b2026',
      roughness: 0.86,
      metalness: 0.06,
    });

    const cabGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#113a5c',
      roughness: 0.04,
      metalness: 0.16,
      ior: 1.52,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 2.15,
    });

    const amberBeaconMat = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#d97706',
      emissiveIntensity: 0.62,
      roughness: 0.22,
      metalness: 0.1,
    });

    const headlightMat = new THREE.MeshStandardMaterial({
      color: '#fff9e6',
      emissive: '#fef0c7',
      emissiveIntensity: 0.65,
      roughness: 0.18,
      metalness: 0.1,
    });
    this.headlightMat = headlightMat;

    const taillightMat = new THREE.MeshStandardMaterial({
      color: '#c92a2a',
      emissive: '#dc2626',
      emissiveIntensity: 0.48,
      roughness: 0.25,
    });
    this.taillightMat = taillightMat;

    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });

    this.materialsToDispose.push(
      graphiteMat,
      machinedSteelMat,
      bronzeBushingMat,
      boltSteelMat,
      tealMat,
      yellowPaintMat,
      hazardMat,
      portalSignMat,
      bridgeNameplateMat,
      lampLensMat,
      concreteMat,
      concreteBallastMat,
      asphaltMat,
      terrainMat,
      rockMat,
      rubberMat,
      cabGlassMat,
      amberBeaconMat,
      headlightMat,
      taillightMat,
      contactShadowMat
    );

    // 1. Contextual Gorge Environment (sunlit cumulus sky, stratified cliffs, abutments, river, boulders, pines)
    this.gorgeEnv = createGorgeEnvironment({
      concrete: concreteMat,
      asphalt: asphaltMat,
      terrain: terrainMat,
      rock: rockMat,
      graphiteSteel: graphiteMat,
      hazardYellow: hazardMat,
      waterNormal,
    });
    this.scene.add(this.gorgeEnv.group);

    // 2. Mechanical Bearings (fixed pin left, roller expansion right with bronze collars) & Expansion Joints
    const halfSpan = SPAN_LENGTH / 2;
    const bearingMats = {
      graphiteSteel: graphiteMat,
      machinedSteel: machinedSteelMat,
      accentTeal: tealMat,
      bronzeBushing: bronzeBushingMat,
    };

    for (const pz of [-HALF_WIDTH, HALF_WIDTH]) {
      const fixedBearing = createFixedPinBearing(bearingMats);
      fixedBearing.position.set(-halfSpan, -0.61, pz);
      this.scene.add(fixedBearing);

      const roller = createRollerBearing(bearingMats);
      roller.group.position.set(halfSpan, -0.61, pz);
      this.scene.add(roller.group);
      this.rollerBearings.push(roller);
    }

    for (const sx of [-halfSpan, halfSpan]) {
      const joint = createExpansionJoint(BRIDGE_WIDTH - 0.55, machinedSteelMat);
      joint.position.set(sx, 0.23, 0);
      this.scene.add(joint);
    }

    // 3. Profiled ExtrudeGeometry H-beams and I-beams (with integrated web stiffeners on primary chords)
    const beamGeos: Record<MemberCategory, THREE.BufferGeometry> = {
      bottom_chord: createProfiledBeamUnitGeometry(0.42, 0.44, 0.068, 0.055, true),
      top_chord: createProfiledBeamUnitGeometry(0.42, 0.42, 0.066, 0.052, true),
      diagonal: createProfiledBeamUnitGeometry(0.32, 0.34, 0.054, 0.044, false),
      floor_beam: createProfiledBeamUnitGeometry(0.30, 0.46, 0.058, 0.044, false),
      top_strut: createProfiledBeamUnitGeometry(0.28, 0.28, 0.046, 0.038, false),
      upper_bracing: createProfiledBeamUnitGeometry(0.18, 0.20, 0.036, 0.030, false),
      lower_bracing: createProfiledBeamUnitGeometry(0.18, 0.20, 0.036, 0.030, false),
      portal_strut: createProfiledBeamUnitGeometry(0.22, 0.24, 0.040, 0.034, false),
    };
    Object.values(beamGeos).forEach((g) => this.geometriesToDispose.push(g));

    const categoryStyle = (
      cat: MemberCategory
    ): { maps: PBRMapSet; color: string; metal: number; rough: number; clearcoat: number } => {
      switch (cat) {
        case 'bottom_chord':
        case 'top_chord':
          return { maps: vermilionMaps, color: '#EC481C', metal: 0.64, rough: 0.68, clearcoat: 0.08 };
        case 'diagonal':
          return { maps: cobaltMaps, color: '#166CC2', metal: 0.64, rough: 0.68, clearcoat: 0.08 };
        case 'upper_bracing':
        case 'lower_bracing':
        case 'top_strut':
        case 'portal_strut':
          return { maps: tealMaps, color: '#109A8E', metal: 0.62, rough: 0.72, clearcoat: 0.06 };
        case 'floor_beam':
          return { maps: graphiteMaps, color: '#313d48', metal: 0.70, rough: 0.58, clearcoat: 0.05 };
      }
    };

    const bridgeGroup = new THREE.Group();
    this.scene.add(bridgeGroup);

    this.engine.members.forEach((member, idx) => {
      const style = categoryStyle(member.category);
      const memberMetalnessMap = qp.useMetalnessMap ? (style.maps.metalnessMap ?? null) : null;
      const mat = new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        map: style.maps.map,
        normalMap: qp.useNormalMap ? style.maps.normalMap : null,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughnessMap: qp.useRoughnessMap ? style.maps.roughnessMap : null,
        metalnessMap: memberMetalnessMap,
        roughness: style.rough,
        metalness: style.metal,
        clearcoat: style.clearcoat,
        clearcoatRoughness: 0.58,
        envMapIntensity: 0.80,
        emissive: new THREE.Color('#ff5e00'),
        emissiveIntensity: 0,
      });
      this.materialsToDispose.push(mat);

      const geo = beamGeos[member.category];
      const mainMesh = new THREE.Mesh(geo, mat);
      mainMesh.castShadow = true;
      mainMesh.receiveShadow = true;
      mainMesh.userData = { inspectType: 'member', memberIndex: idx };
      bridgeGroup.add(mainMesh);

      const halfMeshA = new THREE.Mesh(geo, mat);
      halfMeshA.castShadow = true;
      halfMeshA.receiveShadow = true;
      halfMeshA.visible = false;
      halfMeshA.userData = { inspectType: 'member', memberIndex: idx };
      bridgeGroup.add(halfMeshA);

      const halfMeshB = new THREE.Mesh(geo, mat);
      halfMeshB.castShadow = true;
      halfMeshB.receiveShadow = true;
      halfMeshB.visible = false;
      halfMeshB.userData = { inspectType: 'member', memberIndex: idx };
      bridgeGroup.add(halfMeshB);

      this.inspectableMeshes.push(mainMesh, halfMeshA, halfMeshB);

      this.memberVisuals.push({
        memberIndex: idx,
        category: member.category,
        mainMesh,
        halfMeshA,
        halfMeshB,
        material: mat,
        baseColor: new THREE.Color(style.color),
        baseMap: style.maps.map,
        baseMetalnessMap: memberMetalnessMap,
        baseMetalness: style.metal,
        baseRoughness: style.rough,
        baseClearcoat: style.clearcoat,
      });
    });

    // 4. Merged Dual Gusset Plates (34 draw calls instead of 68, zero visual loss) + ~680 InstancedMesh Hex Bolts
    const plateOffsetZ = 0.245;
    const makeDualGussetGeo = (w: number, h: number, t: number, isTop: boolean): THREE.BufferGeometry => {
      const outer = createGussetPlateGeometry(w, h, t, isTop);
      outer.translate(0, 0, plateOffsetZ);
      const inner = createGussetPlateGeometry(w, h, t, isTop);
      inner.translate(0, 0, -plateOffsetZ);
      return mergeStaticPartGeometries([outer, inner]);
    };
    const topDualGussetGeo = makeDualGussetGeo(1.52, 1.06, 0.048, true);
    const botDualGussetGeo = makeDualGussetGeo(1.58, 1.12, 0.048, false);
    const hexBoltGeo = createHexBoltGeometry();
    this.geometriesToDispose.push(topDualGussetGeo, botDualGussetGeo, hexBoltGeo);

    const botBoltPattern: Array<[number, number]> = [
      [-0.58, -0.14],
      [-0.34, -0.14],
      [0.0, -0.14],
      [0.34, -0.14],
      [0.58, -0.14],
      [-0.46, 0.08],
      [-0.26, 0.30],
      [0.0, 0.14],
      [0.26, 0.30],
      [0.46, 0.08],
    ];
    const topBoltPattern: Array<[number, number]> = botBoltPattern.map(([x, y]) => [x, -y]);

    for (const node of this.engine.nodes) {
      const isTop = node.tier === 'top';
      const geo = isTop ? topDualGussetGeo : botDualGussetGeo;

      const mesh = new THREE.Mesh(geo, graphiteMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { inspectType: 'node', nodeId: node.id };
      bridgeGroup.add(mesh);

      this.inspectableMeshes.push(mesh);
      this.gussetVisuals.push({ nodeId: node.id, mesh, isTop });

      const pattern = isTop ? topBoltPattern : botBoltPattern;
      for (const [bx, by] of pattern) {
        this.boltBindings.push({
          nodeId: node.id,
          localOffset: new THREE.Vector3(bx, by, plateOffsetZ + 0.025),
          zSign: 1,
        });
        this.boltBindings.push({
          nodeId: node.id,
          localOffset: new THREE.Vector3(bx, by, -(plateOffsetZ + 0.025)),
          zSign: -1,
        });
      }
    }

    this.boltInstanced = new THREE.InstancedMesh(hexBoltGeo, boltSteelMat, this.boltBindings.length);
    this.boltInstanced.castShadow = false;
    this.boltInstanced.receiveShadow = true;
    this.boltInstanced.frustumCulled = false;
    bridgeGroup.add(this.boltInstanced);

    // 4b. Overhead Portal Clearance Signs ("ALT. MÁX. 4.8 m") at both entry portals
    for (const portalIdx of [0, NUM_BAYS - 1]) {
      const signGroup = createPortalClearanceSign(BRIDGE_WIDTH, portalSignMat, graphiteMat);
      bridgeGroup.add(signGroup);
      this.portalSigns.push({
        leftNodeId: this.engine.topLeftIds[portalIdx],
        rightNodeId: this.engine.topRightIds[portalIdx],
        group: signGroup,
      });
    }

    // 4c. Architectural Industrial Bridge Luminaires mounted symmetrically on top-chord nodes
    for (const lampIdx of [1, 3, 4, 6]) {
      const leftLamp = createBridgeLampPost(graphiteMat, lampLensMat, 1);
      bridgeGroup.add(leftLamp);
      this.lampPosts.push({ nodeId: this.engine.topLeftIds[lampIdx], group: leftLamp });

      const rightLamp = createBridgeLampPost(graphiteMat, lampLensMat, -1);
      bridgeGroup.add(rightLamp);
      this.lampPosts.push({ nodeId: this.engine.topRightIds[lampIdx], group: rightLamp });
    }

    // 4d. Mid-span architectural steel identification plaques ("PUENTE WARREN · LUZ 48 m")
    const rightPlaque = createMidSpanNameplate(bridgeNameplateMat, graphiteMat, 1);
    bridgeGroup.add(rightPlaque);
    this.nameplates.push({
      nodeA: this.engine.topRightIds[3],
      nodeB: this.engine.topRightIds[4],
      zFacingSign: 1,
      group: rightPlaque,
    });

    const leftPlaque = createMidSpanNameplate(bridgeNameplateMat, graphiteMat, -1);
    bridgeGroup.add(leftPlaque);
    this.nameplates.push({
      nodeA: this.engine.topLeftIds[3],
      nodeB: this.engine.topLeftIds[4],
      zFacingSign: -1,
      group: leftPlaque,
    });

    // 5. Consolidated Articulated Road Deck Bays (5 merged meshes/bay = 40 draw calls instead of 152, 100% identical visuals)
    const deckWidth = BRIDGE_WIDTH - 0.62;
    const deckSlabGeo = new THREE.BoxGeometry(BAY_LENGTH + 0.04, 0.24, deckWidth);
    deckSlabGeo.translate(0, 0.12, 0);

    const bayGraphiteParts: THREE.BufferGeometry[] = [];
    for (const sz of [-2.4, -0.8, 0.8, 2.4]) {
      const sg = createProfiledBeamUnitGeometry(0.18, 0.28, 0.036, 0.028, false);
      sg.scale(1, 1, BAY_LENGTH - 0.2);
      sg.rotateY(Math.PI / 2);
      sg.translate(0, -0.11, sz);
      bayGraphiteParts.push(sg);
    }

    const bayTealParts: THREE.BufferGeometry[] = [];
    for (const cz of [-1.55, 1.55]) {
      const cg = new THREE.CylinderGeometry(0.065, 0.065, BAY_LENGTH + 0.02, 8);
      cg.rotateZ(Math.PI / 2);
      cg.translate(0, -0.32, cz);
      bayTealParts.push(cg);
    }

    const bayConcreteParts: THREE.BufferGeometry[] = [];
    const bayHazardParts: THREE.BufferGeometry[] = [];
    for (const sideSign of [-1, 1]) {
      const zCurb = sideSign * (deckWidth / 2 - 0.12);
      const curb = new THREE.BoxGeometry(BAY_LENGTH + 0.02, 0.22, 0.34);
      curb.translate(0, 0.28, zCurb);
      bayConcreteParts.push(curb);

      const zRail = sideSign * (deckWidth / 2 - 0.06);
      const topRail = new THREE.BoxGeometry(BAY_LENGTH + 0.01, 0.09, 0.07);
      topRail.translate(0, 1.12, zRail);
      bayTealParts.push(topRail);

      const midRail = new THREE.BoxGeometry(BAY_LENGTH + 0.01, 0.14, 0.06);
      midRail.translate(0, 0.72, zRail);
      bayHazardParts.push(midRail);

      for (const px of [-2.0, 0, 2.0]) {
        const post = new THREE.BoxGeometry(0.09, 0.96, 0.09);
        post.translate(px, 0.70, zRail);
        bayGraphiteParts.push(post);
      }
    }

    const bayGraphiteGeo = mergeStaticPartGeometries(bayGraphiteParts);
    const bayTealGeo = mergeStaticPartGeometries(bayTealParts);
    const bayConcreteGeo = mergeStaticPartGeometries(bayConcreteParts);
    const bayHazardGeo = mergeStaticPartGeometries(bayHazardParts);
    this.geometriesToDispose.push(
      deckSlabGeo,
      bayGraphiteGeo,
      bayTealGeo,
      bayConcreteGeo,
      bayHazardGeo
    );

    for (let i = 0; i < NUM_BAYS; i++) {
      const bayGroup = new THREE.Group();

      const slab = new THREE.Mesh(deckSlabGeo, asphaltMat);
      slab.receiveShadow = true;
      slab.castShadow = true;
      bayGroup.add(slab);

      const steelSub = new THREE.Mesh(bayGraphiteGeo, graphiteMat);
      steelSub.castShadow = true;
      bayGroup.add(steelSub);

      const tealSub = new THREE.Mesh(bayTealGeo, tealMat);
      tealSub.castShadow = true;
      bayGroup.add(tealSub);

      const curbSub = new THREE.Mesh(bayConcreteGeo, concreteMat);
      curbSub.receiveShadow = true;
      bayGroup.add(curbSub);

      const hazardSub = new THREE.Mesh(bayHazardGeo, hazardMat);
      bayGroup.add(hazardSub);

      bridgeGroup.add(bayGroup);
      this.deckBays.push({ bayIndex: i, group: bayGroup });
    }

    // 6. Heavy Industrial Ballast Test Truck
    this.truck = createIndustrialTestTruck({
      yellowPaint: yellowPaintMat,
      hazardStripes: hazardMat,
      graphiteSteel: graphiteMat,
      machinedSteel: machinedSteelMat,
      concreteBallast: concreteBallastMat,
      rubberTire: rubberMat,
      cabGlass: cabGlassMat,
      amberBeacon: amberBeaconMat,
      headlight: headlightMat,
      taillight: taillightMat,
      contactShadow: contactShadowMat,
    });
    this.truck.setLoadTons(this.state.loadTons);
    this.scene.add(this.truck.group);
  }

  /**
   * Builds precision 3D visual markers for interactive structural node & member inspection:
   * - Highlighted specific node reticle (core sphere + crisp dual halo ring visible cleanly on top of gussets)
   * - Secondary bar-endpoint indicator
   * - Optional 34-node instanced guide markers when "Inspección" mode is toggled on
   */
  private buildInspectionVisuals(): void {
    this.nodeHighlightGroup = new THREE.Group();
    this.nodeHighlightGroup.visible = false;

    const coreGeo = new THREE.SphereGeometry(0.28, 18, 14);
    this.nodeHighlightCoreMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.96,
      depthTest: false,
      toneMapped: false,
    });
    const coreMesh = new THREE.Mesh(coreGeo, this.nodeHighlightCoreMat);
    coreMesh.renderOrder = 22;
    this.nodeHighlightGroup.add(coreMesh);

    const ringGeo = new THREE.TorusGeometry(0.62, 0.055, 12, 32);
    this.nodeHighlightRingMat = new THREE.MeshBasicMaterial({
      color: '#00c8ff',
      transparent: true,
      opacity: 0.94,
      depthTest: false,
      toneMapped: false,
    });
    const outerRing = new THREE.Mesh(ringGeo, this.nodeHighlightRingMat);
    outerRing.renderOrder = 21;
    this.nodeHighlightOuterRing = outerRing;
    this.nodeHighlightGroup.add(outerRing);

    const crossRing = new THREE.Mesh(ringGeo, this.nodeHighlightRingMat);
    crossRing.rotation.y = Math.PI / 2;
    crossRing.scale.setScalar(0.84);
    crossRing.renderOrder = 21;
    this.nodeHighlightGroup.add(crossRing);

    this.scene.add(this.nodeHighlightGroup);

    // Secondary muted marker on the opposite endpoint of the inspected structural bar
    const otherGeo = new THREE.SphereGeometry(0.18, 14, 12);
    const otherMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.72,
      depthTest: false,
      toneMapped: false,
    });
    this.otherNodeMarker = new THREE.Mesh(otherGeo, otherMat);
    this.otherNodeMarker.visible = false;
    this.otherNodeMarker.renderOrder = 20;
    this.scene.add(this.otherNodeMarker);

    // Subtle 34-node locator spheres shown when Inspection Mode toggle is active
    const allNodesGeo = new THREE.SphereGeometry(0.24, 12, 10);
    const allNodesMat = new THREE.MeshBasicMaterial({
      color: '#e0f4ff',
      transparent: true,
      opacity: 0.76,
      depthTest: false,
      toneMapped: false,
    });
    this.inspectionNodesInstanced = new THREE.InstancedMesh(
      allNodesGeo,
      allNodesMat,
      this.engine.nodes.length
    );
    this.inspectionNodesInstanced.frustumCulled = false;
    this.inspectionNodesInstanced.visible = this.state.inspectMode;
    this.inspectionNodesInstanced.renderOrder = 18;
    this.scene.add(this.inspectionNodesInstanced);

    this.geometriesToDispose.push(coreGeo, ringGeo, otherGeo, allNodesGeo);
    this.materialsToDispose.push(
      this.nodeHighlightCoreMat,
      this.nodeHighlightRingMat,
      otherMat,
      allNodesMat
    );
  }

  private buildAtmosphericAndFailureFX(): void {
    // 1. Aerodynamic lateral wind streamline ribbons (42 instances in 1 draw call)
    const streakCount = 42;
    const streakGeo = new THREE.PlaneGeometry(4.4, 0.065);
    this.windMat = new THREE.MeshBasicMaterial({
      color: '#f4f9ff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.geometriesToDispose.push(streakGeo);
    this.materialsToDispose.push(this.windMat);

    this.windInstanced = new THREE.InstancedMesh(streakGeo, this.windMat, streakCount);
    this.windInstanced.frustumCulled = false;
    this.windInstanced.visible = false;

    for (let i = 0; i < streakCount; i++) {
      const seed = (i + 1) * 19.37;
      const frac = (n: number) => n - Math.floor(n);
      this.windStreaks.push({
        x: (frac(Math.sin(seed * 1.13) * 43758.5) - 0.5) * 48,
        y: -1.5 + frac(Math.sin(seed * 2.41) * 43758.5) * 10.5,
        z: (frac(Math.sin(seed * 3.79) * 43758.5) - 0.5) * 28,
        speedMul: 0.78 + frac(Math.sin(seed * 4.17) * 43758.5) * 0.52,
        phase: frac(Math.sin(seed * 5.23) * 43758.5) * Math.PI * 2,
        lengthMul: 0.72 + frac(Math.sin(seed * 6.11) * 43758.5) * 0.65,
      });
    }
    this.scene.add(this.windInstanced);

    // 2. Pooled structural rupture sparks/shrapnel + exhaust wisps + water spray particles
    const maxParticles = 210;
    const positions = new Float32Array(maxParticles * 3);
    const colors = new Float32Array(maxParticles * 3);
    for (let i = 0; i < maxParticles; i++) {
      positions[i * 3 + 1] = -999; // parked offscreen when inactive
      this.particleSlots.push({
        active: false,
        life: 0,
        maxLife: 1,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        r: 1,
        g: 1,
        b: 1,
        gravity: -14,
      });
    }

    const pGeo = new THREE.BufferGeometry();
    this.particlePosAttr = new THREE.BufferAttribute(positions, 3);
    this.particleColAttr = new THREE.BufferAttribute(colors, 3);
    pGeo.setAttribute('position', this.particlePosAttr);
    pGeo.setAttribute('color', this.particleColAttr);

    const softTex = createSoftParticleTexture();
    this.texturesToDispose.push(softTex);
    const pMat = new THREE.PointsMaterial({
      size: 0.64,
      map: softTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.geometriesToDispose.push(pGeo);
    this.materialsToDispose.push(pMat);

    this.particlePoints = new THREE.Points(pGeo, pMat);
    this.particlePoints.frustumCulled = false;
    this.scene.add(this.particlePoints);

    // 3. Expanding river water splash foam rings
    const ringGeo = new THREE.RingGeometry(0.45, 0.82, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.geometriesToDispose.push(ringGeo);

    for (let i = 0; i < 10; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: '#e6f4f8',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      this.materialsToDispose.push(rMat);
      const mesh = new THREE.Mesh(ringGeo, rMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.splashRings.push({
        mesh,
        material: rMat,
        active: false,
        life: 0,
        maxLife: 1.4,
      });
    }

    // 4. Dual InstancedMesh 3D Failure Debris System (tumbling metallic shards + volumetric concrete dust)
    this.debrisSystem = new FailureDebrisSystem(260, 150);
    this.scene.add(this.debrisSystem.group);
  }

  private spawnParticleBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    kind: 'rupture' | 'splash'
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.particleSlots.length && spawned < count; i++) {
      const slot = this.particleSlots[i];
      if (slot.active) continue;

      const angle = (spawned / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.7;
      slot.active = true;
      slot.life = 0;
      slot.x = x + (Math.random() - 0.5) * 0.35;
      slot.y = y + (Math.random() - 0.5) * 0.25;
      slot.z = z + (Math.random() - 0.5) * 0.35;

      if (kind === 'rupture') {
        const speed = 2.8 + Math.random() * 6.2;
        const roll = spawned % 5;
        const isHotSpark = roll <= 2;
        const isDebris = roll === 3;
        slot.maxLife = isHotSpark
          ? 0.62 + Math.random() * 0.42
          : isDebris
          ? 0.85 + Math.random() * 0.45
          : 1.05 + Math.random() * 0.55;
        slot.vx = Math.cos(angle) * speed;
        slot.vy = (isHotSpark ? 2.2 : 1.4) + Math.random() * 4.8;
        slot.vz = Math.sin(angle) * speed;
        slot.gravity = isHotSpark ? -14.8 : isDebris ? -18.0 : -3.2;
        if (isHotSpark) {
          slot.r = 1.0;
          slot.g = 0.78 + Math.random() * 0.22;
          slot.b = 0.22 + Math.random() * 0.18;
        } else if (isDebris) {
          // Sheared dark metallic rivet / paint chip shrapnel
          slot.r = 0.34;
          slot.g = 0.39;
          slot.b = 0.45;
        } else {
          // Pale steel stress dust puff
          slot.r = 0.90;
          slot.g = 0.92;
          slot.b = 0.95;
        }
      } else {
        const speed = 1.4 + Math.random() * 3.4;
        slot.maxLife = 0.75 + Math.random() * 0.55;
        slot.vx = Math.cos(angle) * speed;
        slot.vy = 3.2 + Math.random() * 4.6;
        slot.vz = Math.sin(angle) * speed;
        slot.gravity = -12.0;
        slot.r = 0.86;
        slot.g = 0.94;
        slot.b = 0.98;
      }
      spawned++;
    }
  }

  private spawnSplashRing(x: number, z: number): void {
    for (const slot of this.splashRings) {
      if (!slot.active) {
        slot.active = true;
        slot.life = 0;
        slot.maxLife = 1.45;
        slot.mesh.position.set(x, WATER_LEVEL_Y + 0.06, z);
        slot.mesh.scale.set(1, 1, 1);
        slot.material.opacity = 0.78;
        slot.mesh.visible = true;
        return;
      }
    }
  }

  private clearDynamicFX(): void {
    const posArr = this.particlePosAttr.array as Float32Array;
    for (let i = 0; i < this.particleSlots.length; i++) {
      this.particleSlots[i].active = false;
      posArr[i * 3 + 1] = -999;
    }
    this.particlePosAttr.needsUpdate = true;

    for (const ring of this.splashRings) {
      ring.active = false;
      ring.mesh.visible = false;
    }

    this.debrisSystem.clear();
  }

  private spawnExhaustWisp(): void {
    for (let i = 0; i < this.particleSlots.length; i++) {
      const slot = this.particleSlots[i];
      if (slot.active) continue;

      _exhaustWorld.copy(_exhaustLocal).applyMatrix4(this.truck.group.matrixWorld);
      const windPushZ = (this.state.windKmh / 140) * 3.8;
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.9 + Math.random() * 0.45;
      slot.x = _exhaustWorld.x + (Math.random() - 0.5) * 0.08;
      slot.y = _exhaustWorld.y + 0.05;
      slot.z = _exhaustWorld.z + (Math.random() - 0.5) * 0.08;
      slot.vx = -0.35 + (Math.random() - 0.5) * 0.28;
      slot.vy = 1.25 + Math.random() * 0.55;
      slot.vz = windPushZ + (Math.random() - 0.5) * 0.35;
      slot.gravity = 0.25; // Warm exhaust rises softly
      slot.r = 0.76;
      slot.g = 0.79;
      slot.b = 0.82;
      return;
    }
  }

  private updateAtmosphericAndFailureFX(dt: number): void {
    // 1. Drain engine failure & splash event queues (synchronized InstancedMesh shards/concrete dust, sparks & spatial audio)
    while (this.engine.pendingFailureEvents.length > 0) {
      const ev = this.engine.pendingFailureEvents.shift()!;
      this.latestFailureEventPos = { x: ev.x, y: ev.y, z: ev.z };
      this.cameraShakeAmp = Math.min(0.24, this.cameraShakeAmp + 0.14);
      this.spawnParticleBurst(ev.x, ev.y, ev.z, 26, 'rupture');
      this.debrisSystem.spawnFailureBurst(ev.x, ev.y, ev.z, ev.mode, 1.15);
      // Puff pulverized concrete dust off the abutment bearing seats when critical collapse initiates
      if (!this.abutmentShockDustFired) {
        this.abutmentShockDustFired = true;
        const sideSign = ev.x >= 0 ? 1 : -1;
        this.debrisSystem.spawnConcreteDustBurst(sideSign * (SPAN_LENGTH / 2 - 0.5), 0.1, -HALF_WIDTH, 10);
        this.debrisSystem.spawnConcreteDustBurst(sideSign * (SPAN_LENGTH / 2 - 0.5), 0.1, HALF_WIDTH, 10);
      }
      this.audioEngine.triggerFailureSound(ev.x, ev.y, ev.z, ev.mode, this.currentTimeScale);
    }
    while (this.engine.pendingSplashEvents.length > 0) {
      const sp = this.engine.pendingSplashEvents.shift()!;
      this.spawnParticleBurst(sp.x, sp.y + 0.1, sp.z, 22, 'splash');
      this.spawnSplashRing(sp.x, sp.z);
      this.gorgeEnv.riverWater.spawnSplash(sp.x, sp.z, 1.45);
      this.audioEngine.triggerSplashSound(sp.x, sp.z, this.currentTimeScale);
    }

    // Step 3D InstancedMesh tumbling metallic shards & expanding concrete dust clouds
    this.debrisSystem.update(dt, this.state.windKmh, (ix, iz, energy) => {
      this.gorgeEnv.riverWater.spawnSplash(ix, iz, energy * 0.72);
      this.spawnParticleBurst(ix, WATER_LEVEL_Y + 0.12, iz, 7, 'splash');
    });

    // 1b. Subtle diesel exhaust wisps rising from cab stack when driving or heavily loaded
    if (!this.engine.collapsed) {
      const loadFactor = (this.state.loadTons - 5) / 145;
      const exhaustRate = this.smoothedTruckSpeedMs > 0.25 ? 4.5 + loadFactor * 4.5 : 1.1 + loadFactor * 1.4;
      this.exhaustSpawnTimer += dt * exhaustRate;
      if (this.exhaustSpawnTimer >= 1.0) {
        this.exhaustSpawnTimer = 0;
        this.spawnExhaustWisp();
      }
    }

    // 2. Update wind streamline ribbons when lateral wind > 25 km/h
    const windRatio = Math.max(0, (this.state.windKmh - 25) / 115);
    if (windRatio <= 0.005) {
      this.windInstanced.visible = false;
    } else {
      this.windInstanced.visible = true;
      this.windMat.opacity = 0.08 + windRatio * 0.34;
      const baseSpeed = 8 + windRatio * 28;
      const elapsed = this.engine.elapsed;

      for (let i = 0; i < this.windStreaks.length; i++) {
        const s = this.windStreaks[i];
        s.z += baseSpeed * s.speedMul * dt;
        if (s.z > 16) {
          s.z -= 32;
        }
        const waveY = Math.sin(elapsed * 3.5 + s.phase + s.z * 0.2) * (0.12 + windRatio * 0.25);
        _windPos.set(s.x, s.y + waveY, s.z);
        _windScale.set(s.lengthMul * (0.8 + windRatio * 0.7), 1, 1);
        _windMat.compose(_windPos, _windQuat, _windScale);
        this.windInstanced.setMatrixAt(i, _windMat);
      }
      this.windInstanced.instanceMatrix.needsUpdate = true;
    }

    // 3. Step particle slots
    let anyActiveParticles = false;
    const posArr = this.particlePosAttr.array as Float32Array;
    const colArr = this.particleColAttr.array as Float32Array;
    for (let i = 0; i < this.particleSlots.length; i++) {
      const p = this.particleSlots[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        posArr[i * 3 + 1] = -999;
        anyActiveParticles = true;
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const fade = 1 - p.life / p.maxLife;
      posArr[i * 3] = p.x;
      posArr[i * 3 + 1] = p.y;
      posArr[i * 3 + 2] = p.z;
      colArr[i * 3] = p.r * fade;
      colArr[i * 3 + 1] = p.g * fade;
      colArr[i * 3 + 2] = p.b * fade;
      anyActiveParticles = true;
    }
    if (anyActiveParticles) {
      this.particlePosAttr.needsUpdate = true;
      this.particleColAttr.needsUpdate = true;
    }

    // 4. Step expanding water splash rings
    for (const ring of this.splashRings) {
      if (!ring.active) continue;
      ring.life += dt;
      if (ring.life >= ring.maxLife) {
        ring.active = false;
        ring.mesh.visible = false;
        continue;
      }
      const t = ring.life / ring.maxLife;
      const scale = 1.0 + t * 6.5;
      ring.mesh.scale.set(scale, 1, scale);
      ring.material.opacity = (1 - t) * (1 - t) * 0.72;
    }
  }

  public setAudioMuted(muted: boolean): void {
    this.audioEngine.setMuted(muted);
  }

  public unlockAudio(): void {
    this.audioEngine.unlock();
  }

  public isAudioReady(): boolean {
    return this.audioEngine.isReady();
  }

  public updateState(next: Partial<SceneControlState>): void {
    const prevLoad = this.state.loadTons;
    const prevFollow = this.state.followTruck;
    const prevSolar = this.state.solarHour;
    const prevInspect = this.state.inspectMode;
    this.state = { ...this.state, ...next };
    if (next.loadTons !== undefined && next.loadTons !== prevLoad) {
      this.truck.setLoadTons(this.state.loadTons);
      this.shadowDirty = true;
    }
    if (next.solarHour !== undefined && next.solarHour !== prevSolar) {
      this.state.solarHour = normalizeSolarHour(next.solarHour);
      this.currentDayNight = evaluateDayNightCycle(this.state.solarHour);
      this.applyDayNightLighting(this.currentDayNight);
      this.shadowDirty = true;
    }
    if (next.inspectMode !== undefined && next.inspectMode !== prevInspect) {
      if (this.inspectionNodesInstanced) {
        this.inspectionNodesInstanced.visible = next.inspectMode;
      }
      if (!next.inspectMode && this.inspectedMemberId !== null) {
        this.clearInspection();
      }
      this.updateCanvasCursor();
    }
    if (next.followTruck !== undefined && next.followTruck !== prevFollow) {
      if (next.followTruck) {
        this.followCameraSettling = true;
        this.overviewCameraSettling = false;
      } else {
        this.followCameraSettling = false;
        this.overviewCameraSettling = true;
      }
    }
  }

  public clearInspection(): void {
    this.inspectedMemberId = null;
    this.inspectedNodeId = null;
    this.inspectedOtherNodeId = null;
    if (this.nodeHighlightGroup) {
      this.nodeHighlightGroup.visible = false;
    }
    if (this.otherNodeMarker) {
      this.otherNodeMarker.visible = false;
    }
    this.onInspectionChange?.(null);
    this.onInspectionAnchorMove?.({ x: -9999, y: -9999, visible: false, nodeX: -9999, nodeY: -9999 });
  }

  public inspectMember(memberId: number, nodeId?: number): void {
    const m = this.engine.members[memberId];
    if (!m) return;
    this.inspectedMemberId = m.id;
    this.inspectedNodeId =
      nodeId !== undefined && (nodeId === m.nodeA || nodeId === m.nodeB) ? nodeId : m.nodeA;
    this.inspectedOtherNodeId = this.inspectedNodeId === m.nodeA ? m.nodeB : m.nodeA;
    this.emitInspectionSnapshot();
    this.updateInspectionProjection();
  }

  private emitInspectionSnapshot(): void {
    if (this.inspectedMemberId === null || this.inspectedNodeId === null) return;
    const snap = buildInspectedElementSnapshot(
      this.engine,
      this.inspectedMemberId,
      this.inspectedNodeId,
      this.state.material
    );
    this.onInspectionChange?.(snap);
  }

  private updateInspectionProjection(): void {
    if (this.inspectedMemberId === null || this.inspectedNodeId === null) {
      return;
    }
    const node = this.engine.nodes[this.inspectedNodeId];
    if (!node) return;

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    _projNode.set(node.pos.x, node.pos.y, node.pos.z);
    _projAnchor.set(node.pos.x, node.pos.y + 0.55, node.pos.z);

    _projNode.project(this.camera);
    _projAnchor.project(this.camera);

    const visible =
      _projNode.z >= -1 &&
      _projNode.z <= 1 &&
      _projAnchor.z >= -1 &&
      _projAnchor.z <= 1;

    const nodeX = (_projNode.x * 0.5 + 0.5) * width;
    const nodeY = (-_projNode.y * 0.5 + 0.5) * height;
    const anchorX = (_projAnchor.x * 0.5 + 0.5) * width;
    const anchorY = (-_projAnchor.y * 0.5 + 0.5) * height;

    this.onInspectionAnchorMove?.({
      x: anchorX,
      y: anchorY,
      visible,
      nodeX,
      nodeY,
    });
  }

  public resetBridge(): void {
    this.engine.reset();
    this.clearDynamicFX();
    this.clearInspection();
    this.scenicFailure = createInitialScenicFailureState();
    this.isFocusingFailure = false;
    this.latestFailureEventPos = null;
    this.cameraShakeAmp = 0;
    this.abutmentShockDustFired = false;
    this.currentTimeScale = 1.0;
    this.isSlowMoActive = false;
    this.playDirection = 1;
    this.lastTruckSeamIdx = -999;
    this.smoothedTruckSpeedMs = 0;
    this.exhaustSpawnTimer = 0;
    this.lastNodePosChecksum = Number.NaN;
    this.shadowDirty = true;

    this.truck.setLoadTons(this.state.loadTons);
    this.currentDayNight = evaluateDayNightCycle(this.state.solarHour);
    this.applyDayNightLighting(this.currentDayNight);

    for (const mv of this.memberVisuals) {
      mv.material.emissive.copy(COLOR_RUPTURE_EMISSIVE);
      mv.material.emissiveIntensity = 0;
    }
    const tel = this.engine.solveStaticImmediate(this.state);
    this.engine.pendingFailureEvents.length = 0;
    this.engine.pendingSplashEvents.length = 0;
    this.gorgeEnv.riverWater.clearRipples();
    this.syncVisualsFromEngine(0.016);
    if (!this.state.followTruck) {
      this.overviewCameraSettling = true;
    } else {
      this.followCameraSettling = true;
    }
    this.onTelemetry({ ...tel, slowMoActive: false, timeScale: 1.0 });
  }

  private orientBeamBetween(
    mesh: THREE.Mesh,
    pA: THREE.Vector3,
    pB: THREE.Vector3,
    lengthScale = 1.0
  ): void {
    _mid.addVectors(pA, pB).multiplyScalar(0.5);
    _dir.subVectors(pB, pA);
    const len = Math.max(0.05, _dir.length());
    _dir.divideScalar(len);

    const refUp = Math.abs(_dir.y) > 0.92 ? _altUp : _up;
    _side.crossVectors(refUp, _dir).normalize();
    _orthoUp.crossVectors(_dir, _side).normalize();
    _rotMat.makeBasis(_side, _orthoUp, _dir);

    mesh.position.copy(_mid);
    mesh.quaternion.setFromRotationMatrix(_rotMat);
    mesh.scale.set(1, 1, len * lengthScale);
  }

  private computeStressColor(signedUtil: number, failed: boolean, out: THREE.Color): THREE.Color {
    if (failed) {
      return out.copy(COLOR_FAILED);
    }
    const rawMag = Math.min(1.15, Math.abs(signedUtil));
    if (rawMag < 0.025) {
      return out.copy(COLOR_NEUTRAL);
    }
    const mag = Math.pow(Math.min(1, rawMag), 0.58);
    if (signedUtil > 0) {
      if (mag < 0.5) {
        return out.copy(COLOR_NEUTRAL).lerp(COLOR_TENSION_MID, mag / 0.5);
      }
      return out.copy(COLOR_TENSION_MID).lerp(COLOR_TENSION_HIGH, (mag - 0.5) / 0.5);
    } else {
      if (mag < 0.5) {
        return out.copy(COLOR_NEUTRAL).lerp(COLOR_COMP_MID, mag / 0.5);
      }
      return out.copy(COLOR_COMP_MID).lerp(COLOR_COMP_HIGH, (mag - 0.5) / 0.5);
    }
  }

  private syncVisualsFromEngine(dt: number): void {
    const stressModeChanged = this.appliedStressMap !== this.state.stressMap;
    this.appliedStressMap = this.state.stressMap;

    // 1. Update every structural truss bar transform, buckling/fracture geometry, and paint/stress shading
    let highestUtil = -1;
    for (let i = 0; i < this.memberVisuals.length; i++) {
      const mv = this.memberVisuals[i];
      const m = this.engine.members[mv.memberIndex];
      const a = this.engine.nodes[m.nodeA].pos;
      const b = this.engine.nodes[m.nodeB].pos;
      _vA.set(a.x, a.y, a.z);
      _vB.set(b.x, b.y, b.z);

      if (!m.failed && m.utilization > highestUtil) {
        highestUtil = m.utilization;
        this.peakStressPos.x = 0.5 * (a.x + b.x);
        this.peakStressPos.y = 0.5 * (a.y + b.y);
        this.peakStressPos.z = 0.5 * (a.z + b.z);
      }

      if (!m.failed) {
        mv.mainMesh.visible = true;
        mv.halfMeshA.visible = false;
        mv.halfMeshB.visible = false;
        this.orientBeamBetween(mv.mainMesh, _vA, _vB, 1.0);
        // Subtle tactile steel strain micro-tremor when bar enters 85..100% elasto-plastic warning zone
        if (m.utilization > 0.85 && !this.engine.collapsed) {
          const strainAmp = Math.min(0.014, (m.utilization - 0.85) * 0.085);
          const vib = Math.sin(this.engine.elapsed * 58 + i * 2.17) * strainAmp;
          mv.mainMesh.position.y += vib;
        }
      } else {
        mv.mainMesh.visible = false;
        mv.halfMeshA.visible = true;
        mv.halfMeshB.visible = true;

        _mid.addVectors(_vA, _vB).multiplyScalar(0.5);
        const prog = m.failureProgress;

        if (m.failureMode === 'buckling') {
          _dir.subVectors(_vB, _vA).normalize();
          _side.crossVectors(_up, _dir);
          if (_side.lengthSq() < 0.01) _side.set(0, 0, 1);
          _side.normalize();
          const bow = (0.38 + prog * 0.72) * m.buckleDir;
          _mid.addScaledVector(_side, bow);
          _mid.y -= prog * 0.18;

          this.orientBeamBetween(mv.halfMeshA, _vA, _mid, 1.0);
          this.orientBeamBetween(mv.halfMeshB, _mid, _vB, 1.0);
        } else {
          const gap = 0.16 + prog * 0.42;
          const sag = prog * 0.48;
          _dir.subVectors(_vB, _vA).normalize();

          _endA.copy(_mid).addScaledVector(_dir, -gap);
          _endA.y -= sag;
          _endB.copy(_mid).addScaledVector(_dir, gap);
          _endB.y -= sag * 0.85;

          this.orientBeamBetween(mv.halfMeshA, _vA, _endA, 1.0);
          this.orientBeamBetween(mv.halfMeshB, _endB, _vB, 1.0);
        }
      }

      if (stressModeChanged) {
        mv.material.map = this.state.stressMap ? null : mv.baseMap;
        mv.material.metalnessMap = this.state.stressMap ? null : mv.baseMetalnessMap;
        mv.material.metalness = this.state.stressMap ? 0.08 : mv.baseMetalness;
        mv.material.roughness = this.state.stressMap ? 0.68 : mv.baseRoughness;
        mv.material.clearcoat = this.state.stressMap ? 0.03 : mv.baseClearcoat;
        mv.material.envMapIntensity = this.state.stressMap ? 0.42 : 0.80;
        mv.material.needsUpdate = true;
      }

      if (this.state.stressMap) {
        this.computeStressColor(m.signedUtilization, m.failed, _tmpColor);
        mv.material.color.copy(_tmpColor);
      } else {
        mv.material.color.set('#ffffff');
      }

      const isInspected = this.inspectedMemberId === m.id;

      // Highlight inspected structural bar cleanly, or show rupture/plastic strain emissive pulse
      if (isInspected) {
        mv.material.emissive.copy(m.failed ? COLOR_RUPTURE_EMISSIVE : COLOR_INSPECT_EMISSIVE);
        mv.material.emissiveIntensity = m.failed ? 0.62 : 0.38;
      } else if (m.failed) {
        const flash = Math.max(0, 1 - m.failureProgress * 1.15);
        mv.material.emissive.copy(COLOR_RUPTURE_EMISSIVE);
        mv.material.emissiveIntensity = flash * flash * 0.92;
      } else if (m.utilization > 0.90 && !this.engine.collapsed) {
        mv.material.emissive.copy(COLOR_RUPTURE_EMISSIVE);
        mv.material.emissiveIntensity = Math.min(0.32, (m.utilization - 0.90) * 3.0);
      } else {
        mv.material.emissiveIntensity = 0;
      }
    }

    // 1b. Sync 3D highlighted node reticle & inspection mode joint guide markers
    if (this.nodeHighlightGroup) {
      if (this.inspectedMemberId !== null && this.inspectedNodeId !== null) {
        const m = this.engine.members[this.inspectedMemberId];
        const primaryNode = this.engine.nodes[this.inspectedNodeId];
        const otherNode =
          this.inspectedOtherNodeId !== null ? this.engine.nodes[this.inspectedOtherNodeId] : null;
        if (m && primaryNode) {
          this.nodeHighlightGroup.visible = true;
          this.nodeHighlightGroup.position.set(
            primaryNode.pos.x,
            primaryNode.pos.y,
            primaryNode.pos.z
          );
          const ringHex = m.failed
            ? '#ef4444'
            : m.stress < -0.4e6
              ? '#f97316'
              : m.stress > 0.4e6
                ? '#0ea5e9'
                : '#38bdf8';
          this.nodeHighlightRingMat.color.set(ringHex);
          this.nodeHighlightOuterRing.rotation.z = this.engine.elapsed * 0.9;
        }
        if (otherNode && this.otherNodeMarker) {
          this.otherNodeMarker.visible = true;
          this.otherNodeMarker.position.set(otherNode.pos.x, otherNode.pos.y, otherNode.pos.z);
        }
      } else {
        this.nodeHighlightGroup.visible = false;
        if (this.otherNodeMarker) {
          this.otherNodeMarker.visible = false;
        }
      }
    }

    if (this.inspectionNodesInstanced && this.inspectionNodesInstanced.visible) {
      for (let i = 0; i < this.engine.nodes.length; i++) {
        const n = this.engine.nodes[i];
        _inspectNodePos.set(n.pos.x, n.pos.y, n.pos.z);
        _inspectNodeMat.compose(_inspectNodePos, _boltQuatPos, _inspectNodeScale);
        this.inspectionNodesInstanced.setMatrixAt(i, _inspectNodeMat);
      }
      this.inspectionNodesInstanced.instanceMatrix.needsUpdate = true;
    }

    // 2. Update merged dual gusset plates at all 34 nodes & compute fast movement checksum
    let nodeChecksum = 0;
    for (let i = 0; i < this.engine.nodes.length; i++) {
      const p = this.engine.nodes[i].pos;
      nodeChecksum += (p.x * 1.13 + p.y * 2.71 + p.z * 0.67) * (i + 1);
    }
    const nodesMoved =
      !Number.isFinite(this.lastNodePosChecksum) ||
      Math.abs(nodeChecksum - this.lastNodePosChecksum) > 1e-4;
    if (nodesMoved) {
      this.lastNodePosChecksum = nodeChecksum;
      this.shadowDirty = true;
    }

    for (const gv of this.gussetVisuals) {
      const p = this.engine.nodes[gv.nodeId].pos;
      const yShift = gv.isTop ? -0.14 : 0.14;
      gv.mesh.position.set(p.x, p.y + yShift, p.z);
    }

    // 3. Upload all ~680 hexagonal bolt matrices ONLY when nodes actually moved (saves 43 KB/frame at rest)
    if (nodesMoved) {
      for (let i = 0; i < this.boltBindings.length; i++) {
        const bb = this.boltBindings[i];
        const node = this.engine.nodes[bb.nodeId];
        const yShift = node.tier === 'top' ? -0.14 : 0.14;
        _boltPos.set(
          node.pos.x + bb.localOffset.x,
          node.pos.y + yShift + bb.localOffset.y,
          node.pos.z + bb.localOffset.z
        );
        _boltMat.compose(_boltPos, bb.zSign > 0 ? _boltQuatPos : _boltQuatNeg, _unitScale);
        this.boltInstanced.setMatrixAt(i, _boltMat);
      }
      this.boltInstanced.instanceMatrix.needsUpdate = true;
    }

    // 3b. Update overhead portal clearance signs anchored to top portal nodes
    for (const ps of this.portalSigns) {
      const pL = this.engine.nodes[ps.leftNodeId].pos;
      const pR = this.engine.nodes[ps.rightNodeId].pos;
      ps.group.position.set(0.5 * (pL.x + pR.x), 0.5 * (pL.y + pR.y), 0.5 * (pL.z + pR.z));
      _side.set(pR.x - pL.x, pR.y - pL.y, pR.z - pL.z).normalize();
      _dir.crossVectors(_up, _side).normalize();
      _orthoUp.crossVectors(_side, _dir).normalize();
      _rotMat.makeBasis(_dir, _orthoUp, _side);
      ps.group.quaternion.setFromRotationMatrix(_rotMat);
    }

    // 3c. Update bridge luminaire lamp posts anchored to top-chord nodes
    for (const lp of this.lampPosts) {
      const p = this.engine.nodes[lp.nodeId].pos;
      lp.group.position.set(p.x, p.y + 0.21, p.z);
    }

    // 3d. Update mid-span bridge nameplates anchored to center top-chord fascia
    for (const np of this.nameplates) {
      const pA = this.engine.nodes[np.nodeA].pos;
      const pB = this.engine.nodes[np.nodeB].pos;
      np.group.position.set(
        0.5 * (pA.x + pB.x),
        0.5 * (pA.y + pB.y) + 0.02,
        0.5 * (pA.z + pB.z) + np.zFacingSign * 0.26
      );
      _dir.set(pB.x - pA.x, pB.y - pA.y, pB.z - pA.z).normalize();
      _side.crossVectors(_dir, _up).normalize();
      _orthoUp.crossVectors(_side, _dir).normalize();
      _rotMat.makeBasis(_dir, _orthoUp, _side);
      np.group.quaternion.setFromRotationMatrix(_rotMat);
    }

    // 4. Update the 8 articulated asphalt road deck bays & guardrails
    for (const bay of this.deckBays) {
      const idx = bay.bayIndex;
      const pL0 = this.engine.nodes[this.engine.bottomLeftIds[idx]].pos;
      const pR0 = this.engine.nodes[this.engine.bottomRightIds[idx]].pos;
      const pL1 = this.engine.nodes[this.engine.bottomLeftIds[idx + 1]].pos;
      const pR1 = this.engine.nodes[this.engine.bottomRightIds[idx + 1]].pos;

      const cx = 0.25 * (pL0.x + pR0.x + pL1.x + pR1.x);
      const cy = 0.25 * (pL0.y + pR0.y + pL1.y + pR1.y);
      const cz = 0.25 * (pL0.z + pR0.z + pL1.z + pR1.z);

      _dir.set(
        0.5 * (pL1.x + pR1.x) - 0.5 * (pL0.x + pR0.x),
        0.5 * (pL1.y + pR1.y) - 0.5 * (pL0.y + pR0.y),
        0.5 * (pL1.z + pR1.z) - 0.5 * (pL0.z + pR0.z)
      );
      const bayLen = Math.max(0.5, _dir.length());
      _dir.divideScalar(bayLen);

      _side.set(
        0.5 * (pR0.x + pR1.x) - 0.5 * (pL0.x + pL1.x),
        0.5 * (pR0.y + pR1.y) - 0.5 * (pL0.y + pL1.y),
        0.5 * (pR0.z + pR1.z) - 0.5 * (pL0.z + pL1.z)
      ).normalize();

      _orthoUp.crossVectors(_side, _dir).normalize();
      _side.crossVectors(_dir, _orthoUp).normalize();

      _rotMat.makeBasis(_dir, _orthoUp, _side);
      bay.group.position.set(cx, cy, cz);
      bay.group.quaternion.setFromRotationMatrix(_rotMat);
    }

    // 5. Animate roller bearing expansion carriage on right abutment
    const shiftX = Math.max(-0.22, Math.min(0.22, this.engine.telemetry.rollerShiftX));
    for (const rb of this.rollerBearings) {
      rb.rollerCarriage.position.x = shiftX;
      for (const r of rb.rollers) {
        r.rotation.z = -shiftX / 0.105;
      }
    }

    // 6. Position heavy industrial ballast truck smoothly on top of the asphalt deck + suspension & beacon kinematics
    const deckSample = this.engine.sampleDeckTransform(this.state.loadPosition);
    const deltaX = deckSample.x - this.lastTruckX;
    this.lastTruckX = deckSample.x;
    const rawSpeedMs = dt > 0.0005 ? Math.abs(deltaX) / dt : 0;
    this.smoothedTruckSpeedMs = THREE.MathUtils.damp(
      this.smoothedTruckSpeedMs,
      this.engine.collapsed ? 0 : Math.min(10, rawSpeedMs),
      10,
      dt
    );

    if (Math.abs(deltaX) > 0.0001 && !this.engine.collapsed) {
      this.shadowDirty = true;
      this.truck.advanceWheels(deltaX);
      const seamIdx = Math.floor((deckSample.x + 24) / 6.0);
      if (this.lastTruckSeamIdx !== -999 && seamIdx !== this.lastTruckSeamIdx) {
        const loadNorm = (this.state.loadTons - 5) / 145;
        this.truck.triggerSuspensionBump(0.3 + loadNorm * 0.7);
      }
      this.lastTruckSeamIdx = seamIdx;
    }

    this.truck.group.position.set(deckSample.x, deckSample.y + 0.245, deckSample.z);
    this.truck.group.rotation.set(deckSample.rollX, 0, deckSample.pitchZ);
    this.truck.group.updateMatrixWorld(true);

    const activeWarning =
      this.state.isPlaying ||
      this.engine.telemetry.status === 'Alerta' ||
      this.engine.telemetry.status === 'Falla';
    const engineVib = this.engine.collapsed ? 0 : 0.4 + Math.min(1, this.smoothedTruckSpeedMs / 4.5) * 0.8;
    this.truck.updateDynamics(dt, this.engine.elapsed, activeWarning, engineVib);

    // 7. Animate river reflections, day-night sky shader, instanced tree & vehicle LODs, atmospheric/debris FX & 3D spatial audio
    this.truck.updateLOD(this.camera.position);
    this.gorgeEnv.update(
      this.engine.elapsed,
      this.state.windKmh,
      this.currentDayNight,
      this.currentDepthFog,
      this.camera.position
    );
    this.updateAtmosphericAndFailureFX(dt);
    this.audioEngine.update(
      dt,
      {
        windKmh: this.state.windKmh,
        loadTons: this.state.loadTons,
        truckSpeedMs: this.smoothedTruckSpeedMs,
        maxStressPercent: this.engine.telemetry.maxStressPercent,
        material: this.state.material,
        collapsed: this.engine.collapsed,
        elapsed: this.engine.elapsed,
      },
      deckSample.x,
      this.peakStressPos,
      this.currentTimeScale
    );
  }

  /**
   * Smoothly updates scenic failure-focus camera (timed, non-perpetual), load-tracking follow camera,
   * or overview return on real-time dt (unaffected by physics slow-motion so orbiting stays buttery smooth).
   */
  private updateCameraTracking(realDt: number): void {
    const dt = Math.min(0.1, realDt);

    // 1. Highest priority: timed scenic failure close-up focusing directly on the fracture point (~3.8s)
    if (this.isFocusingFailure) {
      const goal = computeFailureFocusCameraGoal(
        this.scenicFailure.focusPoint,
        this.scenicFailure.elapsedReal,
        this.camera.aspect,
        this.camera.position.z
      );

      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, goal.target.x, 8.5, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, goal.target.y, 8.5, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, goal.target.z, 8.5, dt);

      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, goal.position.x, 7.2, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, goal.position.y, 7.2, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, goal.position.z, 7.2, dt);
    } else if (this.state.followTruck) {
      const goal = computeFollowCameraGoal(this.truck.group.position, this.camera.aspect);
      _prevTarget.copy(this.controls.target);

      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, goal.target.x, 7.0, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, goal.target.y, 7.0, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, goal.target.z, 7.0, dt);

      if (this.followCameraSettling) {
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, goal.position.x, 4.8, dt);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, goal.position.y, 4.8, dt);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, goal.position.z, 4.8, dt);

        const distSq =
          (this.camera.position.x - goal.position.x) ** 2 +
          (this.camera.position.y - goal.position.y) ** 2 +
          (this.camera.position.z - goal.position.z) ** 2;
        if (distSq < 0.04) {
          this.followCameraSettling = false;
        }
      } else {
        // Preserve user's custom orbit angle & zoom while gliding seamlessly alongside the moving truck
        _targetDelta.subVectors(this.controls.target, _prevTarget);
        this.camera.position.add(_targetDelta);
        if (this.camera.position.y < WATER_LEVEL_Y + 2.5) {
          this.camera.position.y = WATER_LEVEL_Y + 2.5;
        }
      }
    } else if (this.overviewCameraSettling) {
      const isPortrait = this.camera.aspect < 0.85;
      const isCompact = this.camera.aspect < 1.25;
      const gx = isPortrait ? 55.0 : isCompact ? 34.0 : 32.5;
      const gy = isPortrait ? 23.0 : isCompact ? 15.8 : 14.8;
      const gz = isPortrait ? 74.0 : isCompact ? 46.5 : 41.5;
      const ty = isPortrait ? -0.5 : isCompact ? 0.8 : 1.0;

      this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, 0, 5.5, dt);
      this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, ty, 5.5, dt);
      this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, 0, 5.5, dt);

      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, gx, 4.8, dt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, gy, 4.8, dt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, gz, 4.8, dt);

      const distSq =
        (this.camera.position.x - gx) ** 2 +
        (this.camera.position.y - gy) ** 2 +
        (this.camera.position.z - gz) ** 2;
      if (distSq < 0.08) {
        this.overviewCameraSettling = false;
      }
    }

    // Subtle decaying tactile shock micro-shake right when a major structural member snaps
    if (this.cameraShakeAmp > 0.002) {
      const t = performance.now() * 0.055;
      this.camera.position.x += Math.sin(t * 1.9) * this.cameraShakeAmp * 0.35;
      this.camera.position.y += Math.cos(t * 2.3) * this.cameraShakeAmp * 0.42;
      this.cameraShakeAmp *= Math.exp(-7.5 * dt);
    } else {
      this.cameraShakeAmp = 0;
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed || this.contextLost) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 90);
    }
  }

  private tick = (): void => {
    if (this.disposed || this.contextLost) return;

    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTimeMs) / 1000);
    this.lastTimeMs = now;
    const clampedElapsed = Math.min(0.25, rawDt);

    // Procedural day-night solar cycle progression (smooth warm dawn -> crisp day -> cool dusk -> night)
    if (this.state.dayNightAuto) {
      this.state.solarHour = normalizeSolarHour(
        this.state.solarHour + Math.min(0.25, rawDt) * DEFAULT_CYCLE_HOURS_PER_SEC
      );
      this.currentDayNight = evaluateDayNightCycle(this.state.solarHour);
      this.applyDayNightLighting(this.currentDayNight);
    }

    // Compute scenic, time-limited slow-motion & fracture-focus state (non-perpetual ~3.8s real-time showcase)
    const pendingFailure =
      this.engine.pendingFailureEvents.length > 0
        ? this.engine.pendingFailureEvents[0]
        : this.latestFailureEventPos;
    const scenic = stepScenicFailure({
      state: this.scenicFailure,
      slowMoOnFailure: this.state.slowMoOnFailure,
      status: this.engine.telemetry.status,
      failedMembers: this.engine.telemetry.failedMembers,
      collapsed: this.engine.collapsed,
      maxStressPercent: this.engine.telemetry.maxStressPercent,
      currentScale: this.currentTimeScale,
      dt: Math.min(0.5, rawDt),
      latestFailurePoint: pendingFailure,
      fallbackFocusPoint: this.peakStressPos,
    });
    this.scenicFailure = scenic.nextState;
    this.currentTimeScale = scenic.timeScale;
    this.isSlowMoActive = scenic.isSlowMoActive;
    this.isFocusingFailure = scenic.isFocusingFailure;
    this.latestFailureEventPos = null;

    if (scenic.justCompleted && !this.scenicFailure.userInterruptedCamera) {
      if (this.state.followTruck) {
        this.followCameraSettling = true;
      } else {
        this.overviewCameraSettling = true;
      }
    }

    const simElapsed = clampedElapsed * this.currentTimeScale;

    // Auto-drive truck across the bridge span when Play mode is active and bridge is intact
    let truckSpeedMs = 0;
    if (this.state.isPlaying && !this.engine.collapsed) {
      const speedNormPerSec = 0.085; // ~11.7 seconds for full 48m crossing
      truckSpeedMs = speedNormPerSec * SPAN_LENGTH * this.currentTimeScale;
      let nextPos = this.state.loadPosition + this.playDirection * speedNormPerSec * simElapsed;
      if (nextPos >= 0.96) {
        nextPos = 0.96;
        this.playDirection = -1;
      } else if (nextPos <= 0.04) {
        nextPos = 0.04;
        this.playDirection = 1;
      }
      this.state.loadPosition = nextPos;
    }

    // Sub-step structural physics on scaled simElapsed so progressive fracture runs smoothly in slow-mo
    const subSteps = Math.max(1, Math.ceil(simElapsed / 0.03));
    const subDt = simElapsed / subSteps;
    let telemetry = this.engine.telemetry;
    const stepParams: SimulationParams = {
      loadTons: this.state.loadTons,
      loadPosition: this.state.loadPosition,
      windKmh: this.state.windKmh,
      material: this.state.material,
      truckSpeedMs,
    };
    for (let s = 0; s < subSteps; s++) {
      telemetry = this.engine.step(subDt, stepParams);
    }

    // Sync 3D meshes, bolts, signs, lamps, deck bays, bearings, truck, FX & audio
    this.syncVisualsFromEngine(simElapsed);

    // Update tracking camera & OrbitControls on full real-time elapsed, then strictly prevent terrain/ground clipping
    this.updateCameraTracking(clampedElapsed);
    this.controls.update();
    if (enforceCameraBounds(this.camera.position, this.controls.target, 3.5)) {
      this.camera.lookAt(this.controls.target);
    }
    this.currentDepthFog = computeAdaptiveDepthFogRange(
      this.camera.position.length(),
      this.currentDayNight.nightLampFactor
    );
    this.sceneFog.near = this.currentDepthFog.near;
    this.sceneFog.far = this.currentDepthFog.far;
    this.truck.updateLOD(this.camera.position);

    // Smart dirty-flagged shadow map rendering: every frame when moving/deforming/failing,
    // every 4th frame during slow solar drift when settled (cuts GPU shadow work ~70% with zero visual loss)
    if (this.qualityProfile.useShadows) {
      this.shadowFrameCounter++;
      const needsSolarRefresh = this.state.dayNightAuto && this.shadowFrameCounter % 4 === 0;
      if (this.shadowDirty || this.engine.collapsed || this.state.isPlaying || needsSolarRefresh) {
        this.renderer.shadowMap.needsUpdate = true;
        this.shadowDirty = false;
      }
    }

    if (this.postProcessing) {
      this.postProcessing.updateForLighting(
        this.currentDayNight,
        this.currentDepthFog,
        this.cameraShakeAmp * 0.55
      );
      this.postProcessing.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // Project 3D anchor coordinates smoothly at full frame rate (direct DOM transform, zero React rerenders)
    if (this.inspectedMemberId !== null) {
      this.updateInspectionProjection();
    }

    // Throttle React telemetry + inspection readout + position slider updates to <= 10 Hz
    if (now - this.lastHudUpdateMs >= 100) {
      this.lastHudUpdateMs = now;
      this.onTelemetry({
        ...telemetry,
        slowMoActive: this.isSlowMoActive,
        timeScale: this.currentTimeScale,
      });
      if (this.inspectedMemberId !== null) {
        this.emitInspectionSnapshot();
      }
      if (this.state.isPlaying && !this.engine.collapsed) {
        this.onPositionSync(this.state.loadPosition);
      }
      if (this.state.dayNightAuto && this.onSolarHourSync) {
        this.onSolarHourSync(this.state.solarHour);
      }
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const pr = this.qualityProfile.pixelRatio;
    this.applyResponsiveCamera(width, height, false);
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(pr);
    this.postProcessing?.setSize(width, height, pr);
    if (!this.contextLost) {
      if (this.postProcessing) {
        this.postProcessing.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    }
    if (this.inspectedMemberId !== null) {
      this.updateInspectionProjection();
    }
  };

  private updateCanvasCursor(): void {
    const el = this.renderer.domElement;
    if (this.isHoveringInspectable) {
      el.style.cursor = 'pointer';
    } else if (this.state.inspectMode) {
      el.style.cursor = 'crosshair';
    } else {
      el.style.cursor = '';
    }
  }

  private raycastStructuralElement(clientX: number, clientY: number): THREE.Intersection | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.inspectableMeshes, false);
    for (const hit of hits) {
      if (hit.object.visible) {
        return hit;
      }
    }
    return null;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.audioEngine.unlock();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.pointerDownPos = {
      x: e.clientX,
      y: e.clientY,
      timeMs: performance.now(),
      active: true,
    };
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse' || this.isOrbitDragging) return;
    const now = performance.now();
    if (now - this.lastHoverRaycastMs < 48) return;
    this.lastHoverRaycastMs = now;
    const hit = this.raycastStructuralElement(e.clientX, e.clientY);
    const hovering = hit !== null;
    if (hovering !== this.isHoveringInspectable) {
      this.isHoveringInspectable = hovering;
      this.updateCanvasCursor();
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (!this.pointerDownPos.active) return;
    this.pointerDownPos.active = false;
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    const distSq = dx * dx + dy * dy;
    const elapsed = performance.now() - this.pointerDownPos.timeMs;

    // Only treat clean clicks/taps (not camera orbit drags) as structural inspection picks
    if (distSq > 36 || elapsed > 480) return;

    const hit = this.raycastStructuralElement(e.clientX, e.clientY);
    if (!hit) {
      if (this.inspectedMemberId !== null) {
        this.clearInspection();
      }
      return;
    }

    const data = hit.object.userData as {
      inspectType?: 'member' | 'node';
      memberIndex?: number;
      nodeId?: number;
    };

    if (data.inspectType === 'member' && data.memberIndex !== undefined) {
      const m = this.engine.members[data.memberIndex];
      if (!m) return;
      const picked = selectClosestNodeForHit(
        m,
        this.engine.nodes[m.nodeA],
        this.engine.nodes[m.nodeB],
        { x: hit.point.x, y: hit.point.y, z: hit.point.z }
      );
      this.inspectMember(m.id, picked.primaryNodeId);
    } else if (data.inspectType === 'node' && data.nodeId !== undefined) {
      const domMemberId = selectDominantMemberForNode(this.engine, data.nodeId);
      if (domMemberId !== null) {
        this.inspectMember(domMemberId, data.nodeId);
      }
    }
  };

  private handleControlsStart = (): void => {
    this.isOrbitDragging = true;
    // Never fight user manual orbiting or zooming — even during a scenic failure shot
    this.followCameraSettling = false;
    this.overviewCameraSettling = false;
    if (this.scenicFailure.phase === 'active') {
      this.scenicFailure.userInterruptedCamera = true;
      this.isFocusingFailure = false;
    }
  };

  private handleControlsEnd = (): void => {
    this.isOrbitDragging = false;
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.onWebGLError?.('Se interrumpió el contexto gráfico WebGL. Restaurando escena…');
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.onWebGLError?.(null);
    this.lastTimeMs = performance.now();
    this.tick();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.controls.removeEventListener('start', this.handleControlsStart);
    this.controls.removeEventListener('end', this.handleControlsEnd);
    this.audioEngine.dispose();
    this.debrisSystem.dispose();
    this.truck.dispose();
    this.gorgeEnv.dispose();
    this.postProcessing?.dispose();
    this.controls.dispose();

    this.geometriesToDispose.forEach((g) => g.dispose());
    this.materialsToDispose.forEach((m) => m.dispose());
    this.texturesToDispose.forEach((t) => t.dispose());
    if (this.envTex) this.envTex.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
