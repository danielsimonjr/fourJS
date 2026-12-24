import {
  AssetManager,
  createTdsLoader,
  createTextureLoader,
  resolveAssetUri,
  type AbortSignalLike,
  type AssetLoader,
  type TextureLoaderOptions,
} from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { resolveModelResource } from "./resource-uri.js";
import { instantiateTds, type TdsInstance } from "./tds.js";

/** Model decoding, external image transport and platform texel decoding for a renderable 3DS scene. */
export interface TdsSceneLoaderOptions {
  model?: Parameters<typeof createTdsLoader>[0];
  images: TextureLoaderOptions;
  /** Override the containing model directory for relative texture filenames. */
  resourcePath?: string;
  /** Follow texture filenames that carry a scheme, host, root or drive. Refused by default. */
  allowAbsoluteUris?: boolean;
  /** Optional shared manager for URL rewriting, cache, credentials and transport limits. */
  imageManager?: Pick<AssetManager, "load" | "release">;
}

function abortSignal(value: unknown): AbortSignalLike | undefined {
  if (
    value &&
    typeof value === "object" &&
    "aborted" in value &&
    typeof value.aborted === "boolean" &&
    "addEventListener" in value &&
    typeof value.addEventListener === "function" &&
    "removeEventListener" in value &&
    typeof value.removeEventListener === "function"
  )
    return value as AbortSignalLike;
}

/** Loads a native 3DS scene, fetches referenced images relative to its document and owns the generated textures. */
export function createTdsSceneLoader(
  options: TdsSceneLoaderOptions,
): AssetLoader<TdsInstance> {
  const model = createTdsLoader(options.model);
  const imageLoader = createTextureLoader({
    ...options.images,
    minFilter: options.images.minFilter ?? "linear-mipmap-linear",
  });
  return {
    name: "3ds-scene",
    async load(response, url, context) {
      const data = await model.load(response, url, context);
      const manager = options.imageManager ?? new AssetManager();
      const directory = options.resourcePath
        ? resolveAssetUri(url, options.resourcePath.replace(/\/?$/, "/"))
        : url;
      const signal = abortSignal(context?.signal);
      const images = new Map<string, Map<"srgb" | "linear", Texture>>();
      let instance: TdsInstance | undefined;
      function dispose() {
        instance?.dispose();
        for (const variants of images.values())
          for (const texture of variants.values()) texture.dispose();
        images.clear();
      }
      try {
        instance = instantiateTds(data, (map, slot) => {
          const uri = resolveModelResource(
            directory,
            map.name.replaceAll("\\", "/"),
            options.allowAbsoluteUris,
            "texture",
          );
          let variants = images.get(uri);
          if (!variants) {
            variants = new Map<"srgb" | "linear", Texture>();
            images.set(uri, variants);
          }
          const colorSpace =
            slot === "diffuse"
              ? (options.images.colorSpace ?? "srgb")
              : "linear";
          let texture = variants.get(colorSpace);
          if (!texture) {
            texture = new Texture({
              width: 1,
              height: 1,
              data: new Uint8Array(4),
            });
            variants.set(colorSpace, texture);
          }
          return texture;
        });
        for (const [uri, variants] of images) {
          const image = await manager.load(uri, imageLoader, { signal });
          try {
            for (const [colorSpace, texture] of variants)
              texture.source = {
                width: image.width,
                height: image.height,
                data: image.data,
                colorSpace,
                filter: image.filter,
                minFilter: image.minFilter,
                wrap: image.wrap,
                wrapS: image.wrapS,
                wrapT: image.wrapT,
                mipmaps: image.mipmaps,
              };
          } finally {
            manager.release(uri, imageLoader);
          }
        }
        return { ...instance, dispose };
      } catch (error) {
        dispose();
        throw error;
      } finally {
        if (!options.imageManager && manager instanceof AssetManager)
          manager.dispose();
      }
    },
  };
}
