import { checkedLoad } from "./decode-failure.js";
import { readBoundedBytes } from "./bounded-body.js";
import { encodeFloat16 } from "@fourjs/core";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";
import { DEFAULT_MAXIMUM_EXPANSION_RATIO } from "./texture.js";
import { assertImageDecoderMemory } from "./image-memory.js";
import { nativeJxl } from "./jxl-native.js";
import { probeJxlSize } from "./jxl-size.js";

/** Encoded bytes, output half-float bytes and expansion limits, plus the preferred decoder. */
export interface JxlLoaderOptions {
  maximumBytes?: number;
  maximumDecodedBytes?: number;
  maximumExpansionRatio?: number;
  /** A hard heap cap cannot be enforced by either platform Canvas2D or the portable JS decoder. */
  maximumWorkingBytes?: number;
  decoder?: "auto" | "native" | "portable";
}
/** A linear sRGB texture source with straight RGBA half-floats in bottom-row-first order. */
export interface JxlTextureSource {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  readonly format: "rgba16float";
  readonly colorSpace: "linear";
  readonly filter: "linear";
}

/** Decodes the first displayed JPEG XL image, preserving highlights and applying source orientation and color management. */
export function createJxlLoader(
  options: JxlLoaderOptions = {},
): AssetLoader<JxlTextureSource> {
  assertImageDecoderMemory(createJxlLoader, options.maximumWorkingBytes, {
    loader: "jxl",
  });
  const encoded = options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES;
  const decoded = options.maximumDecodedBytes ?? DEFAULT_MAXIMUM_BYTES;
  const ratio =
    options.maximumExpansionRatio ?? DEFAULT_MAXIMUM_EXPANSION_RATIO;
  const decoder = options.decoder ?? "auto";
  if (
    ![encoded, decoded].every((n) => Number.isSafeInteger(n) && n > 0) ||
    !(ratio > 0)
  )
    throw new RangeError("Invalid JPEG XL byte or expansion limit.");
  const loader: AssetLoader<JxlTextureSource> = {
    name: "jxl",
    async load(response) {
      const bytes = await readBoundedBytes(response, encoded, () => {
        throw new RangeError("JPEG XL exceeds the encoded byte limit.");
      });

      const dims = probeJxlSize(new Uint8Array(bytes));
      const size = dims.width * dims.height * 8;
      if (
        !Number.isSafeInteger(size) ||
        size > decoded ||
        size > bytes.byteLength * ratio
      )
        throw new RangeError(
          "JPEG XL exceeds the decoded byte or expansion limit.",
        );
      let image =
        decoder === "portable" ? undefined : await nativeJxl(bytes, dims);
      if (!image) {
        if (decoder === "native")
          throw new Error(
            "Native JPEG XL with linear float16 HDR Canvas2D is unavailable.",
          );
        const { decodeJxl } = await import("./jxl-decode.js");
        const { width, height, data } = decodeJxl(
          new Uint8Array(bytes),
          Math.floor(Math.min(decoded, bytes.byteLength * ratio) / 8),
        );
        image = {
          width,
          height,
          pixels: Uint16Array.from(data, encodeFloat16),
        };
      }
      const { width, height, pixels } = image;
      const stride = width * 4;
      const row = new Uint16Array(stride);
      for (let y = 0; y < Math.floor(height / 2); y++) {
        const top = y * stride,
          bottom = (height - 1 - y) * stride;
        row.set(pixels.subarray(top, top + stride));
        pixels.copyWithin(top, bottom, bottom + stride);
        pixels.set(row, bottom);
      }
      return {
        width,
        height,
        data: new Uint8Array(
          pixels.buffer,
          pixels.byteOffset,
          pixels.byteLength,
        ),
        format: "rgba16float",
        colorSpace: "linear",
        filter: "linear",
      };
    },
  };
  loader.load = checkedLoad(loader.name, loader.load.bind(loader), {
    maximumBytes: encoded,
    maximumDecodedBytes: decoded,
    maximumExpansionRatio: ratio,
  });
  return loader;
}
