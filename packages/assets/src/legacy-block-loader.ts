import { checkedLoad, decodeFailure } from "./decode-failure.js";
import {
  registerExtendedTextureFormats,
  type TextureBlockFormat,
} from "@fourjs/core";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";
import { readBoundedBytes } from "./bounded-body.js";

/** An authored 2D or cube texture, with concatenated cube faces in each mip. */
export interface BlockTextureAsset {
  readonly dimension: "2d" | "cube";
  readonly width: number;
  readonly height: number;
  readonly format: TextureBlockFormat;
  readonly colorSpace: "linear" | "srgb";
  readonly levels: readonly Uint8Array[];
}

/** Select one face or the full texture, all authored mips or just the base. */
export interface BlockTextureFileOptions {
  readonly face?: number;
  readonly mipmaps?: boolean;
  readonly maximumBytes?: number;
  readonly supportedFormats?: readonly string[];
}

/** Shared native format registration, encoded size checks and transport for legacy block containers. */
export function blockTextureFileLoader<T extends BlockTextureAsset>(
  name: string,
  {
    face,
    mipmaps = true,
    maximumBytes = DEFAULT_MAXIMUM_BYTES,
    supportedFormats,
  }: BlockTextureFileOptions,
  read: (input: ArrayBuffer, face: number | undefined, mipmaps: boolean) => T,
): AssetLoader<T> & { parse(input: ArrayBuffer): T } {
  if (
    !Number.isSafeInteger(maximumBytes) ||
    maximumBytes < 1 ||
    (face !== undefined && (!Number.isSafeInteger(face) || face < 0))
  )
    throw new RangeError("Invalid " + name + " file limit or face.");
  registerExtendedTextureFormats();
  function oversized(): never {
    throw new RangeError(name + " exceeds maximumBytes.");
  }
  function parse(encoded: ArrayBuffer) {
    if (encoded.byteLength > maximumBytes) oversized();
    const result = read(encoded, face, mipmaps);
    if (supportedFormats && !supportedFormats.includes(result.format))
      throw new RangeError("Unsupported " + name + " block format.");
    return result;
  }
  return {
    name,
    parse(encoded) {
      try {
        return parse(encoded);
      } catch (cause) {
        decodeFailure(name, cause, {
          maximumBytes,
          encodedBytes: encoded.byteLength,
        });
      }
    },
    load: checkedLoad(
      name,
      async (response) => {
        return parse(await readBoundedBytes(response, maximumBytes, oversized));
      },
      { maximumBytes },
    ),
  };
}
