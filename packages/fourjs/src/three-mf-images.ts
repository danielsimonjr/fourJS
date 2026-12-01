import {
  createTextureDecoder,
  type TextureAsset,
  type TextureLoaderOptions,
  type ThreeMfAsset,
  type ThreeMfTexture,
} from "@fourjs/assets";
import { Texture, type TextureWrap } from "@fourjs/render";
import { instantiateThreeMf, type ThreeMfInstance } from "./three-mf.js";

function wrap(style: string): TextureWrap {
  if (style === "mirror") return "mirrored-repeat";
  return style === "clamp" || style === "none" ? "clamp-to-edge" : "repeat";
}

/** Builds a printable 3MF scene and decodes its referenced PNG and JPEG parts with their authored sampler settings. */
export async function instantiateTexturedThreeMf(
  asset: ThreeMfAsset,
  options: TextureLoaderOptions,
): Promise<ThreeMfInstance> {
  const decode = createTextureDecoder({
    ...options,
    colorSpace: options.colorSpace ?? "srgb",
  });
  const owned = new Map<ThreeMfTexture, Texture>();
  const images = new Map<string, TextureAsset>();
  let build: ThreeMfInstance | undefined;
  function dispose() {
    build?.dispose();
    for (const texture of owned.values()) texture.dispose();
    owned.clear();
  }
  try {
    build = instantiateThreeMf(asset, (resource) => {
      const texture = new Texture({
        width: 1,
        height: 1,
        data: new Uint8Array(4),
      });
      owned.set(resource, texture);
      return texture;
    });
    for (const [resource, texture] of owned) {
      let image = images.get(resource.path);
      if (!image) {
        image = await decode(
          Uint8Array.from(resource.data).buffer,
          resource.path,
        );
        images.set(resource.path, image);
      }
      const nearest = resource.filter === "nearest";
      const mipmaps = !nearest && resource.filter !== "linear";
      texture.source = {
        width: image.width,
        height: image.height,
        data: image.data,
        colorSpace: image.colorSpace,
        wrapS: wrap(resource.tileStyleU),
        wrapT: wrap(resource.tileStyleV),
        filter: nearest ? "nearest" : "linear",
        minFilter: mipmaps
          ? "linear-mipmap-linear"
          : nearest
            ? "nearest"
            : "linear",
        mipmaps,
      };
    }
    return { ...build, dispose };
  } catch (error) {
    dispose();
    throw error;
  } finally {
    for (const image of images.values()) image.dispose();
  }
}
