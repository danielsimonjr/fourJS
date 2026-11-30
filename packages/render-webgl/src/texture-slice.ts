import {
  textureSliceSize,
  validateTextureSliceCopy,
  type RenderTarget,
  type Renderer,
  type TextureSlice,
  type TextureSliceTarget,
} from "@fourjs/render";
import { GL, type GlTexture, type GlFramebuffer } from "./gl-program.js";
import { targetResources } from "./target-resources.js";
import type { WebglRenderer } from "./webgl-renderer.js";

/** Copies a same-sized rendered frame to one array or volume mip slice, entirely on the GPU. */
export function copyWebglTextureSlice(
  renderer: WebglRenderer,
  source: RenderTarget,
  slice: TextureSlice,
): void {
  validateTextureSliceCopy(source, slice);
  const { gl, targets, textures } = renderer[targetResources]();
  if (!gl?.copyTexSubImage3D || !targets || !textures || renderer.contextLost)
    throw new Error("A live WebGL 2 texture copy context is required.");
  const oldRead = gl.getParameter(0x8caa) as GlFramebuffer | null,
    oldDraw = gl.getParameter(0x8ca6) as GlFramebuffer | null;
  const binding = slice.texture.dimension === "array" ? 0x8c1d : 0x806a;
  const oldTexture = gl.getParameter(binding) as GlTexture | null;
  const target =
    slice.texture.dimension === "array" ? GL.TEXTURE_2D_ARRAY : GL.TEXTURE_3D;
  try {
    const src = targets.acquire(source),
      dst = textures.acquire(slice.texture);
    if (!src || !dst)
      throw new Error("Unable to acquire texture slice resources.");
    gl.bindFramebuffer(0x8ca8, src.framebuffer);
    gl.bindTexture(target, dst.texture);
    gl.copyTexSubImage3D(
      target,
      slice.mipLevel ?? 0,
      0,
      0,
      slice.layer,
      0,
      0,
      source.width,
      source.height,
    );
  } finally {
    gl.bindTexture(target, oldTexture);
    gl.bindFramebuffer(0x8ca8, oldRead);
    gl.bindFramebuffer(0x8ca9, oldDraw);
  }
}

/** Renders a normal scene and commits it to the selected array layer or volume slice. */
export function renderWebglTextureSlice(
  renderer: WebglRenderer,
  root: Parameters<Renderer["render"]>[0],
  views: Parameters<Renderer["render"]>[1],
  target: TextureSliceTarget,
  interpolation?: Parameters<Renderer["render"]>[2],
): void {
  validateTextureSliceCopy(target.surface, target.slice);
  if (!views.length) return;
  renderer.render(root, views, interpolation, target.surface);
  copyWebglTextureSlice(renderer, target.surface, target.slice);
}

/** Reads one texture subresource as native bottom-row-first RGBA bytes or floating-point values. */
export function readWebglTextureSlice(
  renderer: WebglRenderer,
  slice: TextureSlice,
): ArrayBuffer {
  const { width, height } = textureSliceSize(slice),
    { gl, textures } = renderer[targetResources]();
  if (
    !gl?.framebufferTextureLayer ||
    !gl.readPixels ||
    !textures ||
    renderer.contextLost
  )
    throw new Error("A live WebGL 2 texture readback context is required.");
  const old = gl.getParameter(0x8caa) as GlFramebuffer | null,
    fbo = gl.createFramebuffer();
  if (!fbo) throw new Error("Unable to allocate slice readback framebuffer.");
  try {
    const texture = textures.acquire(slice.texture);
    if (!texture) throw new Error("Unable to acquire slice texture.");
    gl.bindFramebuffer(0x8ca8, fbo);
    gl.framebufferTextureLayer(
      0x8ca8,
      GL.COLOR_ATTACHMENT0,
      texture.texture,
      slice.mipLevel ?? 0,
      slice.layer,
    );
    if (gl.checkFramebufferStatus(0x8ca8) !== GL.FRAMEBUFFER_COMPLETE)
      throw new Error("Incomplete texture slice framebuffer.");
    const half = slice.texture.format === "rgba16float",
      data = half
        ? new Float32Array(width * height * 4)
        : new Uint8Array(width * height * 4);
    gl.readPixels(
      0,
      0,
      width,
      height,
      GL.RGBA,
      half ? GL.FLOAT : GL.UNSIGNED_BYTE,
      data,
    );
    return data.buffer;
  } finally {
    gl.bindFramebuffer(0x8ca8, old);
    gl.deleteFramebuffer(fbo);
  }
}
