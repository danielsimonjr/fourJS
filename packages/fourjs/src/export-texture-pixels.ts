import type { MaterialTexture } from "@fourjs/materials";

/** Bottom-up base-level RGBA8 texels in the original texture's color space. */
export interface ExportTexturePixels {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Decode a live compressed texture to RGBA8 for export using the requested size limit. */
export type DecompressTexture = (
  source: MaterialTexture,
  maxTextureSize: number,
) => ExportTexturePixels | PromiseLike<ExportTexturePixels>;

/** Register an exported texture binding to receive the decoded source pixels. */
export type DeferTexturePixels = (
  source: MaterialTexture,
  apply: (image: ExportTexturePixels) => void,
) => void;

/** Collects emitted bindings and converts each original texture once for this export. */
export function textureConversions(
  decompress: DecompressTexture | undefined,
  maxTextureSize: number,
  format: "glTF" | "USDZ",
) {
  if (!decompress) return;
  const uses = new Map<
    MaterialTexture,
    ((image: ExportTexturePixels) => void)[]
  >();
  const defer: DeferTexturePixels = (source, apply) => {
    const existing = uses.get(source);
    if (existing) existing.push(apply);
    else uses.set(source, [apply]);
  };
  return {
    defer,
    async resolve() {
      for (const [source, bindings] of uses) {
        if (source.disposed)
          throw new RangeError(
            format + " decompression requires a live source.",
          );
        const image = await decompress(source, maxTextureSize);
        if (
          source.disposed ||
          !image ||
          !Number.isSafeInteger(image.width) ||
          image.width < 1 ||
          !Number.isSafeInteger(image.height) ||
          image.height < 1 ||
          !(image.data instanceof Uint8Array) ||
          image.data.byteLength !== image.width * image.height * 4
        )
          throw new RangeError(
            format +
              " decompression requires a live source and tightly packed RGBA8 pixels with positive integer dimensions.",
          );
        for (const apply of bindings) apply(image);
      }
    },
  };
}
