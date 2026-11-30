import {
  OUTPUT_TRANSFORM_EFFECT,
  type ScreenEffectRenderer,
} from "./effect-pass.js";
import type { Renderer } from "./renderer.js";
import { RenderTarget, type RenderTargetOptions } from "./render-target.js";
import { isNormalizedByteFormat, Texture } from "./texture.js";

/** Selects one native array layer or volume Z slice at a mip level. */
export interface TextureSlice {
  readonly texture: Texture;
  readonly layer: number;
  readonly mipLevel?: number;
}

/** Resolves validated slice dimensions, including the shrinking depth of a 3D mip. */
export function textureSliceSize(slice: TextureSlice): {
  width: number;
  height: number;
} {
  const { texture, layer, mipLevel = 0 } = slice;
  const volume = texture.dimension === "3d";
  if (
    texture.disposed ||
    (!volume && texture.dimension !== "array") ||
    (texture.format !== "rgba16float" &&
      !isNormalizedByteFormat(texture.format))
  )
    throw new RangeError(
      "A texture slice requires a live uncompressed array or volume texture.",
    );
  const levels = texture.mipmaps
    ? 1 +
      Math.floor(
        Math.log2(
          Math.max(texture.width, texture.height, volume ? texture.depth : 1),
        ),
      )
    : 1;
  if (!Number.isSafeInteger(mipLevel) || mipLevel < 0 || mipLevel >= levels)
    throw new RangeError("Texture slice mip level is outside the allocation.");
  const divisor = 2 ** mipLevel;
  const depth = volume
    ? Math.max(1, Math.floor(texture.depth / divisor))
    : texture.depth;
  if (!Number.isSafeInteger(layer) || layer < 0 || layer >= depth)
    throw new RangeError("Texture slice layer is outside the selected mip.");
  return {
    width: Math.max(1, Math.floor(texture.width / divisor)),
    height: Math.max(1, Math.floor(texture.height / divisor)),
  };
}

/** Owns a reusable scene rendering surface for an array layer or volume slice. */
export class TextureSliceTarget {
  readonly surface: RenderTarget;
  private current: TextureSlice;
  private linearSurface?: RenderTarget;
  constructor(
    slice: TextureSlice,
    options: Pick<
      RenderTargetOptions,
      "depth" | "stencil" | "depthTexture" | "samples"
    > = {},
  ) {
    const size = textureSliceSize(slice);
    this.current = Object.freeze({ ...slice });
    this.surface = new RenderTarget({
      ...options,
      ...size,
      format: slice.texture.format === "rgba16float" ? "rgba16float" : "rgba8",
      colorSpace: slice.texture.colorSpace,
    });
  }
  /** Current destination; select a new layer or mip without reallocating a same-sized surface. */
  get slice(): TextureSlice {
    return this.current;
  }
  /** Selects another layer or mip of the same texture. The texture retains previously written slices. */
  select(layer: number, mipLevel = 0): void {
    const slice = { texture: this.current.texture, layer, mipLevel };
    const { width, height } = textureSliceSize(slice);
    if (this.surface.disposed)
      throw new Error("Texture slice target is disposed.");
    if (width !== this.surface.width || height !== this.surface.height)
      this.surface.resize(width, height);
    this.current = Object.freeze(slice);
  }
  /** Draws a scene to the reusable surface, encoding linear light before writing an sRGB destination. */
  renderScene(
    renderer: Renderer & ScreenEffectRenderer,
    root: Parameters<Renderer["render"]>[0],
    views: Parameters<Renderer["render"]>[1],
    interpolation?: Parameters<Renderer["render"]>[2],
  ): boolean {
    validateTextureSliceCopy(this.surface, this.slice);
    if (!views.length) return false;
    if (this.surface.colorSpace === "linear") {
      renderer.render(root, views, interpolation, this.surface);
    } else {
      this.linearSurface ??= new RenderTarget({
        width: this.surface.width,
        height: this.surface.height,
        depth: this.surface.depth,
        samples: this.surface.samples,
        stencil: this.surface.stencil,
        depthTexture: this.surface.depthTexture,
      });
      if (
        this.linearSurface.width !== this.surface.width ||
        this.linearSurface.height !== this.surface.height
      )
        this.linearSurface.resize(this.surface.width, this.surface.height);
      renderer.render(root, views, interpolation, this.linearSurface);
      renderer.renderEffect({
        kind: "effect",
        source: this.linearSurface.colorTexture,
        target: this.surface,
        effect: OUTPUT_TRANSFORM_EFFECT,
      });
    }
    return true;
  }
  /** Releases only the owned rendering surface. The array or volume texture belongs to the caller. */
  dispose(): void {
    this.linearSurface?.dispose();
    this.surface.dispose();
  }
}

/** Checks that a rendered image can be copied directly into the selected texture subresource. */
export function validateTextureSliceCopy(
  source: RenderTarget,
  slice: TextureSlice,
): void {
  const { width, height } = textureSliceSize(slice);
  const expected =
    slice.texture.format === "rgba16float" ? "rgba16float" : "rgba8";
  if (
    source.disposed ||
    source.width !== width ||
    source.height !== height ||
    source.format !== expected ||
    source.colorSpace !== slice.texture.colorSpace
  )
    throw new RangeError(
      "Texture slice copy requires matching live dimensions, format and color space.",
    );
}
