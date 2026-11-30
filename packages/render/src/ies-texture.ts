import { encodeFloat16 } from "./float16.js";
import { Texture } from "./texture.js";

/** Packs a normalized angular intensity profile into a filterable half-float texture. */
export function createIesTexture(profile: {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
}): Texture {
  const { width, height, data } = profile;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height !== data.length
  )
    throw new RangeError("Invalid IES texture dimensions.");
  const pixels = new Uint16Array(data.length * 4);
  for (let i = 0; i < data.length; i++) {
    const intensity = data[i];
    if (!Number.isFinite(intensity) || intensity < 0 || intensity > 1)
      throw new RangeError("IES intensity must be normalized.");
    pixels.fill(encodeFloat16(intensity), 4 * i, 4 * i + 3);
    pixels[4 * i + 3] = 0x3c00;
  }
  return new Texture({
    width,
    height,
    format: "rgba16float",
    filter: "linear",
    wrapS: "clamp-to-edge",
    wrapT: "repeat",
    colorSpace: "linear",
    data: new Uint8Array(pixels.buffer),
  });
}
