import {
  resolveTextureRegionCopy,
  type Texture,
  type RenderTarget,
  type TextureRegionCopy,
} from "@fourjs/render";
import { GL, type GlFramebuffer, type GlTexture } from "./gl-program.js";
import { webglTargetResources } from "./target-resources.js";
import type { WebglRenderer } from "./webgl-renderer.js";

/** Blits an exact texel region between native texture mips, preserving prior framebuffer and scissor state. */
export function copyWebglTextureRegion(
  renderer: WebglRenderer,
  source: Texture,
  destination: Texture | RenderTarget,
  region?: TextureRegionCopy,
): void {
  const {
    sourceOrigin: [sx, sy, sz],
    destinationOrigin: [dx, dy, dz],
    extent: [w, h, depth],
    sourceMip,
    destinationMip,
  } = resolveTextureRegionCopy(source, destination, region);
  const [gl, targets, textures] = renderer[webglTargetResources]();
  if (!gl?.blitFramebuffer || !textures || renderer.contextLost)
    throw new Error("A live WebGL 2 texture copy context is required.");
  if (
    source.format === "rgba16float" &&
    !gl.getExtension?.("EXT_color_buffer_float")
  )
    throw new Error("HDR texture copies require EXT_color_buffer_float.");
  const destination2D =
    "colorTexture" in destination || destination.dimension === "2d";
  const layered = source.dimension !== "2d" || !destination2D;
  if (layered && !gl.framebufferTextureLayer)
    throw new Error("WebGL layered texture attachment unavailable.");
  const read = 0x8ca8,
    draw = 0x8ca9,
    scissor = 0x0c11;
  const prevRead = gl.getParameter(0x8caa) as GlFramebuffer | null,
    prevDraw = gl.getParameter(0x8ca6) as GlFramebuffer | null;
  const clipped = Boolean(gl.getParameter(scissor));
  const a = gl.createFramebuffer(),
    b = gl.createFramebuffer();
  try {
    const src = textures.acquireResource(source),
      dst =
        "colorTexture" in destination
          ? targets?.acquire(destination)
          : textures.acquireResource(destination);
    if (!src || !dst)
      throw new Error("Unable to acquire texture copy resources.");
    if (!a || !b)
      throw new Error("Unable to allocate texture copy framebuffers.");
    gl.bindFramebuffer(read, a);
    gl.bindFramebuffer(draw, b);
    if (clipped) gl.disable(scissor);
    const attach = (
      slot: number,
      texture: GlTexture,
      mip: number,
      layer: number,
      is2d: boolean,
    ) => {
      if (!is2d)
        gl.framebufferTextureLayer!(
          slot,
          GL.COLOR_ATTACHMENT0,
          texture,
          mip,
          layer,
        );
      else
        gl.framebufferTexture2D(
          slot,
          GL.COLOR_ATTACHMENT0,
          GL.TEXTURE_2D,
          texture,
          mip,
        );
      if (gl.checkFramebufferStatus(slot) !== GL.FRAMEBUFFER_COMPLETE)
        throw new Error("Incomplete texture copy framebuffer.");
    };
    for (let z = 0; z < depth; z++) {
      attach(read, src.texture, sourceMip, sz + z, source.dimension === "2d");
      attach(draw, dst.texture, destinationMip, dz + z, destination2D);
      gl.blitFramebuffer(
        sx,
        sy,
        sx + w,
        sy + h,
        dx,
        dy,
        dx + w,
        dy + h,
        GL.COLOR_BUFFER_BIT,
        GL.NEAREST,
      );
    }
  } finally {
    gl.bindFramebuffer(read, prevRead);
    gl.bindFramebuffer(draw, prevDraw);
    if (clipped) gl.enable(scissor);
    if (a) gl.deleteFramebuffer(a);
    if (b) gl.deleteFramebuffer(b);
  }
}
