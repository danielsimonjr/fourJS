import {
  createRgbeLoader,
  createTextureLoader,
  DEFAULT_MAXIMUM_BYTES,
  type AssetLoader,
  type AssetManager,
  type AssetLoadOptions,
  type RgbeLoaderOptions,
  type TextureLoaderOptions,
} from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { packThreeCubeFaces, type ThreeCubeFace } from "./three-cube-faces.js";

/** Six source-image URLs use the authored +X, −X, +Y, −Y, +Z, −Z face order. RGBA decoders return top-first rows. */
export type CubeTextureLoadOptions = (
  | ({ format: "rgbe" } & RgbeLoaderOptions<"half" | "float">)
  | ({ format: "rgba8" } & Pick<
      TextureLoaderOptions,
      | "decode"
      | "probe"
      | "requireProbe"
      | "maximumDecodedBytes"
      | "maximumExpansionRatio"
      | "maximumWorkingBytes"
      | "colorSpace"
    >)
) & {
  /** Upper bound on the complete native RGBA8 or RGBA16F cube allocation. Defaults to 64 MiB. */
  maximumCubeBytes?: number;
};

/** Creates a reusable six-URL cube loader. The AssetManager owns each individual request until the complete cube has been copied. */
export function createCubeTextureLoader(options: CubeTextureLoadOptions) {
  const limit = options.maximumCubeBytes ?? DEFAULT_MAXIMUM_BYTES;
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new RangeError("maximumCubeBytes must be a positive safe integer.");
  const hdr = options.format === "rgbe";
  const loader: AssetLoader<ThreeCubeFace> =
    options.format === "rgbe"
      ? createRgbeLoader(options)
      : createTextureLoader({ ...options, flipY: false });
  return async (
    manager: Pick<AssetManager, "load" | "release">,
    urls: readonly string[],
    request?: AssetLoadOptions,
  ): Promise<Texture> => {
    if (urls.length !== 6)
      throw new RangeError(
        "Cube texture loading requires six nonempty face URLs.",
      );
    const faceUrls = [...urls];
    if (faceUrls.some((url) => typeof url !== "string" || !url.length))
      throw new RangeError(
        "Cube texture loading requires six nonempty face URLs.",
      );
    const results = await Promise.allSettled(
      faceUrls.map(async (url) => manager.load(url, loader, request)),
    );
    try {
      const faces = results.map((result) => {
        if (result.status === "rejected") throw result.reason;
        return result.value;
      });
      const data = packThreeCubeFaces(faces, limit);
      return new Texture({
        width: faces[0].width,
        height: faces[0].height,
        dimension: "cube",
        colorSpace:
          options.format === "rgba8"
            ? (options.colorSpace ?? "srgb")
            : "linear",
        format: hdr ? "rgba16float" : "rgba8unorm",
        mipmaps: !hdr,
        data,
      });
    } finally {
      results.forEach((result, i) => {
        if (result.status === "fulfilled") manager.release(faceUrls[i], loader);
      });
    }
  };
}
