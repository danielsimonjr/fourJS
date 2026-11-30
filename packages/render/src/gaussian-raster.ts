import {
  linearToSrgb,
  srgbToLinear,
  type DepthRange,
  type Matrix4,
} from "@fourjs/math";
import { DEFAULT_RASTER_MAXIMUM_BYTES } from "./raster-limits.js";

/** Packed local centers, symmetric covariance entries xx,xy,xz,yy,yz,zz and sRGB/opacity bytes. */
export interface GaussianRasterSource {
  readonly positions: Float32Array;
  readonly covariances: Float32Array;
  readonly colors: Uint8Array;
}

/** Projects anisotropic Gaussian ellipsoids and composites them into a bottom-row-first straight-alpha texture. */
export function rasterizeGaussianSplats(
  source: GaussianRasterSource,
  localToClip: Matrix4,
  width: number,
  height: number,
  options: { depthRange?: DepthRange; maximumBytes?: number } = {},
) {
  const { positions, covariances, colors } = source,
    n = positions.length / 3,
    pixels = width * height;
  if (
    !Number.isInteger(n) ||
    covariances.length !== 6 * n ||
    colors.length !== 4 * n
  )
    throw new RangeError("Gaussian raster streams have inconsistent lengths.");
  const budget = options.maximumBytes ?? DEFAULT_RASTER_MAXIMUM_BYTES;
  if (
    ![width, height, budget].every((v) => Number.isSafeInteger(v) && v > 0) ||
    pixels * 20 + n * 12 > budget
  )
    throw new RangeError("Invalid or oversized Gaussian raster.");
  const e = localToClip.elements,
    depth = new Float64Array(n),
    order = new Uint32Array(n);
  const minZ = options.depthRange === "zero-to-one" ? 0 : -1;
  let visible = 0;
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3],
      y = positions[i * 3 + 1],
      z = positions[i * 3 + 2],
      w = e[3] * x + e[7] * y + e[11] * z + e[15];
    const ndc = (e[2] * x + e[6] * y + e[10] * z + e[14]) / w;
    if (w > 0 && ndc >= minZ && ndc <= 1 && colors[4 * i + 3]) {
      depth[i] = ndc;
      order[visible++] = i;
    }
  }
  const sorted = order.subarray(0, visible).sort((a, b) => depth[a] - depth[b]);
  const accum = new Float32Array(pixels * 4),
    jx = new Float64Array(3),
    jy = new Float64Array(3);
  function covariance(i: number, a: Float64Array, b: Float64Array) {
    const c = covariances,
      k = 6 * i;
    return (
      a[0] * (c[k] * b[0] + c[k + 1] * b[1] + c[k + 2] * b[2]) +
      a[1] * (c[k + 1] * b[0] + c[k + 3] * b[1] + c[k + 4] * b[2]) +
      a[2] * (c[k + 2] * b[0] + c[k + 4] * b[1] + c[k + 5] * b[2])
    );
  }
  for (const i of sorted) {
    const x = positions[i * 3],
      y = positions[i * 3 + 1],
      z = positions[i * 3 + 2],
      w = e[3] * x + e[7] * y + e[11] * z + e[15];
    const px = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w,
      py = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
    // Pixel-space Jacobian of the homogeneous divide, including model transforms.
    for (let k = 0; k < 3; k++) {
      jx[k] = (width * 0.5 * (e[k * 4] - px * e[k * 4 + 3])) / w;
      jy[k] = (height * 0.5 * (e[k * 4 + 1] - py * e[k * 4 + 3])) / w;
    }
    const a = covariance(i, jx, jx) + 0.3,
      b = covariance(i, jx, jy),
      c = covariance(i, jy, jy) + 0.3,
      det = a * c - b * b;
    if (!(det > 0 && a > 0 && c > 0)) continue;
    const cx = (px + 1) * width * 0.5 - 0.5,
      cy = (py + 1) * height * 0.5 - 0.5;
    const dx = 3 * Math.sqrt(a),
      dy = 3 * Math.sqrt(c);
    const loX = Math.max(0, Math.ceil(cx - dx)),
      hiX = Math.min(width - 1, Math.floor(cx + dx));
    const loY = Math.max(0, Math.ceil(cy - dy)),
      hiY = Math.min(height - 1, Math.floor(cy + dy));
    const r = srgbToLinear(colors[4 * i] / 255),
      g = srgbToLinear(colors[4 * i + 1] / 255),
      blue = srgbToLinear(colors[4 * i + 2] / 255),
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
  }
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
