import { checkedLoad } from "./decode-failure.js";
import {
  registerExtendedTextureFormats,
  textureBlockLayouts,
  type TextureBlockFormat,
} from "@fourjs/core";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";
import { readBoundedBytes } from "./bounded-body.js";
import { parseKtx2 } from "./ktx2.js";
import { readKtx2Level } from "./ktx2-level.js";
import type { Ktx2ImageOptions } from "./ktx2-image.js";

/** Selects a native block-compressed cube face and/or array layer, preserving its full authored mip chain. */
export interface Ktx2BlockOptions extends Omit<Ktx2ImageOptions, "level"> {
  readonly supportedFormats?: readonly string[];
}

/** A native Texture source plus the material UV transform needed for the file’s original block orientation. */
export interface Ktx2BlockAsset {
  readonly width: number;
  readonly height: number;
  readonly format: TextureBlockFormat;
  readonly colorSpace: "linear" | "srgb";
  readonly levels: readonly Uint8Array[];
  readonly uvTransform: {
    readonly repeat: readonly [number, number];
    readonly offset: readonly [number, number];
  };
}

/** Loads precompressed BC, ETC2/EAC and ASTC images directly into engine-format mip chains. */
export function createKtx2BlockLoader(
  options: Ktx2BlockOptions = {},
): AssetLoader<Ktx2BlockAsset> {
  registerExtendedTextureFormats();
  const blockFormats = new Map<number, TextureBlockFormat>();
  for (const name of Object.keys(textureBlockLayouts) as TextureBlockFormat[]) {
    const [vk, , , , glSrgb] = textureBlockLayouts[name]!;
    blockFormats.set(vk, name);
    if (glSrgb) blockFormats.set(vk + 1, name);
  }
  const {
    face = 0,
    layer = 0,
    maximumBytes = DEFAULT_MAXIMUM_BYTES,
    maximumWorkingBytes = DEFAULT_MAXIMUM_BYTES,
  } = options;
  if (
    ![face, layer].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    ![maximumBytes, maximumWorkingBytes].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    )
  )
    throw new RangeError("Invalid KTX2 block image selection or limits.");
  const loader: AssetLoader<Ktx2BlockAsset> = {
    name: "ktx2-block",
    async load(response) {
      const encoded = await readBoundedBytes(response, maximumBytes, () => {
        throw new RangeError("KTX2 exceeds its encoded byte limit.");
      });
      const info = parseKtx2(encoded, { maximumWorkingBytes }),
        format = blockFormats.get(info.vkFormat);
      if (
        !format ||
        info.supercompression === "basislz" ||
        (options.supportedFormats && !options.supportedFormats.includes(format))
      )
        throw new RangeError("Unsupported KTX2 GPU block format.");
      const [vk, blockBytes, blockWidth, , , , , blockHeight = blockWidth] =
        textureBlockLayouts[format]!;
      const { width, height } = info,
        layers = Math.max(1, info.layerCount);
      if (
        info.typeSize !== 1 ||
        info.depth ||
        !height ||
        width % blockWidth ||
        height % blockHeight ||
        face >= info.faceCount ||
        layer >= layers ||
        info.levels.length > 1 + Math.floor(Math.log2(Math.max(width, height)))
      )
        throw new RangeError(
          "Invalid KTX2 GPU block image shape or selection.",
        );
      const orientation = info.orientation ?? "rd";
      if (!/^[lr][ud]$/.test(orientation))
        throw new RangeError("Invalid KTX2 block orientation.");
      const flipX = orientation[0] === "l",
        flipY = orientation[1] === "d";
      const levels: Uint8Array[] = [];
      let retained = encoded.byteLength;
      for (const [mip, entry] of info.levels.entries()) {
        const mipWidth = Math.max(1, Math.floor(width / 2 ** mip)),
          mipHeight = Math.max(1, Math.floor(height / 2 ** mip));
        const imageBytes =
            Math.ceil(mipWidth / blockWidth) *
            Math.ceil(mipHeight / blockHeight) *
            blockBytes,
          expected = imageBytes * layers * info.faceCount;
        const compressed = info.supercompression !== "none";
        if (
          !Number.isSafeInteger(expected) ||
          expected !== entry.uncompressedByteLength ||
          (!compressed && expected !== entry.byteLength)
        )
          throw new RangeError("Invalid KTX2 compressed block level size.");
        retained += imageBytes;
        if (
          retained + (compressed ? expected + entry.byteLength : 0) >
          maximumWorkingBytes
        )
          throw new RangeError("KTX2 blocks exceed the working byte limit.");
        const bytes = await readKtx2Level(
          encoded,
          entry,
          info.supercompression,
          expected,
          options.decompressZstd,
        );
        const start = (layer * info.faceCount + face) * imageBytes;
        levels.push(bytes.slice(start, start + imageBytes));
      }
      return {
        width,
        height,
        format,
        colorSpace: info.vkFormat !== vk ? "srgb" : "linear",
        levels,
        uvTransform: {
          repeat: [flipX ? -1 : 1, flipY ? -1 : 1],
          offset: [flipX ? 1 : 0, flipY ? 1 : 0],
        },
      };
    },
  };
  loader.load = checkedLoad(loader.name, loader.load.bind(loader), {
    maximumBytes,
    maximumWorkingBytes,
  });
  return loader;
}
