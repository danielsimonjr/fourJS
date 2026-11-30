import { gaussianColor } from "./gaussian-color.js";
import { projectGaussians } from "./gaussian-projection.js";
import {
  linearToSrgb,
  type Vector3,
  type DepthRange,
  type Matrix4,
} from "@fourjs/math";
import { DEFAULT_RASTER_MAXIMUM_BYTES } from "./raster-limits.js";

/** Packed local centers, symmetric covariance entries xx,xy,xz,yy,yz,zz and sRGB/opacity bytes. */
export interface GaussianRasterSource {
  readonly positions: Float32Array;
  readonly covariances: Float32Array;
  readonly colors: Uint8Array;
  /** Float SH triplets in increasing coefficient order including DC, per splat. */
  readonly sphericalHarmonics?: Float32Array;
  readonly sphericalHarmonicsDegree?: number;
  readonly colorSpace?: "lin_rec709_display" | "srgb_rec709_display";
  readonly harmonics?: Uint8Array;
  readonly harmonicDegree?: number;
}

/** Projects anisotropic Gaussian ellipsoids and composites them into a bottom-row-first straight-alpha texture. */
export function rasterizeGaussianSplats(
  source: GaussianRasterSource,
  localToClip: Matrix4,
  width: number,
  height: number,
  options: {
    depthRange?: DepthRange;
    maximumBytes?: number;
    localCameraPosition?: Readonly<Pick<Vector3, "x" | "y" | "z">>;
  } = {},
) {
  const { colors } = source,
    n = source.positions.length / 3,
    pixels = width * height;
  const budget = options.maximumBytes ?? DEFAULT_RASTER_MAXIMUM_BYTES;
  if (
    ![width, height, budget].every((v) => Number.isSafeInteger(v) && v > 0) ||
    pixels * 20 + n * 12 > budget
  )
    throw new RangeError("Invalid or oversized Gaussian raster.");
  const evaluate = gaussianColor(source, options.localCameraPosition);
  const accum = new Float32Array(pixels * 4);
  projectGaussians(
    source,
    localToClip,
    width,
    height,
    options.depthRange,
    false,
    (i, px, py, _z, a, b, c, det) => {
      const cx = (px + 1) * width * 0.5 - 0.5,
        cy = (py + 1) * height * 0.5 - 0.5;
      const dx = 3 * Math.sqrt(a),
        dy = 3 * Math.sqrt(c);
      const loX = Math.max(0, Math.ceil(cx - dx)),
        hiX = Math.min(width - 1, Math.floor(cx + dx));
      const loY = Math.max(0, Math.ceil(cy - dy)),
        hiY = Math.min(height - 1, Math.floor(cy + dy));
      const [r, g, blue] = evaluate(i),
        alpha = colors[4 * i + 3] / 255;
      for (let row = loY; row <= hiY; row++)
        for (let col = loX; col <= hiX; col++) {
          const u = col - cx,
            v = row - cy,
            q = (c * u * u - 2 * b * u * v + a * v * v) / det;
          if (q > 9) continue;
          const at = 4 * (row * width + col),
            weight = (1 - accum[at + 3]) * alpha * Math.exp(-0.5 * q);
          accum[at] += weight * r;
          accum[at + 1] += weight * g;
          accum[at + 2] += weight * blue;
          accum[at + 3] += weight;
        }
    },
  );
  const data = new Uint8Array(4 * pixels);
  for (let j = 0; j < data.length; j += 4) {
    const alpha = accum[j + 3];
    if (!alpha) continue;
    for (let c = 0; c < 3; c++)
      data[j + c] = Math.round(
        255 * Math.min(1, linearToSrgb(accum[j + c] / alpha)),
      );
    data[j + 3] = Math.round(255 * Math.min(1, alpha));
  }
  return { width, height, data, colorSpace: "srgb" as const };
}
