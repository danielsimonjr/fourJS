import { encodeFloat16, type TextureSource } from "@fourjs/render";

/** A decoded face in the image orientation supplied by the corresponding Three cube loader. */
export interface ThreeCubeFace {
  width: number;
  height: number;
  data?: Uint8Array | Uint16Array | Float32Array;
  format?: TextureSource["format"];
}

function isRadiance(data: ThreeCubeFace["data"]) {
  return data instanceof Float32Array || data instanceof Uint16Array;
}

/** Packs Three's left-handed cube into native face order. Decoded Radiance rows arrive bottom-first. */
export function packThreeCubeFaces(
  faces: readonly ThreeCubeFace[],
  maximumBytes = Infinity,
): Uint8Array {
  const first = faces[0],
    size = first?.width,
    hdr = isRadiance(first?.data);
  if (
    faces.length !== 6 ||
    !first?.data ||
    !Number.isSafeInteger(size) ||
    size < 1
  )
    throw new RangeError("Invalid cube face count or dimensions.");
  const stride = first.data.length / (size * size);
  if (
    !Number.isInteger(stride) ||
    stride < 1 ||
    (hdr && stride !== 4) ||
    faces.some(
      (face) =>
        face.width !== size ||
        face.height !== size ||
        face.format !== first.format ||
        !face.data ||
        isRadiance(face.data) !== hdr ||
        face.data.length !== first.data!.length,
    )
  )
    throw new RangeError("Invalid cube face shape or format.");
  const components = first.data.length * 6;
  if (components * (hdr ? 2 : 1) > maximumBytes)
    throw new RangeError("Cube texture exceeds its decoded byte limit.");
  const data = hdr ? new Uint16Array(components) : new Uint8Array(components);
  for (let face = 0; face < 6; face++) {
    const src = faces[face === 0 ? 1 : face === 1 ? 0 : face].data!;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const from = ((hdr ? size - 1 - y : y) * size + size - 1 - x) * stride,
          to = ((face * size + y) * size + x) * stride;
        for (let c = 0; c < stride; c++)
          data[to + c] =
            src instanceof Float32Array
              ? encodeFloat16(Math.min(src[from + c], 65504))
              : src[from + c];
      }
  }
  return new Uint8Array(data.buffer);
}
