import {
  createKmzLoader,
  createColladaSceneLoader,
  createTextureDecoder,
  type AssetLoader,
  type ColladaScene,
  type KmzAsset,
  type ColladaTextureBinding,
  type TextureAsset,
  type TextureLoaderOptions,
} from "@fourjs/assets";
import {
  Texture,
  type TextureMinFilter,
  type TextureWrap,
} from "@fourjs/render";
import { instantiateCollada, type ColladaInstance } from "./collada.js";
import { requireRelativeReference } from "./resource-uri.js";

/** Image decoder and resolver for the COLLADA document's authored image URIs. */
export interface ColladaImageOptions extends TextureLoaderOptions {
  readImage: (uri: string) => Promise<Uint8Array>;
  /** Pass image URIs that carry a scheme, host, root or drive to `readImage`. Refused by default. */
  allowAbsoluteUris?: boolean;
}
function wrap(value: string | undefined): TextureWrap {
  if (value === "MIRROR" || value === "MIRRORED_REPEAT")
    return "mirrored-repeat";
  return value === "CLAMP" || value === "BORDER" || value === "NONE"
    ? "clamp-to-edge"
    : "repeat";
}
const filters = /* @__PURE__ */ new Map<string, TextureMinFilter>([
  ["NEAREST", "nearest"],
  ["LINEAR", "linear"],
  ["NEAREST_MIPMAP_NEAREST", "nearest-mipmap-nearest"],
  ["LINEAR_MIPMAP_NEAREST", "linear-mipmap-nearest"],
  ["NEAREST_MIPMAP_LINEAR", "nearest-mipmap-linear"],
  ["LINEAR_MIPMAP_LINEAR", "linear-mipmap-linear"],
]);
/** Decodes images used by native material instances and owns the resulting textures until disposal. */
export async function instantiateTexturedCollada(
  asset: ColladaScene,
  options: ColladaImageOptions,
): Promise<ColladaInstance> {
  const decode = createTextureDecoder({
    ...options,
    colorSpace: options.colorSpace ?? "srgb",
  });
  const variants = new Map<
    string,
    { texture: Texture; binding: ColladaTextureBinding }
  >();
  const decoded = new Map<string, TextureAsset>();
  let instance: ColladaInstance | undefined;
  function dispose() {
    instance?.dispose();
    for (const { texture } of variants.values()) texture.dispose();
    variants.clear();
  }
  try {
    instance = instantiateCollada(asset, (b) => {
      const key = JSON.stringify([
        b.uri,
        b.wrapS,
        b.wrapT,
        b.minFilter,
        b.magFilter,
      ]);
      let entry = variants.get(key);
      if (!entry) {
        entry = {
          texture: new Texture({
            width: 1,
            height: 1,
            data: new Uint8Array(4),
          }),
          binding: b,
        };
        variants.set(key, entry);
      }
      return entry.texture;
    });
    for (const { texture, binding: b } of variants.values()) {
      let image = decoded.get(b.uri);
      if (!image) {
        requireRelativeReference(
          "the COLLADA document",
          b.uri,
          options.allowAbsoluteUris,
          "image",
        );
        const bytes = await options.readImage(b.uri);
        image = await decode(Uint8Array.from(bytes).buffer, b.uri);
        decoded.set(b.uri, image);
      }
      const minFilter = filters.get(b.minFilter ?? "") ?? image.minFilter;
      texture.source = {
        width: image.width,
        height: image.height,
        data: image.data,
        colorSpace: image.colorSpace,
        wrapS: b.wrapS
          ? wrap(b.wrapS)
          : (image.wrapS ?? image.wrap ?? "repeat"),
        wrapT: b.wrapT
          ? wrap(b.wrapT)
          : (image.wrapT ?? image.wrap ?? "repeat"),
        filter:
          b.magFilter === "NEAREST"
            ? "nearest"
            : b.magFilter === "LINEAR"
              ? "linear"
              : image.filter,
        minFilter,
        mipmaps: image.mipmaps || minFilter?.includes("mipmap"),
      };
    }
    return { ...instance, dispose };
  } catch (error) {
    dispose();
    throw error;
  } finally {
    for (const image of decoded.values()) image.dispose();
  }
}
/** Archive decoding settings plus an optional platform image decoder. */
export interface KmzSceneLoaderOptions {
  model?: Parameters<typeof createKmzLoader>[0];
  images?: TextureLoaderOptions;
}
/** Loads native KMZ scene nodes and optionally decodes image resources directly from the archive. */
export function createKmzSceneLoader(
  options: KmzSceneLoaderOptions = {},
): AssetLoader<ColladaInstance> & {
  /** Builds the archive's native scene and decodes its referenced images. */
  parse(buffer: ArrayBuffer): Promise<ColladaInstance>;
} {
  const parser = createKmzLoader(options.model);
  function build(archive: KmzAsset) {
    return options.images
      ? instantiateTexturedCollada(archive.scene, {
          ...options.images,
          // The archive resolves every URI to one of its own entries.
          allowAbsoluteUris: true,
          readImage: (uri) => archive.readResource(uri),
        })
      : instantiateCollada(archive.scene);
  }
  return {
    name: "kmz-scene",
    async parse(buffer) {
      return build(await parser.parse(buffer));
    },
    async load(response, url, context) {
      return build(await parser.load(response, url, context));
    },
  };
}
/** Loads a standalone DAE as a renderable scene, resolving images relative to the document through the supplied callback. */
export function createNativeColladaLoader(
  options: {
    model?: Parameters<typeof createColladaSceneLoader>[0];
    images?: TextureLoaderOptions & {
      readImage: (uri: string, documentUrl: string) => Promise<Uint8Array>;
      /** Pass image URIs that carry a scheme, host, root or drive to `readImage`. Refused by default. */
      allowAbsoluteUris?: boolean;
    };
  } = {},
): AssetLoader<ColladaInstance> & {
  /** Builds a native scene from decoded XML and passes its document URL to image callbacks. */
  parse(xml: string, documentUrl?: string): Promise<ColladaInstance>;
} {
  const parser = createColladaSceneLoader(options.model);
  function build(asset: ColladaScene, url: string) {
    const images = options.images;
    return images
      ? instantiateTexturedCollada(asset, {
          ...images,
          readImage: (uri) => {
            requireRelativeReference(
              url,
              uri,
              images.allowAbsoluteUris,
              "image",
            );
            return images.readImage(uri, url);
          },
        })
      : instantiateCollada(asset);
  }
  return {
    name: "collada-native",
    async parse(xml, documentUrl = "") {
      return build(parser.parse(xml), documentUrl);
    },
    async load(response, url, context) {
      return build(await parser.load(response, url, context), url);
    },
  };
}
