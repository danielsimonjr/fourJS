import type { RenderTarget } from "@fourjs/render";
import {
  GL,
  type GlFramebuffer,
  type GlRenderbuffer,
  type WebglContext,
} from "./gl-program.js";

/** Native framebuffer and renderbuffers holding the samples retained between scene passes. */
export interface GlMultisampleSurface {
  readonly framebuffer: GlFramebuffer;
  readonly color: GlRenderbuffer;
  readonly width: number;
  readonly height: number;
  readonly stencil: boolean;
  resolve(this: void): void;
  dispose(): void;
}

/** Validate that every requested attachment supports the exact requested sample count. */
export function validateGlSamples(
  gl: WebglContext,
  target: RenderTarget,
  depthFormat: number,
): readonly number[] {
  const formats = [
    target.format === "rgba16float" ? GL.RGBA16F : GL.RGBA8,
  ] as number[];
  if (target.depth) formats.push(depthFormat);
  if (
    !gl.renderbufferStorageMultisample ||
    !gl.blitFramebuffer ||
    !formats.every((format) =>
      Array.from(
        gl.getInternalformatParameter?.(GL.RENDERBUFFER, format, 0x80a9) ?? [],
      ).includes(target.samples),
    )
  )
    throw new RangeError(
      "Requested WebGL multisample count is unavailable for the target attachments.",
    );
  return formats;
}

/** Allocate a multisample draw framebuffer that resolves into the existing sampled framebuffer. */
export function createGlMultisample(
  gl: WebglContext,
  target: RenderTarget,
  formats: readonly number[],
  destination: GlFramebuffer,
): GlMultisampleSurface | null {
  const { width, height, samples, stencil } = target;
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) return null;
  const buffers: GlRenderbuffer[] = [];
  const dispose = () => {
    gl.deleteFramebuffer(framebuffer);
    for (const buffer of buffers) gl.deleteRenderbuffer(buffer);
  };
  gl.bindFramebuffer(GL.FRAMEBUFFER, framebuffer);
  let complete = false;
  try {
    for (const [index, format] of formats.entries()) {
      const buffer = gl.createRenderbuffer();
      if (!buffer) return null;
      buffers.push(buffer);
      gl.bindRenderbuffer(GL.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample!(
        GL.RENDERBUFFER,
        samples,
        format,
        width,
        height,
      );
      gl.framebufferRenderbuffer(
        GL.FRAMEBUFFER,
        index === 0
          ? GL.COLOR_ATTACHMENT0
          : stencil
            ? GL.DEPTH_STENCIL_ATTACHMENT
            : GL.DEPTH_ATTACHMENT,
        GL.RENDERBUFFER,
        buffer,
      );
    }
    complete =
      gl.checkFramebufferStatus(GL.FRAMEBUFFER) === GL.FRAMEBUFFER_COMPLETE;
    if (!complete) return null;
  } finally {
    if (!complete) dispose();
    gl.bindRenderbuffer(GL.RENDERBUFFER, null);
    gl.bindFramebuffer(GL.FRAMEBUFFER, null);
  }
  return {
    framebuffer,
    color: buffers[0],
    width,
    height,
    stencil,
    dispose,
    resolve() {
      // blitFramebuffer obeys scissor; resolve the whole surface after the final view.
      const scissor = Boolean(gl.getParameter(GL.SCISSOR_TEST));
      if (scissor) gl.disable(GL.SCISSOR_TEST);
      try {
        gl.bindFramebuffer(0x8ca8, framebuffer);
        gl.bindFramebuffer(0x8ca9, destination);
        gl.blitFramebuffer!(
          0,
          0,
          width,
          height,
          0,
          0,
          width,
          height,
          GL.COLOR_BUFFER_BIT,
          GL.NEAREST,
        );
      } finally {
        if (scissor) gl.enable(GL.SCISSOR_TEST);
      }
    },
  };
}
