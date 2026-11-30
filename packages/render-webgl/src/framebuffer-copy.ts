import {
  resolveFramebufferCopy,
  type FramebufferCopyRegion,
  type RenderTarget,
  type Texture,
} from "@fourjs/render";
import {
  GL,
  type GlFramebuffer,
  type GlTexture,
  type GlRenderbuffer,
} from "./gl-program.js";
import { webglTargetResources } from "./target-resources.js";
import type { WebglRenderer } from "./webgl-renderer.js";

/** Chooses the source framebuffer, its bottom-left rectangle, and destination mip. */
export interface WebglFramebufferCopyOptions extends FramebufferCopyRegion {
  /** Omit to use the active read framebuffer. Null selects the canvas drawing buffer. */
  source?: RenderTarget | null;
}

/** Copy framebuffer pixels directly to the bottom-left corner of a linear 2D texture mip. */
export function copyWebglFramebufferToTexture(
  renderer: WebglRenderer,
  destination: Texture,
  options: WebglFramebufferCopyOptions = {},
): void {
  const { source } = options;
  const { x, y, width, height, mipLevel } = resolveFramebufferCopy(
    destination,
    options,
    source,
  );
  const [gl, targets, textures] = renderer[webglTargetResources]();
  if (!gl?.copyTexSubImage2D || !targets || !textures || renderer.contextLost)
    throw new Error("A live WebGL2 framebuffer copy context is required.");
  const previousRead = gl.getParameter(0x8caa) as GlFramebuffer | null;
  const canvas = source === null || (source === undefined && !previousRead);
  const sourceWidth = canvas ? gl.drawingBufferWidth : undefined;
  const sourceHeight = canvas ? gl.drawingBufferHeight : undefined;
  if (
    (sourceWidth !== undefined && x + width > sourceWidth) ||
    (sourceHeight !== undefined && y + height > sourceHeight)
  )
    throw new RangeError("Copy rectangle exceeds the source framebuffer.");
  const previousDraw = gl.getParameter(0x8ca6) as GlFramebuffer | null;
  const previousTexture = gl.getParameter(0x8069) as GlTexture | null;
  const previousRenderbuffer = gl.getParameter(0x8ca7) as GlRenderbuffer | null;
  try {
    let read = previousRead;
    if (source === null) read = null;
    else if (source) {
      const record = targets.acquire(source);
      if (!record) throw new Error("Unable to acquire source framebuffer.");
      read = record.framebuffer;
    }
    const dst = textures.acquireResource(destination);
    if (!dst) throw new Error("Unable to acquire destination texture.");
    gl.bindFramebuffer(0x8ca8, read);
    gl.bindTexture(GL.TEXTURE_2D, dst.texture);
    gl.copyTexSubImage2D(GL.TEXTURE_2D, mipLevel, 0, 0, x, y, width, height);
  } finally {
    gl.bindFramebuffer(0x8ca8, previousRead);
    gl.bindFramebuffer(0x8ca9, previousDraw);
    gl.bindTexture(GL.TEXTURE_2D, previousTexture);
    gl.bindRenderbuffer(GL.RENDERBUFFER, previousRenderbuffer);
  }
}
