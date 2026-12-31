import { Vector2 } from "../../math.js";

/** Mutable material shape accepted by {@link BlurShaderUtils.configure}. */
export interface ConfigurableBlurMaterial {
  defines: Record<string, number | string | boolean>;
  uniforms: {
    sampleUvOffsets: { value: Vector2[] };
    sampleWeights: { value: number[] };
  };
  needsUpdate: boolean;
}

/** Structured RFC 0012 depth-aware bilateral blur descriptor. */
export const DepthLimitedBlurShader = {
  name: "DepthLimitedBlurShader",
  rfc0012ClosedIR: true,
  defines: {
    KERNEL_RADIUS: 4,
    DEPTH_PACKING: 1,
    PERSPECTIVE_CAMERA: 1,
  },
  uniforms: {
    tDiffuse: { value: null as unknown },
    size: { value: new Vector2(512, 512) },
    sampleUvOffsets: { value: [new Vector2(0, 0)] },
    sampleWeights: { value: [1.0] },
    tDepth: { value: null as unknown },
    cameraNear: { value: 10 },
    cameraFar: { value: 1000 },
    depthCutoff: { value: 10 },
  },
} as const;

/** Gaussian kernel weight and UV offset helpers for {@link DepthLimitedBlurShader}. */
export const BlurShaderUtils = {
  /** Computes `2 * kernelRadius + 1` symmetric normalized Gaussian weights. */
  createSampleWeights(kernelRadius: number, stdDev: number): number[] {
    const radius = Math.max(0, Math.floor(kernelRadius));
    const sigma = Math.max(1e-6, stdDev);
    const weights: number[] = [];
    let sum = 0;
    for (let i = -radius; i <= radius; i++) {
      const w =
        Math.exp(-(i * i) / (2.0 * sigma * sigma)) /
        (Math.sqrt(2.0 * Math.PI) * sigma);
      weights.push(w);
      sum += w;
    }
    for (let i = 0; i < weights.length; i++) {
      weights[i] /= sum;
    }
    return weights;
  },

  /** Computes `2 * kernelRadius + 1` symmetric UV sample offsets along `uvIncrement`. */
  createSampleOffsets(kernelRadius: number, uvIncrement: Vector2): Vector2[] {
    const radius = Math.max(0, Math.floor(kernelRadius));
    const offsets: Vector2[] = [];
    for (let i = -radius; i <= radius; i++) {
      offsets.push(new Vector2(uvIncrement.x * i, uvIncrement.y * i));
    }
    return offsets;
  },

  /** Applies Gaussian weights, offsets, and `KERNEL_RADIUS` define onto `material`. */
  configure(
    material: ConfigurableBlurMaterial,
    kernelRadius: number,
    stdDev: number,
    uvIncrement: Vector2,
  ): void {
    const radius = Math.max(0, Math.floor(kernelRadius));
    material.defines.KERNEL_RADIUS = radius;
    material.uniforms.sampleUvOffsets.value =
      BlurShaderUtils.createSampleOffsets(radius, uvIncrement);
    material.uniforms.sampleWeights.value = BlurShaderUtils.createSampleWeights(
      radius,
      stdDev,
    );
    material.needsUpdate = true;
  },
} as const;
