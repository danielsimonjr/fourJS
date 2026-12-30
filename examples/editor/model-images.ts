import {
  createTgaTextureLoader,
  probeJpeg,
  probePng,
  probeWebp,
} from "fourJS/assets";

/** Read image dimensions before allocating a bitmap for any material format. */
export function probeMaterialImage(data: ArrayBuffer) {
  for (const [type, probe] of [
    ["png", probePng],
    ["jpeg", probeJpeg],
    ["webp", probeWebp],
  ] as const) {
    const dimensions = probe(data);
    if (dimensions) return { ...dimensions, type: "image/" + type };
  }
  const bytes = new Uint8Array(data);
  const view = new DataView(data);
  if (
    bytes.length >= 13 &&
    /^GIF8[79]a$/.test(String.fromCharCode(...bytes.subarray(0, 6)))
  ) {
    return {
      width: view.getUint16(6, true),
      height: view.getUint16(8, true),
      type: "image/gif",
    };
  }
  if (bytes.length >= 26 && bytes[0] === 66 && bytes[1] === 77) {
    const size = view.getUint32(14, true);
    if (size === 12)
      return {
        width: view.getUint16(18, true),
        height: view.getUint16(20, true),
        type: "image/bmp",
      };
    if (size >= 40)
      return {
        width: view.getInt32(18, true),
        height: Math.abs(view.getInt32(22, true)),
        type: "image/bmp",
      };
  }
  // TGA has no fixed signature. Check its type, palette flag and sample size first.
  if (
    bytes.length >= 18 &&
    bytes[1] <= 1 &&
    [1, 2, 3, 9, 10, 11].includes(bytes[2]) &&
    [8, 15, 16, 24, 32].includes(bytes[16])
  ) {
    return {
      width: view.getUint16(12, true),
      height: view.getUint16(14, true),
      type: "image/x-tga",
    };
  }
}

/** Decode TGA texels with the bounded native loader and return a top-down bitmap. */
export async function tgaBitmap(data: ArrayBuffer) {
  const texture = await createTgaTextureLoader({
    flipY: false,
    maximumDecodedBytes: 64 * 1024 * 1024,
  }).load(new Response(data), "local.tga");
  try {
    const rgba = new Uint8ClampedArray(texture.data);
    return await createImageBitmap(
      new ImageData(rgba, texture.width, texture.height),
    );
  } finally {
    texture.dispose();
  }
}
