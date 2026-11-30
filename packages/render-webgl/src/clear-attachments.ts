import {
  validateAttachmentClear,
  type AttachmentClear,
  type RenderTarget,
} from "@fourjs/render";
import {
  GL,
  type GlFramebuffer,
  type GlTexture,
  type GlRenderbuffer,
} from "./gl-program.js";
import { webglTargetResources } from "./target-resources.js";
import type { WebglRenderer } from "./webgl-renderer.js";

/** Clear selected full target attachments, ignoring draw write masks and scissor. */
export function clearWebglTarget(
  renderer: WebglRenderer,
  target: RenderTarget,
  values: AttachmentClear,
): void {
  validateAttachmentClear(target, values);
  const { color, depth, stencil } = values;
  if (!color && depth === undefined && stencil === undefined) return;
  const [gl, targets] = renderer[webglTargetResources]();
  if (
    !gl ||
    !targets ||
    renderer.contextLost ||
    !gl.clearBufferfv ||
    !gl.clearBufferiv ||
    !gl.stencilMaskSeparate
  )
    throw new Error("WebGL2 attachment clear is unavailable.");
  const read = gl.getParameter(0x8caa) as GlFramebuffer | null,
    draw = gl.getParameter(0x8ca6) as GlFramebuffer | null;
  const texture = gl.getParameter(0x8069) as GlTexture | null,
    renderbuffer = gl.getParameter(0x8ca7) as GlRenderbuffer | null;
  const clipped = Boolean(gl.getParameter(GL.SCISSOR_TEST));
  const colorMask = color
    ? (gl.getParameter(0x0c23) as [boolean, boolean, boolean, boolean])
    : undefined;
  const depthMask = depth !== undefined && Boolean(gl.getParameter(0x0b72));
  const front = stencil === undefined ? 0 : Number(gl.getParameter(0x0b98)),
    back = stencil === undefined ? 0 : Number(gl.getParameter(0x8ca5));
  try {
    const record = targets.acquire(target);
    if (!record) throw new Error("Unable to acquire target for clear.");
    gl.bindFramebuffer(
      0x8ca9,
      record.multisample?.framebuffer ?? record.framebuffer,
    );
    if (clipped) gl.disable(GL.SCISSOR_TEST);
    if (color) {
      gl.colorMask(true, true, true, true);
      gl.clearBufferfv(0x1800, 0, Float32Array.from(color));
    }
    if (depth !== undefined) {
      gl.depthMask(true);
      gl.clearBufferfv(0x1801, 0, Float32Array.of(depth));
    }
    if (stencil !== undefined) {
      gl.stencilMask(255);
      gl.clearBufferiv(0x1802, 0, Int32Array.of(stencil));
    }
    if (color) record.multisample?.resolve();
  } finally {
    if (colorMask) gl.colorMask(...colorMask);
    if (depth !== undefined) gl.depthMask(depthMask);
    if (stencil !== undefined) {
      gl.stencilMaskSeparate(0x0404, front);
      gl.stencilMaskSeparate(0x0405, back);
    }
    if (clipped) gl.enable(GL.SCISSOR_TEST);
    gl.bindFramebuffer(0x8ca8, read);
    gl.bindFramebuffer(0x8ca9, draw);
    gl.bindTexture(GL.TEXTURE_2D, texture);
    gl.bindRenderbuffer(GL.RENDERBUFFER, renderbuffer);
  }
}
