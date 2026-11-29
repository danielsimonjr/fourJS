import { encodeFloat16 } from "./float16.js";
import { Texture, type TextureMinFilter } from "./texture.js";

/** Creates a filterable linear RGBA16F cube from six packed Float32 RGBA faces. */
export function createRadianceCube(
  source: {
    readonly width: number;
    readonly height: number;
    readonly data: Float32Array;
  },
  options: {
    readonly filter?: "nearest" | "linear";
    readonly mipmaps?: boolean;
    readonly minFilter?: TextureMinFilter;
  } = {},
): Texture {
  const { width, height, data } = source;
  if (
    !Number.isSafeInteger(width) ||
    width < 1 ||
    width !== height ||
    data.length !== width * height * 24
  )
    throw new RangeError(
      "Radiance cubes require six equally sized square RGBA faces.",
    );
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) {
    if (!Number.isFinite(data[i]))
      throw new RangeError("Cube radiance components must be finite.");
    half[i] = encodeFloat16(data[i]);
  }
  return new Texture({
    ...options,
    width,
    height,
    dimension: "cube",
    format: "rgba16float",
    colorSpace: "linear",
    data: new Uint8Array(half.buffer),
  });
}
