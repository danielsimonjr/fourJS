import { ArrayTexture } from "./array-texture.js";
import { RenderTarget } from "./render-target.js";
import { Texture, type TextureSource } from "./texture.js";

/** Copies a CPU texture descriptor. Texel bytes are shared by default as in r187; opt into independent storage for future edits. */
export function copyTextureSource(
  source: TextureSource,
  copyTexels = false,
): TextureSource {
  const bytes = (view: Uint8Array) => (copyTexels ? view.slice() : view);
  return {
    ...source,
    ...(source.data && { data: bytes(source.data) }),
    ...(source.levels && { levels: source.levels.map(bytes) }),
    ...(source.cubeMips && { cubeMips: source.cubeMips.map(bytes) }),
    ...(source.radianceMips && {
      radianceMips: source.radianceMips.map(bytes),
    }),
  };
}

/** Creates an independently disposable GPU resource from CPU storage, retaining sparse update support for array textures.
 * Supply a host texture's CPU descriptor to snapshot a captured frame. Host listeners and GPU attachments belong to their original resource.
 */
export function cloneDataTexture(
  source: TextureSource,
  copyTexels = false,
): Texture {
  const copied = copyTextureSource(source, copyTexels);
  return copied.dimension === "array"
    ? new ArrayTexture({ ...copied, depth: copied.depth! })
    : new Texture(copied);
}

/** Duplicates the target's dimensions, formats, sample count and attachment configuration. Its new GPU images start empty. */
export function cloneRenderTarget(target: RenderTarget): RenderTarget {
  if (target.disposed)
    throw new Error("Cannot clone a disposed render target.");
  return new RenderTarget({
    width: target.width,
    height: target.height,
    format: target.format,
    filter: target.filter,
    depth: target.depth,
    depthTexture: target.depthTexture,
    stencil: target.stencil,
    colorSpace: target.colorSpace,
    samples: target.samples,
  });
}
