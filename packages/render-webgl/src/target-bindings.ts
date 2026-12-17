import {
  GL,
  type GlFramebuffer,
  type GlRenderbuffer,
  type GlTexture,
  type WebglContext,
} from "./gl-program.js";

/** Save the bindings that target allocation changes. Read and draw can use different framebuffers. */
export function saveTargetBindings(gl: WebglContext): () => void {
  const read = gl.getParameter(0x8caa) as GlFramebuffer | null;
  const draw = gl.getParameter(0x8ca6) as GlFramebuffer | null;
  const texture = gl.getParameter(0x8069) as GlTexture | null;
  const renderbuffer = gl.getParameter(0x8ca7) as GlRenderbuffer | null;
  return () => {
    gl.bindFramebuffer(0x8ca8, read);
    gl.bindFramebuffer(0x8ca9, draw);
    gl.bindTexture(GL.TEXTURE_2D, texture);
    gl.bindRenderbuffer(GL.RENDERBUFFER, renderbuffer);
  };
}
