import { FourError } from "@fourjs/core";
import type { Rectangle2 } from "@fourjs/math";
import { validateReadbackRegion, type RenderTarget } from "@fourjs/render";
import {
  GL,
  type GlBuffer,
  type GlFramebuffer,
  type GlRenderbuffer,
  type GlSync,
  type GlTexture,
} from "./gl-program.js";
import { PICKING_GL, nextPoll } from "./gl-picking.js";
import { webglTargetResources } from "./target-resources.js";
import type { WebglRenderer } from "./webgl-renderer.js";

/** Readback rectangle in bottom-left texels and optional host AbortSignal. */
export interface AsyncPixelReadOptions {
  readonly region?: Rectangle2;
  readonly signal?: { readonly aborted: boolean; readonly reason?: unknown };
}

/** Queue a WebGL2 pixel-pack transfer, poll a GPU fence, and deliver tightly packed bottom-row-first RGBA components. */
export async function readWebglPixelsAsync(
  renderer: WebglRenderer,
  target: RenderTarget,
  options: AsyncPixelReadOptions = {},
): Promise<Uint8Array | Float32Array> {
  const [gl, targets] = renderer[webglTargetResources]();
  function checkActive(): void {
    if (options.signal?.aborted)
      throw options.signal.reason instanceof Error
        ? options.signal.reason
        : new Error("Pixel readback aborted.", {
            cause: options.signal.reason,
          });
    if (renderer.contextLost)
      throw new FourError(
        "CONTEXT_LOST",
        "WebGL context lost during pixel readback.",
      );
    if (renderer.disposed || target.disposed)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Pixel readback renderer or target is disposed.",
      );
  }
  checkActive();
  if (!gl || !targets)
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      "Pixel readback requires an initialized WebGL renderer.",
    );
  if (
    !gl.readPixels ||
    !gl.fenceSync ||
    !gl.clientWaitSync ||
    !gl.getBufferSubData ||
    !gl.deleteSync ||
    !gl.pixelStorei
  )
    throw new FourError(
      "UNSUPPORTED_GPU_FEATURE",
      "Asynchronous WebGL pixel transfers are unavailable.",
    );
  const region = options.region;
  if (region) validateReadbackRegion(region, target.width, target.height);
  const {
    x = 0,
    y = 0,
    width = target.width,
    height = target.height,
  } = region ?? {};
  const floating = target.format === "rgba16float";
  const result = floating
    ? new Float32Array(width * height * 4)
    : new Uint8Array(width * height * 4);
  const readFramebuffer = 0x8ca8,
    drawFramebuffer = 0x8ca9;
  const pack = PICKING_GL.PIXEL_PACK_BUFFER,
    packBinding = 0x88ed;
  const previousRead = gl.getParameter(0x8caa) as GlFramebuffer | null;
  const previousDraw = gl.getParameter(0x8ca6) as GlFramebuffer | null;
  const previousTexture = gl.getParameter(0x8069) as GlTexture | null;
  const previousRenderbuffer = gl.getParameter(0x8ca7) as GlRenderbuffer | null;
  const previousPack = gl.getParameter(packBinding) as GlBuffer | null;
  // PACK_ALIGNMENT, PACK_ROW_LENGTH, PACK_SKIP_PIXELS, PACK_SKIP_ROWS.
  const packParameters = [0x0d05, 0x0d02, 0x0d04, 0x0d03];
  const values = packParameters.map(
    (parameter) => gl.getParameter(parameter) as number,
  );
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error("Unable to allocate pixel-pack buffer.");
  let fence: GlSync | null = null;
  try {
    try {
      const record = targets.acquire(target);
      if (!record) throw new Error("Unable to acquire pixel readback target.");
      gl.bindFramebuffer(readFramebuffer, record.framebuffer);
      gl.bindBuffer(pack, buffer);
      gl.bufferData(pack, result.byteLength, PICKING_GL.STREAM_READ);
      for (const parameter of packParameters)
        gl.pixelStorei(parameter, parameter === packParameters[0] ? 1 : 0);
      gl.readPixels(
        x,
        y,
        width,
        height,
        GL.RGBA,
        floating ? GL.FLOAT : GL.UNSIGNED_BYTE,
        0,
      );
      fence = gl.fenceSync(PICKING_GL.SYNC_GPU_COMMANDS_COMPLETE, 0);
    } finally {
      gl.bindFramebuffer(readFramebuffer, previousRead);
      gl.bindFramebuffer(drawFramebuffer, previousDraw);
      gl.bindTexture(GL.TEXTURE_2D, previousTexture);
      gl.bindRenderbuffer(GL.RENDERBUFFER, previousRenderbuffer);
      gl.bindBuffer(pack, previousPack);
      for (let i = 0; i < values.length; i++)
        gl.pixelStorei(packParameters[i], values[i]);
    }
    if (!fence) throw new Error("Unable to create pixel readback fence.");
    let flags: number = PICKING_GL.SYNC_FLUSH_COMMANDS_BIT;
    for (;;) {
      checkActive();
      const status = gl.clientWaitSync(fence, flags, 0);
      if (
        status === PICKING_GL.ALREADY_SIGNALED ||
        status === PICKING_GL.CONDITION_SATISFIED
      )
        break;
      if (status !== PICKING_GL.TIMEOUT_EXPIRED)
        throw new Error("WebGL pixel readback fence failed.");
      flags = 0;
      await nextPoll();
    }
    // State may have changed on another draw while the fence was pending.
    const current = gl.getParameter(packBinding) as GlBuffer | null;
    try {
      gl.bindBuffer(pack, buffer);
      gl.getBufferSubData(pack, 0, result);
    } finally {
      gl.bindBuffer(pack, current);
    }
    return result;
  } finally {
    if (fence) gl.deleteSync(fence);
    gl.deleteBuffer(buffer);
  }
}
