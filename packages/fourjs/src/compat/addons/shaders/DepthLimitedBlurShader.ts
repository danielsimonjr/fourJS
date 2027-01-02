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
  name: "DepthLimitedBlurShader" as const,
  rfc0012ClosedIR: true as const,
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
};

const MAX_KERNEL_RADIUS = 65_536;

function validateRadius(radius: number): void {
  if (!Number.isInteger(radius) || radius < 0 || radius > MAX_KERNEL_RADIUS) {
    throw new RangeError(
      `kernelRadius must be an integer between 0 and ${MAX_KERNEL_RADIUS}`,
    );
  }
}

/** Gaussian kernel weight and UV offset helpers for {@link DepthLimitedBlurShader}. */
export const BlurShaderUtils = {
  /** Computes the center weight followed by the positive-side Gaussian weights. */
  createSampleWeights(kernelRadius: number, stdDev: number): number[] {
    validateRadius(kernelRadius);
    if (!Number.isFinite(stdDev)) throw new RangeError("stdDev must be finite");
    const sigma = Math.max(1e-6, stdDev);
    const weights: number[] = [];
    for (let i = 0; i <= kernelRadius; i++) {
      const w =
        Math.exp(-(i * i) / (2 * sigma * sigma)) /
        (Math.sqrt(2 * Math.PI) * sigma);
      weights.push(w);
    }
    return weights;
  },

  /** Computes the center offset followed by offsets along the positive direction. */
  createSampleOffsets(kernelRadius: number, uvIncrement: Vector2): Vector2[] {
    validateRadius(kernelRadius);
    const offsets: Vector2[] = [];
    for (let i = 0; i <= kernelRadius; i++) {
      offsets.push(new Vector2(uvIncrement.x * i, uvIncrement.y * i));
    }
    return offsets;
  },

  /** Applies Gaussian weights, offsets, and the radius define to the material. */
  configure(
    material: ConfigurableBlurMaterial,
    kernelRadius: number,
    stdDev: number,
    uvIncrement: Vector2,
  ): void {
    const weights = BlurShaderUtils.createSampleWeights(kernelRadius, stdDev);
    const offsets = BlurShaderUtils.createSampleOffsets(
      kernelRadius,
      uvIncrement,
    );
    material.defines.KERNEL_RADIUS = kernelRadius;
    material.uniforms.sampleUvOffsets.value = offsets;
    material.uniforms.sampleWeights.value = weights;
    material.needsUpdate = true;
  },
} as const;
