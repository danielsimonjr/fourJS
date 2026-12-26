import { DEFAULT_MAXIMUM_BYTES } from "./asset-manager.js";

/** Row zero is the south pole. The central meridian points along +X, with +Z at u=.75. */
export interface LinearPanorama {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
}

/** Six packed float32 RGBA faces in +X, -X, +Y, -Y, +Z, -Z order. */
export interface LinearCubeSource extends LinearPanorama {
  readonly dimension: "cube";
  readonly depth: 6;
  readonly format: "rgba32float";
  readonly colorSpace: "linear";
}

/** Face size defaults to one quarter of the panorama width, rounded down. */
export interface EquirectangularCubeOptions {
  readonly faceSize?: number;
  /** Interpolation within the panorama, defaulting to bilinear. */
  readonly filter?: "nearest" | "linear";
  readonly maximumDecodedBytes?: number;
}

/** Resamples a linear HDR panorama into native cube faces with filtering across the longitude seam. */
export function equirectangularToCube(
  image: LinearPanorama,
  options: EquirectangularCubeOptions = {},
): LinearCubeSource {
  const { width, height, data } = image;
  if (
    !Number.isSafeInteger(width) ||
    width < 1 ||
    !Number.isSafeInteger(height) ||
    height < 1 ||
    !ArrayBuffer.isView(data) ||
    Object.prototype.toString.call(data) !== "[object Float32Array]" ||
    data.length !== width * height * 4
  )
    throw new RangeError("Invalid linear float32 panorama dimensions or data.");
  const size = options.faceSize ?? Math.max(1, Math.floor(width / 4));
  const limit = options.maximumDecodedBytes ?? DEFAULT_MAXIMUM_BYTES;
  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    size > Math.sqrt(limit / 96)
  )
    throw new RangeError(
      "Cube face size exceeds the decoded byte budget or is invalid.",
    );
  const output = new Float32Array(size * size * 24);
  let offset = 0;
  for (let face = 0; face < 6; face++) {
    for (let row = 0; row < size; row++) {
      const t = (2 * (row + 0.5)) / size - 1;
      for (let col = 0; col < size; col++) {
        const s = (2 * (col + 0.5)) / size - 1;
        let x: number, y: number, z: number;
        // Inverse of the native cube sampler's major-axis face and (s,t) lookup.
        switch (face) {
          case 0:
            x = 1;
            y = -t;
            z = -s;
            break;
          case 1:
            x = -1;
            y = -t;
            z = s;
            break;
          case 2:
            x = s;
            y = 1;
            z = t;
            break;
          case 3:
            x = s;
            y = -1;
            z = -t;
            break;
          case 4:
            x = s;
            y = -t;
            z = 1;
            break;
          default:
            x = -s;
            y = -t;
            z = -1;
        }
        const u = (Math.atan2(z, x) / (2 * Math.PI) + 0.5) * width - 0.5;
        const v = Math.min(
          height - 1,
          Math.max(
            0,
            (Math.asin(y / Math.hypot(x, y, z)) / Math.PI + 0.5) * height - 0.5,
          ),
        );
        const left = Math.floor(u),
          bottom = Math.floor(v);
        const x0 = (left + width) % width,
          x1 = (x0 + 1) % width;
        const y1 = Math.min(bottom + 1, height - 1),
          fx = u - left,
          fy = v - bottom;
        if (options.filter === "nearest") {
          const texel =
            4 * ((fy < 0.5 ? bottom : y1) * width + (fx < 0.5 ? x0 : x1));
          for (let c = 0; c < 4; c++) output[offset++] = data[texel + c];
          continue;
        }
        for (let c = 0; c < 4; c++) {
          const lower =
            data[4 * (bottom * width + x0) + c] * (1 - fx) +
            data[4 * (bottom * width + x1) + c] * fx;
          const upper =
            data[4 * (y1 * width + x0) + c] * (1 - fx) +
            data[4 * (y1 * width + x1) + c] * fx;
          output[offset++] = lower * (1 - fy) + upper * fy;
        }
      }
    }
  }
  return {
    dimension: "cube",
    depth: 6,
    format: "rgba32float",
    colorSpace: "linear",
    width: size,
    height: size,
    data: output,
  };
}
