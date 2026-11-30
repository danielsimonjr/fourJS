import type { Rectangle2 } from "@fourjs/math";
import type { RenderTarget, Texture } from "@fourjs/render";
import {
  GL,
  type GlFramebuffer,
  type GlTexture,
  type GlRenderbuffer,
} from "./gl-program.js";
import { webglTargetResources } from "./target-resources.js";
import type { WebglRenderer } from "./webgl-renderer.js";

/** Chooses the source framebuffer, its bottom-left rectangle, and destination mip. */
export interface WebglFramebufferCopyOptions {
  /** Omit to use the active read framebuffer. Null selects the canvas drawing buffer. */
  source?: RenderTarget | null;
  /** Defaults to the destination mip dimensions from (0,0). */
  region?: Rectangle2;
  /** Allocated destination mip level. */
  mipLevel?: number;
}

/** Copy framebuffer pixels directly to the bottom-left corner of a linear 2D texture mip. */
export function copyWebglFramebufferToTexture(
  renderer: WebglRenderer,
  destination: Texture,
  options: WebglFramebufferCopyOptions = {},
): void {
  const { source, mipLevel = 0, region } = options;
  if (
    destination.disposed ||
    destination.dimension !== "2d" ||
    destination.colorSpace !== "linear" ||
    !["rgba8unorm", "rgba16float"].includes(destination.format)
  )
    throw new RangeError(
      "Framebuffer copies require a live linear RGBA 2D destination.",
    );
  if (
    !Number.isSafeInteger(mipLevel) ||
    mipLevel < 0 ||
    mipLevel >
      (destination.mipmaps
        ? Math.floor(Math.log2(Math.max(destination.width, destination.height)))
        : 0)
  )
    throw new RangeError("Destination mip is outside the texture allocation.");
  const mipWidth = Math.max(1, Math.floor(destination.width / 2 ** mipLevel)),
    mipHeight = Math.max(1, Math.floor(destination.height / 2 ** mipLevel));
  const { x = 0, y = 0, width = mipWidth, height = mipHeight } = region ?? {};
  if (
    ![x, y, width, height].every(Number.isSafeInteger) ||
    x < 0 ||
    y < 0 ||
    width < 1 ||
    height < 1 ||
    width > mipWidth ||
    height > mipHeight
  )
    throw new RangeError("Invalid framebuffer copy rectangle.");
  const [gl, targets, textures] = renderer[webglTargetResources]();
  if (!gl?.copyTexSubImage2D || !targets || !textures || renderer.contextLost)
    throw new Error("A live WebGL2 framebuffer copy context is required.");
  const previousRead = gl.getParameter(0x8caa) as GlFramebuffer | null;
  const canvas = source === null || (source === undefined && !previousRead);
  const sourceWidth =
    source?.width ?? (canvas ? gl.drawingBufferWidth : undefined);
  const sourceHeight =
    source?.height ?? (canvas ? gl.drawingBufferHeight : undefined);
  if (
    (sourceWidth !== undefined && x + width > sourceWidth) ||
    (sourceHeight !== undefined && y + height > sourceHeight)
  )
    throw new RangeError("Copy rectangle exceeds the source framebuffer.");
  if (
    source &&
    (source.disposed ||
      (source.format === "rgba16float") !==
        (destination.format === "rgba16float"))
  )
    throw new RangeError(
      "Framebuffer copy requires a live source with matching component type.",
    );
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
