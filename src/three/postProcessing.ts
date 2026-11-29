import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { DayNightLightingState } from '../simulation/dayNightCycle';

const CINEMATIC_FINISH_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uVignetteIntensity: { value: 0.28 },
    uVignetteSoftness: { value: 0.62 },
    uContrast: { value: 1.045 },
    uSaturation: { value: 1.055 },
    uWarmHighlights: { value: new THREE.Vector3(1.015, 1.004, 0.988) },
    uCoolShadows: { value: new THREE.Vector3(0.978, 0.992, 1.022) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignetteIntensity;
    uniform float uVignetteSoftness;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uWarmHighlights;
    uniform vec3 uCoolShadows;

    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      // Subtle ray-traced-look optical micro-contrast & tonal split (cool shadows, crisp warm highlights)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = (col - 0.5) * uContrast + 0.5;
      col = max(col, 0.0);

      // Preserve vivid industrial pigments without oversaturating bright sky highlights
      float midMask = 1.0 - smoothstep(0.68, 1.0, luma);
      float sat = mix(1.0, uSaturation, midMask);
      float newLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(newLuma), col, sat);

      // Delicate filmic split-tone for architectural depth
      vec3 splitTint = mix(uCoolShadows, uWarmHighlights, smoothstep(0.18, 0.78, newLuma));
      col *= splitTint;

      // Smooth elliptical cinema-lens vignette framing the bridge hero without crushing HUD corners
      vec2 centered = (vUv - 0.5) * vec2(1.08, 1.0);
      float radial = length(centered) * 1.38;
      float vigMask = smoothstep(1.0 - uVignetteSoftness, 1.24, radial);
      float vigFactor = 1.0 - vigMask * uVignetteIntensity;
      col *= vigFactor;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), texel.a);
    }
  `,
};

export interface CinematicPostProcessing {
  render: () => void;
  setSize: (width: number, height: number, pixelRatio: number) => void;
  updateForLighting: (dayNight: DayNightLightingState, ruptureBoost?: number) => void;
  dispose: () => void;
}

/**
 * Builds an HDR post-processing pipeline with:
 * 1) High-threshold light UnrealBloomPass (metallic specular glints, sun aureole, night luminaires & sparks)
 * 2) ACESFilmic OutputPass (exact tone-mapping & sRGB output)
 * 3) Subtle cinematic optical vignette + micro-contrast finishing pass
 * Gracefully degrades to direct WebGLRenderer output if HalfFloat FBOs are unsupported.
 */
export function createCinematicPostProcessing(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
  pixelRatio: number,
  isSoftwareGl: boolean
): CinematicPostProcessing {
  let composer: EffectComposer | null = null;
  let renderTarget: THREE.WebGLRenderTarget | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let finishPass: ShaderPass | null = null;

  try {
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const rtWidth = Math.max(1, Math.floor(width * pixelRatio));
    const rtHeight = Math.max(1, Math.floor(height * pixelRatio));

    renderTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
      type: THREE.HalfFloatType,
      samples: isWebGL2 && !isSoftwareGl ? 4 : 0,
    });

    composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    composer.addPass(renderPass);

    // Light, refined HDR bloom: strict high threshold so painted steel never glares while sun aureole, night lamps & sparks glow cleanly
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
      0.14,
      0.28,
      1.22
    );
    composer.addPass(bloomPass);

    // Exact ACESFilmicToneMapping + sRGB conversion
    const outputPass = new OutputPass();
    composer.addPass(outputPass);

    // Subtle cinematic vignette & ray-traced micro-contrast finishing pass
    finishPass = new ShaderPass(CINEMATIC_FINISH_SHADER);
    composer.addPass(finishPass);
  } catch {
    renderTarget?.dispose();
    composer?.dispose();
    renderTarget = null;
    composer = null;
    bloomPass = null;
    finishPass = null;
  }

  const render = () => {
    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  };

  const setSize = (w: number, h: number, pr: number) => {
    if (!composer) return;
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    if (bloomPass) {
      bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    }
  };

  const updateForLighting = (dayNight: DayNightLightingState, ruptureBoost = 0) => {
    const night = dayNight.nightLampFactor;
    const boost = Math.max(0, Math.min(0.18, ruptureBoost));

    if (bloomPass) {
      // Refined photographic bloom: zero mirror glare on painted girders by day (threshold 1.22), warm lamp halos at dusk/night
      bloomPass.strength = 0.14 + night * 0.10 + boost;
      bloomPass.radius = 0.26 + night * 0.14;
      bloomPass.threshold = 1.22 - night * 0.22;
    }
    if (finishPass) {
      // Cinematic lens vignette: 0.28 in bright daylight -> 0.40 at dramatic dusk/night
      finishPass.uniforms.uVignetteIntensity.value = 0.28 + night * 0.12 + boost * 0.16;
      finishPass.uniforms.uContrast.value = 1.05 + night * 0.025;
      finishPass.uniforms.uSaturation.value = 1.06 - night * 0.02;
    }
  };

  const dispose = () => {
    bloomPass?.dispose();
    composer?.dispose();
    renderTarget?.dispose();
  };

  return {
    render,
    setSize,
    updateForLighting,
    dispose,
  };
}
