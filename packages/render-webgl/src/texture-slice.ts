import type { Rectangle2 } from "@fourjs/math";
import { registerEffectPipeline } from "./gl-effect.js";
import {
  textureSliceSize,
  validateReadbackRegion,
  validateTextureSliceCopy,
  type RenderTarget,
  type Renderer,
  type TextureSlice,
  type TextureSliceTarget,
} from "@fourjs/render";
import {
  GL,
  type GlTexture,
  type GlBuffer,
  type GlFramebuffer,
} from "./gl-program.js";
import { webglTargetResources } from "./target-resources.js";
import type { WebglRenderer } from "./webgl-renderer.js";

/** Copies a same-sized rendered frame to one array or volume mip slice, entirely on the GPU. */
export function copyWebglTextureSlice(
  renderer: WebglRenderer,
  source: RenderTarget,
  slice: TextureSlice,
): void {
  validateTextureSliceCopy(source, slice);
  const [gl, targets, textures] = renderer[webglTargetResources]();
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
      dst = textures.acquireResource(slice.texture);
    if (!src || !dst)
      throw new Error("Unable to acquire texture slice resources.");
    gl.bindFramebuffer(0x8ca8, src.framebuffer);
    gl.bindTexture(target, dst.texture);
    if (slice.texture.colorSpace === "srgb") {
      // An RGBA8 framebuffer and sRGB texture cannot use copyTexSubImage3D together.
      // Stage encoded bytes in a GPU buffer to keep the transfer exact and off the CPU.
      if (!gl.readPixels || !gl.texSubImage3D)
        throw new Error("WebGL pixel-buffer texture copies are unavailable.");
      const pack = 0x88eb,
        unpack = 0x88ec;
      const priorPack = gl.getParameter(0x88ed) as GlBuffer | null,
        priorUnpack = gl.getParameter(0x88ef) as GlBuffer | null;
      const buffer = gl.createBuffer();
      if (!buffer)
        throw new Error("Unable to allocate texture slice transfer buffer.");
      try {
        gl.bindBuffer(pack, buffer);
        gl.bufferData(pack, source.width * source.height * 4, 0x88e2);
        gl.readPixels(
          0,
          0,
          source.width,
          source.height,
          GL.RGBA,
          GL.UNSIGNED_BYTE,
          0,
        );
        gl.bindBuffer(pack, null);
        gl.bindBuffer(unpack, buffer);
        gl.texSubImage3D(
          target,
          slice.mipLevel ?? 0,
          0,
          0,
          slice.layer,
          source.width,
          source.height,
          1,
          GL.RGBA,
          GL.UNSIGNED_BYTE,
          0,
        );
      } finally {
        gl.bindBuffer(pack, priorPack);
        gl.bindBuffer(unpack, priorUnpack);
        gl.deleteBuffer(buffer);
      }
      return;
    }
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
  if (target.surface.colorSpace === "srgb") registerEffectPipeline();
  if (target.renderScene(renderer, root, views, interpolation))
    copyWebglTextureSlice(renderer, target.surface, target.slice);
}

/** Reads one texture subresource as native bottom-row-first RGBA bytes or floating-point values. */
export function readWebglTextureSlice(
  renderer: WebglRenderer,
  slice: TextureSlice,
  region?: Rectangle2,
): ArrayBuffer {
  const { width, height } = textureSliceSize(slice),
    [gl, , textures] = renderer[webglTargetResources]();
  if (
    !gl?.framebufferTextureLayer ||
    !gl.readPixels ||
    !textures ||
    renderer.contextLost
  )
    throw new Error("A live WebGL 2 texture readback context is required.");
  if (region) validateReadbackRegion(region, width, height);
  const readWidth = region?.width ?? width,
    readHeight = region?.height ?? height;
  const half = slice.texture.format === "rgba16float";
  if (half && !gl.getExtension?.("EXT_color_buffer_float"))
    throw new Error("Reading an HDR slice requires EXT_color_buffer_float.");
  const old = gl.getParameter(0x8caa) as GlFramebuffer | null,
    fbo = gl.createFramebuffer();
  if (!fbo) throw new Error("Unable to allocate slice readback framebuffer.");
  try {
    const texture = textures.acquireResource(slice.texture);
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
    const data = half
      ? new Float32Array(readWidth * readHeight * 4)
      : new Uint8Array(readWidth * readHeight * 4);
    gl.readPixels(
      region?.x ?? 0,
      region?.y ?? 0,
      readWidth,
      readHeight,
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
