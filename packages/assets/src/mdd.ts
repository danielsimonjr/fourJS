import { readBoundedBytes } from "./bounded-body.js";
import { FourError } from "@fourjs/core";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";

/** Big-endian LightWave MDD point cache with absolute XYZ coordinates. */
export interface MddAsset {
  readonly times: Float32Array;
  readonly pointCount: number;
  /** Copies an authored frame by index into independently editable XYZ coordinates. */
  copyFrame(index: number): Float32Array;
  /** Writes linearly interpolated positions at time in seconds. Outside the clip the nearest pose is held. */
  sample(time: number, positions: Float32Array): Float32Array;
}

/** Encoded file limit. The decoded time and position streams fit within this same limit. */
export interface MddLoaderOptions {
  readonly maximumBytes?: number;
}

function invalid(message: string): FourError {
  return new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "mdd" },
  });
}

/** Parses a big-endian point cache directly from encoded bytes. */
export function parseMdd(
  buffer: ArrayBuffer,
  maximumBytes = DEFAULT_MAXIMUM_BYTES,
): MddAsset {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1)
    throw new RangeError("MDD maximumBytes must be a positive safe integer.");
  if (buffer.byteLength > maximumBytes) throw invalid("Invalid MDD file size.");
  if (buffer.byteLength < 8) throw invalid("Invalid MDD file size.");
  const view = new DataView(buffer);
  const frames = view.getUint32(0);
  const pointCount = view.getUint32(4);
  const stride = pointCount * 3;
  if (
    !frames ||
    !pointCount ||
    buffer.byteLength !== 8 + 4 * frames * (1 + stride)
  )
    throw invalid("MDD frame and point counts do not match the file.");
  const data = new Float32Array(frames * (1 + stride));
  for (let i = 0; i < data.length; ++i) {
    const value = view.getFloat32(8 + i * 4);
    if (!Number.isFinite(value))
      throw invalid("MDD contains a non-finite value.");
    if (i > 0 && i < frames && value <= data[i - 1])
      throw invalid("MDD timestamps must increase.");
    data[i] = value;
  }
  const times = data.subarray(0, frames);
  return {
    pointCount,
    times,
    copyFrame(index) {
      if (!Number.isInteger(index) || index < 0 || index >= frames)
        throw new RangeError("MDD frame index is outside the clip.");
      const start = frames + index * stride;
      return data.slice(start, start + stride);
    },
    sample(time, positions) {
      if (!Number.isFinite(time) || positions.length !== stride)
        throw new RangeError(
          "Expected a finite sample time and one XYZ triplet per MDD point.",
        );
      let lower = 0;
      let upper = frames - 1;
      while (upper - lower > 1) {
        const middle = Math.floor((lower + upper) / 2);
        if (times[middle] <= time) lower = middle;
        else upper = middle;
      }
      const start = times[lower];
      const end = times[upper];
      const weight =
        end === start
          ? 0
          : Math.max(0, Math.min(1, (time - start) / (end - start)));
      // One float64 lerp of the two bracketing frames. r187's CPU path is
      // the same arithmetic: PropertyMixer stores number tracks in a
      // Float64Array (src/animation/PropertyMixer.js, default branch of the
      // constructor) and Mesh.getVertexPosition mixes morph offsets in
      // Vector3 (JS Number) at src/objects/Mesh.js. A Float32Array two-term
      // `+=` of the same mix — the old test helper, or a GPU morph store —
      // differs by about one binary32 ulp (~1.2e-7 relative). That is not
      // the CPU contract, so this method does not round through float32.
      for (let i = 0; i < stride; i++) {
        const a = data[frames + lower * stride + i];
        const b = data[frames + upper * stride + i];
        positions[i] = (1 - weight) * a + weight * b;
      }
      return positions;
    },
  };
}

/** Loads a vertex animation without allocating a frame-by-frame morph weight matrix. */
export function createMddLoader(
  options: MddLoaderOptions = {},
): AssetLoader<MddAsset> {
  const limit = options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES;
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new RangeError("MDD maximumBytes must be a positive safe integer.");
  return {
    name: "mdd",
    async load(response) {
      const buffer = await readBoundedBytes(response, limit, () => {
        throw invalid("Invalid MDD file size.");
      });
      return parseMdd(buffer, limit);
    },
  };
}
