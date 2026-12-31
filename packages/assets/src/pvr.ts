import { checkedLoad } from "./decode-failure.js";
import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import { DEFAULT_MAXIMUM_BYTES } from "./asset-manager.js";

/** A PVRTC1 mip payload ready for a compressed texture upload. */
export interface PvrMip {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** PowerVR texture with one mip chain per face, in file face order. */
export interface PvrTexture {
  readonly width: number;
  readonly height: number;
  readonly bitsPerPixel: 2 | 4;
  readonly alpha: boolean;
  readonly faces: readonly (readonly PvrMip[])[];
  readonly colorSpace: "linear" | "srgb";
}

/** Parses PVRTC1 RGB and RGBA textures synchronously from a PVR v2/v3 buffer. */
export function parsePvr(
  buffer: ArrayBuffer,
  options: { maximumBytes?: number } = {},
): PvrTexture {
  const maximum = options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES;
  if (!Number.isSafeInteger(maximum) || maximum < 1)
    throw new RangeError("Invalid PVR file size limit.");
  if (buffer.byteLength < 52 || buffer.byteLength > maximum)
    throw new RangeError("Invalid PVR file size.");
  const view = new DataView(buffer);
  const word = (i: number) => view.getUint32(i * 4, true);
  const v3 = word(0) === 0x03525650;
  if (!v3 && word(11) !== 0x21525650)
    throw new RangeError("Unrecognized PVR header.");
  const format = v3 ? word(2) : word(4) & 255;
  if (
    v3
      ? format > 3 ||
        word(3) !== 0 ||
        word(8) !== 1 ||
        word(9) !== 1 ||
        word(4) > 1
      : format !== 24 && format !== 25
  )
    throw new RangeError("Unsupported PVR texture format or layout.");
  const width = word(v3 ? 7 : 2),
    height = word(v3 ? 6 : 1);
  const count = word(v3 ? 10 : 12),
    levels = v3 ? word(11) : word(3) + 1;
  if (
    !width ||
    !height ||
    width & (width - 1) ||
    height & (height - 1) ||
    (count !== 1 && count !== 6) ||
    (count === 6 && width !== height) ||
    !levels ||
    levels > 1 + Math.log2(Math.max(width, height))
  )
    throw new RangeError("Invalid PVRTC dimensions, face count or mip count.");
  const bitsPerPixel = (v3 ? format < 2 : format === 24) ? 2 : 4;
  const alpha = v3 ? (format & 1) !== 0 : word(10) !== 0;
  let offset = v3 ? 52 + word(12) : word(0);
  if (
    offset < 52 ||
    offset > buffer.byteLength ||
    (!v3 &&
      (word(6) !== bitsPerPixel || word(5) !== buffer.byteLength - offset))
  )
    throw new RangeError("Invalid PVR payload header.");
  const faces = Array.from({ length: count }, (): PvrMip[] => []);
  for (let mip = 0; mip < levels; mip++) {
    const w = Math.max(1, width / 2 ** mip),
      h = Math.max(1, height / 2 ** mip);
    const size =
      8 * Math.max(2, w / (bitsPerPixel === 2 ? 8 : 4)) * Math.max(2, h / 4);
    for (const face of faces) {
      if (size > buffer.byteLength - offset)
        throw new RangeError("Truncated PVRTC mip payload.");
      face.push({
        width: w,
        height: h,
        data: new Uint8Array(buffer, offset, size),
      });
      offset += size;
    }
  }
  if (offset !== buffer.byteLength)
    throw new RangeError("Unexpected trailing PVR data.");
  return {
    width,
    height,
    bitsPerPixel,
    alpha,
    faces,
    colorSpace: v3 && word(4) === 1 ? "srgb" : "linear",
  };
}

/** Loads PVRTC1 RGB and RGBA textures from PVR v2/v3, including cubemaps and mip chains. */
export function createPvrLoader(
  options: { maximumBytes?: number } = {},
): AssetLoader<PvrTexture> {
  const maximum = options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES;
  if (!Number.isSafeInteger(maximum) || maximum < 1)
    throw new RangeError("Invalid PVR file size limit.");
  const loader: AssetLoader<PvrTexture> = {
    name: "pvr",
    async load(response) {
      const buffer = await readBoundedBytes(response, maximum, () => {
        throw new RangeError("Invalid PVR file size.");
      });
      return parsePvr(buffer, { maximumBytes: maximum });
    },
  };
  loader.load = checkedLoad(loader.name, loader.load.bind(loader), {
    maximumBytes: maximum,
  });
  return loader;
}
