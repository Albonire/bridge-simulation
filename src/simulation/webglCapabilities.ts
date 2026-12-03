export interface WebGLCapabilityInput {
  /** gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) / renderer.capabilities.maxTextures */
  maxTextures: number;
  isWebGL2: boolean;
  isSoftwareGl: boolean;
  /** True when the GPU/driver can render into HalfFloat FBOs (for HDR EffectComposer + Bloom) */
  supportsHalfFloatRT: boolean;
  /** True when WebGL2 or WEBGL_depth_texture is available for the depth-fog shader */
  supportsDepthTexture: boolean;
  devicePixelRatio: number;
  viewportMinDim: number;
}

export interface RenderQualityProfile {
  /** Whether HDR EffectComposer (DepthFogPass + Bloom + FXAA + Vignette) can run safely */
  usePostProcessing: boolean;
  /** Whether real-time directional shadow mapping should be active */
  useShadows: boolean;
  /** Whether PMREM outdoor sky reflections (scene.environment) should be attached */
  useEnvMap: boolean;
  /** Material texture channel flags strictly bounded to stay within maxTextures */
  useNormalMap: boolean;
  useRoughnessMap: boolean;
  useMetalnessMap: boolean;
  /** Shadow map square resolution (2048 desktop/mobile GPU, 1024 software GL) */
  shadowMapSize: number;
  /** Calibrated renderer pixel ratio (sharp with FXAA, avoids 4K fragment bottleneck) */
  pixelRatio: number;
  /** Maximum texture units any standard/physical material in the scene will bind */
  estimatedMaxMaterialUnits: number;
}

/**
 * Computes a hardware-safe, performance-calibrated rendering profile from real WebGL capabilities.
 * Guarantees that Chrome/ANGLE drivers exposing low MAX_TEXTURE_IMAGE_UNITS (e.g., 4) never exceed
 * texture unit limits or hit incomplete HalfFloat FBOs, while full GPUs keep full PBR & HDR bloom.
 */
export function computeRenderQualityProfile(input: WebGLCapabilityInput): RenderQualityProfile {
  const maxTex = Math.max(1, Math.floor(input.maxTextures || 4));
  const dpr = Math.max(1, Number.isFinite(input.devicePixelRatio) ? input.devicePixelRatio : 1);

  // Cap DPR cleanly at 1.5 on hardware GPUs (cuts 4K/Retina fragment cost ~44% with zero visible softness)
  const pixelRatio = input.isSoftwareGl ? 1 : Math.min(dpr, 1.5);

  // 2048x2048 over our compact 66m x 40m bridge frustum = 3.2 cm/texel (4x faster than 4096 with crisp PCF shadows)
  const shadowMapSize = input.isSoftwareGl ? 1024 : 2048;

  // UnrealBloomPass composite shader requires 5 simultaneous texture samplers + render targets.
  // Require maxTextures >= 8 + DepthTexture + HalfFloat render-target support for the HDR composer.
  const usePostProcessing =
    maxTex >= 8 && input.supportsDepthTexture && input.supportsHalfFloatRT;

  // Strictly budget texture units per material:
  // Base units: map (1) + directionalShadowMap (1) + envMap (1) = 3 units
  // Optional maps: normalMap (+1), roughnessMap (+1), metalnessMap (+1) => up to 6 units total.
  // On Chrome fallback GPUs reporting maxTextures === 4, cap at 3 units (map + envMap + shadowMap)
  // leaving a 1-unit safety margin so WebGLTextures NEVER overflows or spams warnings.
  if (maxTex >= 8) {
    return {
      usePostProcessing,
      useShadows: true,
      useEnvMap: true,
      useNormalMap: true,
      useRoughnessMap: true,
      useMetalnessMap: true,
      shadowMapSize,
      pixelRatio,
      estimatedMaxMaterialUnits: 6,
    };
  }

  if (maxTex >= 6) {
    return {
      usePostProcessing: false,
      useShadows: true,
      useEnvMap: true,
      useNormalMap: true,
      useRoughnessMap: true,
      useMetalnessMap: false,
      shadowMapSize,
      pixelRatio,
      estimatedMaxMaterialUnits: 5,
    };
  }

  if (maxTex >= 4) {
    return {
      usePostProcessing: false,
      useShadows: true,
      useEnvMap: true,
      useNormalMap: false,
      useRoughnessMap: false,
      useMetalnessMap: false,
      shadowMapSize,
      pixelRatio,
      estimatedMaxMaterialUnits: 3,
    };
  }

  // Ultra-constrained fallback (maxTextures < 4)
  return {
    usePostProcessing: false,
    useShadows: false,
    useEnvMap: maxTex >= 2,
    useNormalMap: false,
    useRoughnessMap: false,
    useMetalnessMap: false,
    shadowMapSize: 1024,
    pixelRatio: 1,
    estimatedMaxMaterialUnits: maxTex >= 2 ? 2 : 1,
  };
}
