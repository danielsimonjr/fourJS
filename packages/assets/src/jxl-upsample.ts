// Adapted from hdrify packages/hdrify/src/jxl/jxlUpsample.ts at 1c26f195.
// Copyright (c) 2025 Ben Houston. SPDX-License-Identifier: MIT
/**
 * Non-separable 2x / 4x / 8x upsampling (ISO/IEC 18181-1 K.2) with the default
 * weights from libjxl image_metadata.cc. Each output pixel is a 5x5 weighted sum
 * of mirrored input samples, clamped to the 5x5 min/max.
 * Ported from jxl-oxide jxl-render/features/upsampling.rs.
 */

import { mirrorCoord, renderPixels } from "./jxl-restoration.js";
import {
  DEFAULT_UPSAMPLING2_WEIGHTS as JXL_DEFAULT_UP2_WEIGHTS,
  DEFAULT_UPSAMPLING4_WEIGHTS as JXL_DEFAULT_UP4_WEIGHTS,
  DEFAULT_UPSAMPLING8_WEIGHTS as JXL_DEFAULT_UP8_WEIGHTS,
} from "./jxl-image-header.js";
export {
  JXL_DEFAULT_UP2_WEIGHTS,
  JXL_DEFAULT_UP4_WEIGHTS,
  JXL_DEFAULT_UP8_WEIGHTS,
};

/**
 * Expands the packed upper-triangular weights into `(k/2)^2` 5x5 kernels for the
 * top-left quadrant of a `k x k` output cell: `kernels[(my * k/2 + mx) * 25 + ky * 5 + kx]`.
 */
export function expandUpsampleKernels(
  k: number,
  weights: readonly number[],
): Float32Array {
  if (k !== 2 && k !== 4 && k !== 8)
    throw new RangeError("JXL: invalid upsampling factor");
  const n = k >> 1;
  if (weights.length !== (5 * n * (5 * n + 1)) / 2)
    throw new RangeError("JXL: invalid upsampling weights");
  const out = new Float32Array(n * n * 25);
  let wi = 0;
  for (let y = 0; y < 5 * n; y++) {
    for (let x = y; x < 5 * n; x++) {
      const w = weights[wi++];
      const my = Math.floor(y / 5),
        ky = y % 5,
        mx = Math.floor(x / 5),
        kx = x % 5;
      out[(my * n + mx) * 25 + ky * 5 + kx] = w;
      out[(mx * n + my) * 25 + kx * 5 + ky] = w;
    }
  }
  return out;
}

/**
 * Upsamples one plane by `k` (2, 4 or 8). Returns a new `(width*k) x (height*k)` plane.
 * `weights` defaults to the libjxl defaults for `k`.
 */
export function upsamplePlane(
  plane: Float32Array,
  width: number,
  height: number,
  k: 2 | 4 | 8,
  weights?: readonly number[],
): Float32Array {
  const w =
    weights ??
    (k === 2
      ? JXL_DEFAULT_UP2_WEIGHTS
      : k === 4
        ? JXL_DEFAULT_UP4_WEIGHTS
        : JXL_DEFAULT_UP8_WEIGHTS);
  const kernels = expandUpsampleKernels(k, w);
  const n = k >> 1;
  const ow = width * k;
  const oh = height * k;
  if (plane.length < renderPixels(width, height, 1))
    throw new RangeError("JXL: truncated upsampling plane");
  const out = new Float32Array(renderPixels(ow, oh, 1));
  // Flipped kernel per output sub-pixel, built once: full[(dy * k + dx) * 25 + iy * 5 + ix].
  const full = new Float32Array(k * k * 25);
  for (let dy = 0; dy < k; dy++) {
    const flipV = dy >= n;
    const my = flipV ? k - 1 - dy : dy;
    for (let dx = 0; dx < k; dx++) {
      const flipH = dx >= n;
      const kb = (my * n + (flipH ? k - 1 - dx : dx)) * 25;
      const fb = (dy * k + dx) * 25;
      for (let iy = 0; iy < 5; iy++) {
        const kyy = (flipV ? 4 - iy : iy) * 5;
        for (let ix = 0; ix < 5; ix++)
          full[fb + iy * 5 + ix] = kernels[kb + kyy + (flipH ? 4 - ix : ix)];
      }
    }
  }
  // Mirrored coordinate tables for the 2-sample reach on each side.
  const colIdx = new Int32Array(width + 4);
  for (let x = 0; x < colIdx.length; x++) colIdx[x] = mirrorCoord(x - 2, width);
  const rowIdx = new Int32Array(height + 4);
  for (let y = 0; y < rowIdx.length; y++)
    rowIdx[y] = mirrorCoord(y - 2, height) * width;
  // 5x5 neighbourhood of the current source pixel (mirrored), reloaded per source pixel.
  const nb = new Float32Array(25);
  for (let sy = 0; sy < height; sy++) {
    for (let sx = 0; sx < width; sx++) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let iy = 0; iy < 5; iy++) {
        const row = rowIdx[sy + iy];
        for (let ix = 0; ix < 5; ix++) {
          const v = plane[row + colIdx[sx + ix]];
          nb[iy * 5 + ix] = v;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
      for (let dy = 0; dy < k; dy++) {
        const orow = (sy * k + dy) * ow + sx * k;
        for (let dx = 0; dx < k; dx++) {
          const fb = (dy * k + dx) * 25;
          let sum = 0;
          for (let j = 0; j < 25; j++) sum += full[fb + j] * nb[j];
          out[orow + dx] = sum < lo ? lo : sum > hi ? hi : sum;
        }
      }
    }
  }
  return out;
}
