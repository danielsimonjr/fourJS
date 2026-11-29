import { DEFAULT_MAXIMUM_BYTES } from "./asset-manager.js";
import {
  resolveGlobalTextDecoder,
  type TextDecodeLike,
} from "./content-hash.js";

/** Common configuration for native mesh decoders. */
export interface MeshLoaderOptions {
  /** Maximum file size in bytes. Defaults to 64 MiB. */
  readonly maximumBytes?: number;
  /** Maximum bytes of typed attribute storage during decode. Defaults to 64 MiB. */
  readonly maximumDecodedBytes?: number;
  /** UTF-8 decode override for environments without TextDecoder. */
  readonly decodeText?: TextDecodeLike;
}

/** Captures byte limits and the text decoder when constructing a loader. */
export function meshLoaderSettings(options: MeshLoaderOptions, format: string) {
  const maximumBytes = options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES;
  const maximumDecodedBytes =
    options.maximumDecodedBytes ?? DEFAULT_MAXIMUM_BYTES;
  for (const limit of [maximumBytes, maximumDecodedBytes])
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new RangeError(
        format + " byte limits must be positive safe integers.",
      );
  return {
    maximumBytes,
    maximumDecodedBytes,
    decode: options.decodeText ?? resolveGlobalTextDecoder(),
  };
}

/** Decodes a unit-range sRGB source channel to linear light. */
export function linearMeshChannel(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}
