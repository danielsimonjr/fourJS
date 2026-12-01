import { GL, type WebglContext, type GlFramebuffer } from "./gl-program.js";
import type { RenderTargetRecord } from "./gl-render-target.js";

const drawFramebuffer = 0x8ca9;
/** Creates and binds a draw framebuffer for multiple already-allocated color surfaces. The caller owns the handle. */
export function bindColorFramebuffer(
  gl: WebglContext,
  records: readonly RenderTargetRecord[],
): GlFramebuffer {
  if (!gl.drawBuffers) throw new Error("WebGL 2 draw buffers unavailable.");
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) throw new Error("Unable to allocate draw framebuffer.");
  try {
    gl.bindFramebuffer(drawFramebuffer, framebuffer);
    const buffers = records.map((r, i) => {
      const location = GL.COLOR_ATTACHMENT0 + i;
      if (r.multisample)
        gl.framebufferRenderbuffer(
          drawFramebuffer,
          location,
          GL.RENDERBUFFER,
          r.multisample.color,
        );
      else
        gl.framebufferTexture2D(
          drawFramebuffer,
          location,
          GL.TEXTURE_2D,
          r.texture,
          0,
        );
      return location;
    });
    gl.drawBuffers(buffers);
    if (gl.checkFramebufferStatus(drawFramebuffer) !== GL.FRAMEBUFFER_COMPLETE)
      throw new Error("Incomplete color attachment framebuffer.");
    return framebuffer;
  } catch (error) {
    gl.deleteFramebuffer(framebuffer);
    throw error;
  }
}
