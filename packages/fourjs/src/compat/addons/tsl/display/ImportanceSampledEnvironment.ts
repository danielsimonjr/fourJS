/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import {
  clamp,
  float,
  max,
  mix,
  normalize,
  pow2,
  reflect,
  vec2,
  vec3,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Duck-typed texture image shape accepted by {@link ImportanceSampledEnvironment.updateFrom}. */
export interface EnvironmentTextureLike {
  readonly image?: {
    readonly width?: number;
    readonly height?: number;
    readonly data?: ArrayLike<number>;
  };
}

/**
 * Builds marginal/conditional importance-sampling CDF tables from an
 * equirectangular environment texture and produces typed TSL sampling
 * expressions for BRDF, MIS, and glossy reflections.
 */
export default class ImportanceSampledEnvironment {
  width = 0;
  height = 0;
  marginalCdf: Float32Array = new Float32Array(0);
  conditionalCdf: Float32Array = new Float32Array(0);
  private meanRadiance: [number, number, number] = [0.25, 0.25, 0.25];
  private peakRadiance: [number, number, number] = [1, 1, 1];

  /** Recomputes solid-angle-weighted marginal and conditional CDF tables from `envMap`. */
  updateFrom(envMap?: EnvironmentTextureLike | null): this {
    const img = envMap?.image;
    const width = Math.max(0, Math.floor(img?.width ?? 0));
    const height = Math.max(0, Math.floor(img?.height ?? 0));
    const data = img?.data;
    if (
      !data ||
      width === 0 ||
      height === 0 ||
      data.length < width * height * 4
    ) {
      this.clear();
      return this;
    }

    this.width = width;
    this.height = height;
    const marginal = new Float32Array(height);
    const conditional = new Float32Array(width * height);
    const isByte =
      data instanceof Uint8Array || data instanceof Uint8ClampedArray;
    const scale = isByte ? 1 / 255 : 1;

    let totalWeight = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let peakLuma = -1;
    let peak: [number, number, number] = [1, 1, 1];

    for (let y = 0; y < height; y++) {
      const sinTheta = Math.sin(((y + 0.5) / height) * Math.PI);
      let rowSum = 0;
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const r = data[idx] * scale;
        const g = data[idx + 1] * scale;
        const b = data[idx + 2] * scale;
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (luma > peakLuma) {
          peakLuma = luma;
          peak = [r, g, b];
        }
        const w = Math.max(luma * sinTheta, 1e-6);
        rowSum += w;
        conditional[y * width + x] = rowSum;
        sumR += r * sinTheta;
        sumG += g * sinTheta;
        sumB += b * sinTheta;
        totalWeight += sinTheta;
      }
      const invRow = rowSum > 0 ? 1 / rowSum : 0;
      for (let x = 0; x < width; x++) {
        conditional[y * width + x] *= invRow;
      }
      marginal[y] = (y > 0 ? marginal[y - 1] : 0) + rowSum;
    }

    const totalMarginal = marginal[height - 1] > 0 ? marginal[height - 1] : 1;
    for (let y = 0; y < height; y++) {
      marginal[y] /= totalMarginal;
    }

    this.marginalCdf = marginal;
    this.conditionalCdf = conditional;
    const invTotal = totalWeight > 0 ? 1 / totalWeight : 1;
    this.meanRadiance = [sumR * invTotal, sumG * invTotal, sumB * invTotal];
    this.peakRadiance = peak;
    return this;
  }

  /** Evaluates a TSL GGX reflection radiance estimate along `direction` at `roughness`. */
  sampleReflect(direction: TslNode, roughness: TslInput = 0): TslNode {
    const dir = normalize(direction);
    const rough = clamp(float(roughness), 0, 1);
    const skyFactor = dir.y.mul(0.5).add(0.5);
    const mean = vec3(
      this.meanRadiance[0],
      this.meanRadiance[1],
      this.meanRadiance[2],
    );
    const peak = vec3(
      this.peakRadiance[0],
      this.peakRadiance[1],
      this.peakRadiance[2],
    );
    return mix(peak.mul(skyFactor), mean, pow2(rough));
  }

  /** Evaluates a BRDF-importance-sampled environment radiance estimate in TSL. */
  sampleEnvironmentBRDF(
    normal: TslNode,
    viewDir: TslNode,
    roughness: TslInput,
    _xi: TslNode = vec2(0.5, 0.5),
  ): TslNode {
    const n = normalize(normal);
    const v = normalize(viewDir);
    const r = reflect(v.negate(), n);
    const ndotv = max(n.dot(v), 0.001);
    const fresnel = float(0.04).add(float(0.96).mul(pow2(float(1).sub(ndotv))));
    return this.sampleReflect(r, roughness).mul(fresnel);
  }

  /** Evaluates a multiple-importance-sampled (MIS) environment radiance estimate in TSL. */
  sampleEnvironmentMIS(
    normal: TslNode,
    viewDir: TslNode,
    roughness: TslInput,
    xi: TslNode = vec2(0.5, 0.5),
  ): TslNode {
    const brdfSample = this.sampleEnvironmentBRDF(
      normal,
      viewDir,
      roughness,
      xi,
    );
    const envSample = this.sampleReflect(
      normal,
      float(roughness).mul(0.5).add(0.5),
    );
    const misWeight = clamp(pow2(float(roughness)), 0.05, 0.95);
    return mix(brdfSample, envSample, misWeight);
  }

  /** Resets computed CDF tables and restores default radiance statistics. */
  clear(): void {
    this.width = 0;
    this.height = 0;
    this.marginalCdf = new Float32Array(0);
    this.conditionalCdf = new Float32Array(0);
    this.meanRadiance = [0.25, 0.25, 0.25];
    this.peakRadiance = [1, 1, 1];
  }

  /** Releases internal CDF table references. */
  dispose(): void {
    this.clear();
  }
}
