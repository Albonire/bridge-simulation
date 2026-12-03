import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { DayNightLightingState } from '../simulation/dayNightCycle';
import { DepthFogParams } from '../simulation/depthFogAndLod';

/**
 * Linear-HDR Depth-Buffer Atmospheric Fog Pass:
 * Samples the hardware WebGL depth texture directly after RenderPass (before Bloom & ACES OutputPass).
 * Preserves the sky dome (depthWrite=false => depth=1.0) untouched while smoothly veiling
 * distant map boundaries, terrain edges, and road/vehicle vanishing points into the live horizon mist.
 */
const DEPTH_FOG_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.DepthTexture | null },
    uCameraNear: { value: 0.25 },
    uCameraFar: { value: 260.0 },
    uFogNear: { value: 70.0 },
    uFogFar: { value: 124.0 },
    uFogColor: { value: new THREE.Color('#c8e4f7') },
    uHorizonColor: { value: new THREE.Color('#d2eeff') },
    uHorizonBlend: { value: 0.26 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    #include <packing>

    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform float uFogNear;
    uniform float uFogFar;
    uniform vec3 uFogColor;
    uniform vec3 uHorizonColor;
    uniform float uHorizonBlend;

    varying vec2 vUv;

    void main() {
      vec4 sceneCol = texture2D(tDiffuse, vUv);
      float rawDepth = texture2D(tDepth, vUv).x;

      // Sky dome renders with depthWrite=false, leaving rawDepth=1.0 -> keep sky 100% crisp
      if (rawDepth >= 0.9997) {
        gl_FragColor = sceneCol;
        return;
      }

      float viewZ = perspectiveDepthToViewZ(rawDepth, uCameraNear, uCameraFar);
      float linearDepth = -viewZ;

      float fogT = smoothstep(uFogNear, uFogFar, linearDepth);
      // Smooth Hermite + gentle tail curve keeps the bridge crystal-clear and seals map boundaries seamlessly
      float fogFactor = mix(fogT, fogT * fogT, 0.28);

      // Blend from atmospheric valley mist into exact horizon sky tint at maximum depth (linear HDR space)
      vec3 fogLinear = pow(clamp(mix(uFogColor, uHorizonColor, fogT * 0.72 + uHorizonBlend * 0.25), 0.0, 1.0), vec3(2.2));
      vec3 finalRgb = mix(sceneCol.rgb, fogLinear, clamp(fogFactor, 0.0, 1.0));

      gl_FragColor = vec4(finalRgb, sceneCol.a);
    }
  `,
};

/**
 * Post-ACES Cinematic Finish Pass:
 * Lightweight edge-aware anti-aliasing (compensating cleanly for non-MSAA depth-texture FBO),
 * subtle tonal micro-contrast, and elliptical cinema-lens vignette.
 */
const CINEMATIC_FINISH_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTexelSize: { value: new THREE.Vector2(1 / 1440, 1 / 900) },
    uEnableAA: { value: 1.0 },
    uVignetteIntensity: { value: 0.26 },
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
    uniform vec2 uTexelSize;
    uniform float uEnableAA;
    uniform float uVignetteIntensity;
    uniform float uVignetteSoftness;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uWarmHighlights;
    uniform vec3 uCoolShadows;

    varying vec2 vUv;

    float calcLuma(vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      // Lightweight fast FXAA edge smoothing on high-contrast structural silhouettes
      if (uEnableAA > 0.5) {
        vec3 rgbNW = texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * uTexelSize).rgb;
        vec3 rgbNE = texture2D(tDiffuse, vUv + vec2( 1.0, -1.0) * uTexelSize).rgb;
        vec3 rgbSW = texture2D(tDiffuse, vUv + vec2(-1.0,  1.0) * uTexelSize).rgb;
        vec3 rgbSE = texture2D(tDiffuse, vUv + vec2( 1.0,  1.0) * uTexelSize).rgb;

        float lumaM  = calcLuma(col);
        float lumaNW = calcLuma(rgbNW);
        float lumaNE = calcLuma(rgbNE);
        float lumaSW = calcLuma(rgbSW);
        float lumaSE = calcLuma(rgbSE);

        float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
        float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
        float contrastRange = lumaMax - lumaMin;

        if (contrastRange > max(0.055, lumaMax * 0.12)) {
          vec2 dir = vec2(
            -((lumaNW + lumaNE) - (lumaSW + lumaSE)),
             ((lumaNW + lumaSW) - (lumaNE + lumaSE))
          );
          float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125);
          float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
          dir = clamp(dir * rcpDirMin, vec2(-4.0), vec2(4.0)) * uTexelSize;

          vec3 rgbA = 0.5 * (
            texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb +
            texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb
          );
          vec3 rgbB = rgbA * 0.5 + 0.25 * (
            texture2D(tDiffuse, vUv + dir * -0.5).rgb +
            texture2D(tDiffuse, vUv + dir *  0.5).rgb
          );
          float lumaB = calcLuma(rgbB);
          col = (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
        }
      }

      // Subtle ray-traced-look optical micro-contrast & tonal split (cool shadows, crisp warm highlights)
      float luma = calcLuma(col);
      col = (col - 0.5) * uContrast + 0.5;
      col = max(col, 0.0);

      // Preserve vivid industrial pigments without oversaturating bright sky highlights
      float midMask = 1.0 - smoothstep(0.68, 1.0, luma);
      float sat = mix(1.0, uSaturation, midMask);
      float newLuma = calcLuma(col);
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
  updateForLighting: (
    dayNight: DayNightLightingState,
    depthFog: DepthFogParams,
    ruptureBoost?: number
  ) => void;
  dispose: () => void;
}

/**
 * Builds an HDR post-processing pipeline with:
 * 1) Hardware DepthTexture + Depth-Based Atmospheric Fog Pass (obscures map edges & road vanishing point)
 * 2) High-threshold light UnrealBloomPass (sun aureole, night luminaires & rupture sparks)
 * 3) ACESFilmic OutputPass (exact tone-mapping & sRGB output)
 * 4) Fast edge-aware FXAA + subtle cinematic optical vignette finishing pass
 */
export function createCinematicPostProcessing(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  pixelRatio: number,
  isSoftwareGl: boolean,
  enablePostProcessing = true
): CinematicPostProcessing {
  let composer: EffectComposer | null = null;
  let renderTarget: THREE.WebGLRenderTarget | null = null;
  let depthTexture: THREE.DepthTexture | null = null;
  let depthTexture2: THREE.DepthTexture | null = null;
  let depthFogPass: ShaderPass | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let finishPass: ShaderPass | null = null;

  if (enablePostProcessing) {
    try {
      const isWebGL2 = renderer.capabilities.isWebGL2;
      const rtWidth = Math.max(1, Math.floor(width * pixelRatio));
      const rtHeight = Math.max(1, Math.floor(height * pixelRatio));

      const makeDepthTex = () => {
        const dt = new THREE.DepthTexture(rtWidth, rtHeight);
        dt.format = THREE.DepthFormat;
        dt.type = isWebGL2 ? THREE.UnsignedIntType : THREE.UnsignedShortType;
        dt.minFilter = THREE.NearestFilter;
        dt.magFilter = THREE.NearestFilter;
        return dt;
      };

      depthTexture = makeDepthTex();

      renderTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
        type: THREE.HalfFloatType,
        samples: 0, // Required so depthTexture populates reliably across all WebGL2 drivers
        depthBuffer: true,
        depthTexture,
      });

      // Ensure renderer already carries exact pixelRatio before constructing EffectComposer
      renderer.setPixelRatio(pixelRatio);
      composer = new EffectComposer(renderer, renderTarget);
      // Ensure renderTarget2 has its own dedicated DepthTexture (independent of renderTarget1)
      // so ping-pong swapping never causes stale depth reads or WebGL feedback loops
      if (!composer.renderTarget2.depthTexture || composer.renderTarget2.depthTexture === depthTexture) {
        depthTexture2 = makeDepthTex();
        composer.renderTarget2.depthTexture = depthTexture2;
      } else {
        depthTexture2 = composer.renderTarget2.depthTexture;
      }
      // Call setSize(logicalWidth, logicalHeight) ONCE (never setPixelRatio before setSize!)
      // because EffectComposer initializes _width/_height from renderTarget's physical pixels.
      composer.setSize(width, height);

      const renderPass = new RenderPass(scene, camera);
      composer.addPass(renderPass);

      // 1. True Depth-Based Atmospheric Fog Pass (linear HDR, sky-preserving)
      depthFogPass = new ShaderPass(DEPTH_FOG_SHADER);
      depthFogPass.uniforms.tDepth.value = composer.readBuffer.depthTexture;
      depthFogPass.uniforms.uCameraNear.value = camera.near;
      depthFogPass.uniforms.uCameraFar.value = camera.far;
      composer.addPass(depthFogPass);

      // 2. Light, refined HDR bloom
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
        0.14,
        0.28,
        1.22
      );
      composer.addPass(bloomPass);

      // 3. Exact ACESFilmicToneMapping + sRGB conversion
      const outputPass = new OutputPass();
      composer.addPass(outputPass);

      // 4. Lightweight FXAA + subtle cinematic vignette & tonal polish
      finishPass = new ShaderPass(CINEMATIC_FINISH_SHADER);
      finishPass.uniforms.uTexelSize.value.set(1 / rtWidth, 1 / rtHeight);
      finishPass.uniforms.uEnableAA.value = isSoftwareGl ? 0.0 : 1.0;
      composer.addPass(finishPass);
    } catch {
      depthTexture?.dispose();
      depthTexture2?.dispose();
      renderTarget?.dispose();
      composer?.dispose();
      depthTexture = null;
      depthTexture2 = null;
      renderTarget = null;
      composer = null;
      depthFogPass = null;
      bloomPass = null;
      finishPass = null;
    }
  }

  const render = () => {
    if (composer) {
      if (depthFogPass) {
        // RenderPass always writes into composer.readBuffer; bind its depthTexture right before render
        depthFogPass.uniforms.tDepth.value = composer.readBuffer.depthTexture;
        depthFogPass.uniforms.uCameraNear.value = camera.near;
        depthFogPass.uniforms.uCameraFar.value = camera.far;
      }
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  };

  const setSize = (w: number, h: number, pr: number) => {
    if (!composer) return;
    // Update logical size first and then pixelRatio only if it actually changed to prevent double-resizing FBOs
    const currentPr = renderer.getPixelRatio();
    if (Math.abs(currentPr - pr) > 0.001) {
      renderer.setPixelRatio(pr);
      composer.setPixelRatio(pr);
    }
    composer.setSize(w, h);
    const rtW = Math.max(1, Math.floor(w * pr));
    const rtH = Math.max(1, Math.floor(h * pr));
    if (bloomPass) {
      bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    }
    if (finishPass) {
      finishPass.uniforms.uTexelSize.value.set(1 / rtW, 1 / rtH);
    }
  };

  const updateForLighting = (
    dayNight: DayNightLightingState,
    depthFog: DepthFogParams,
    ruptureBoost = 0
  ) => {
    const night = dayNight.nightLampFactor;
    const boost = Math.max(0, Math.min(0.18, ruptureBoost));

    if (depthFogPass) {
      depthFogPass.uniforms.uFogNear.value = depthFog.near;
      depthFogPass.uniforms.uFogFar.value = depthFog.far;
      depthFogPass.uniforms.uHorizonBlend.value = depthFog.horizonBlend;
      depthFogPass.uniforms.uFogColor.value.setRGB(
        dayNight.fogColor.r,
        dayNight.fogColor.g,
        dayNight.fogColor.b
      );
      depthFogPass.uniforms.uHorizonColor.value.setRGB(
        dayNight.skyHorizonColor.r,
        dayNight.skyHorizonColor.g,
        dayNight.skyHorizonColor.b
      );
    }

    if (bloomPass) {
      bloomPass.strength = 0.14 + night * 0.10 + boost;
      bloomPass.radius = 0.26 + night * 0.14;
      bloomPass.threshold = 1.22 - night * 0.22;
    }

    if (finishPass) {
      finishPass.uniforms.uVignetteIntensity.value = 0.26 + night * 0.12 + boost * 0.16;
      finishPass.uniforms.uContrast.value = 1.05 + night * 0.025;
      finishPass.uniforms.uSaturation.value = 1.06 - night * 0.02;
    }
  };

  const dispose = () => {
    bloomPass?.dispose();
    composer?.dispose();
    depthTexture?.dispose();
    depthTexture2?.dispose();
    renderTarget?.dispose();
  };

  return {
    render,
    setSize,
    updateForLighting,
    dispose,
  };
}
