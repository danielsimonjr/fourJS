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
  return {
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
        const [{ readJxl }, { convertFloat32ToLinearColorSpace }] =
          await Promise.all([
            import("hdrify/dist/jxl/readJxl.js"),
            import("hdrify/dist/color/convert.js"),
          ]);
        const source = readJxl(new Uint8Array(bytes), {
          maxPixels: Math.floor(
            Math.min(decoded, bytes.byteLength * ratio) / 8,
          ),
        });
        const { width, height } = source;
        const values = convertFloat32ToLinearColorSpace(
          source.data,
          width,
          height,
          source.linearColorSpace,
          "linear-rec709",
        );
        const metadata = source.metadata;
        let transfer = metadata?.transferFunction;
        if (metadata?.iccProfile instanceof Uint8Array) {
          const { interpretIccProfile } =
            await import("hdrify/dist/color/iccPolicy.js");
          transfer = interpretIccProfile(metadata.iccProfile, "JPEG XL").cicp
            ?.transferFunction;
        }
        // Absolute PQ and display-referred HLG are expressed relative to the decoder's peak.
        // Extended linear sRGB uses BT.2408 reference white (203 cd/m²).
        const peak = metadata?.linearReferenceWhiteNits;
        const scale =
          (transfer === "pq" || transfer === "hlg") && typeof peak === "number"
            ? peak / 203
            : 1;
        image = {
          width,
          height,
          pixels: Uint16Array.from(values, (v, i) =>
            encodeFloat16(i % 4 === 3 ? v : v * scale),
          ),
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
}
