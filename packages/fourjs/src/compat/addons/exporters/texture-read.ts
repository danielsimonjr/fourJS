import {
  DataTexture,
  Data3DTexture,
  RGBAFormat,
  RedFormat,
  RGFormat,
  SRGBColorSpace,
  NoColorSpace,
} from "../../texture.js";
import {
  RenderTarget,
  WebGLCubeRenderTarget,
  type Target,
} from "../../render-target.js";
import type { WebGLRenderer } from "../../renderer.js";
import { checkRaster } from "../../image-utils.js";
import type { Ktx2Image } from "@fourjs/assets";

/** Only the asynchronous readback operation is needed from a renderer. */
export type TextureReader = Pick<WebGLRenderer, "readRenderTargetPixelsAsync">;

/** Obtain a validated numeric image or a bounded copy of a resolved 2D color target. */
export async function texturePixels(
  source: DataTexture | Data3DTexture | TextureReader,
  target?: Target,
): Promise<Ktx2Image> {
  if (source instanceof DataTexture || source instanceof Data3DTexture) {
    const image = source.image;
    if (!image?.data || source.disposed)
      throw new TypeError("Expected a live numeric texture with pixels.");
    source.validate();
    const channels =
      source.format === RGBAFormat
        ? 4
        : source.format === RGFormat
          ? 2
          : source.format === RedFormat
            ? 1
            : 0;
    if (!channels) throw new TypeError("Expected R, RG, or RGBA data.");
    return {
      width: image.width,
      height: image.height,
      ...(source instanceof Data3DTexture ? { depth: source.depth } : {}),
      channels,
      data: image.data,
      topRowFirst: source.flipY,
      colorSpace:
        source.colorSpace === SRGBColorSpace
          ? "srgb"
          : source.colorSpace === NoColorSpace
            ? "none"
            : "linear",
    };
  }
  if (
    !(target instanceof RenderTarget) ||
    target instanceof WebGLCubeRenderTarget ||
    target.layers ||
    target.native.disposed
  )
    throw new TypeError("Expected a live 2D render target.");
  const { width, height } = target;
  checkRaster(width, height, target.native.format === "rgba16float" ? 16 : 4);
  const data = await source.readRenderTargetPixelsAsync(
    target,
    0,
    0,
    width,
    height,
  );
  return {
    width,
    height,
    data,
    colorSpace: "linear",
    channels: 4,
    topRowFirst: false,
  };
}
