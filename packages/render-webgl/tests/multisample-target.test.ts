import { expect, it, vi } from "vitest";
import { RenderTarget } from "@fourjs/render";
import { GL, type WebglContext } from "../src/gl-program.js";
import { RenderTargetCache } from "../src/gl-render-target.js";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";

it("checks the exact color and depth sample counts and releases draw and resolve storage", () => {
  const gl = createRecordingGl().gl as WebglContext;
  const cache = new RenderTargetCache(gl, true);
  const target = new RenderTarget({
    width: 4,
    height: 2,
    samples: 4,
    stencil: true,
    format: "rgba16float",
  });
  expect(() => cache.acquire(target)).toThrow(/unavailable/);
  const storage = vi.fn(),
    blit = vi.fn();
  gl.renderbufferStorageMultisample = storage;
  gl.blitFramebuffer = blit;
  gl.getExtension = () => ({});
  gl.getInternalformatParameter = vi.fn((_, fmt) =>
    fmt === GL.RGBA16F ? [4] : [2],
  );
  expect(() => cache.acquire(target)).toThrow(/unavailable/);
  gl.getInternalformatParameter = () => new Int32Array([4, 2]);
  const destroy = vi.spyOn(gl, "deleteRenderbuffer");
  vi.spyOn(gl, "getParameter").mockReturnValue(true);
  const record = cache.acquire(target)!;
  expect(record.multisample?.framebuffer).not.toBe(record.framebuffer);
  expect(record.multisample?.stencil).toBe(true);
  expect(storage).toHaveBeenCalledWith(
    GL.RENDERBUFFER,
    4,
    GL.DEPTH32F_STENCIL8,
    4,
    2,
  );
  record.multisample!.resolve();
  expect(blit).toHaveBeenCalledWith(
    0,
    0,
    4,
    2,
    0,
    0,
    4,
    2,
    GL.COLOR_BUFFER_BIT,
    GL.NEAREST,
  );
  target.resize(2, 2);
  cache.acquire(target);
  expect(destroy).toHaveBeenCalledTimes(2);
  target.dispose();
  cache.acquire(target);
  expect(destroy).toHaveBeenCalledTimes(4);
});
it("releases incomplete multisample allocations before a successful retry", () => {
  const gl = createRecordingGl().gl as WebglContext;
  const cache = new RenderTargetCache(gl);
  const target = new RenderTarget({ width: 2, height: 2, samples: 4 });
  gl.renderbufferStorageMultisample = vi.fn();
  gl.blitFramebuffer = vi.fn();
  gl.getInternalformatParameter = () => [4];
  vi.spyOn(gl, "createRenderbuffer").mockReturnValueOnce(null);
  expect(cache.acquire(target)).toBeNull();
  vi.spyOn(gl, "checkFramebufferStatus")
    .mockReturnValueOnce(GL.FRAMEBUFFER_COMPLETE)
    .mockReturnValueOnce(0);
  expect(cache.acquire(target)).toBeNull();
  expect(cache.acquire(target)?.multisample).toBeDefined();
  cache.dispose();
  target.dispose();
});

it("limits the exact sample counts separately for plain, floating and stencil depth", () => {
  const gl = createRecordingGl().gl as WebglContext;
  gl.renderbufferStorageMultisample = vi.fn();
  gl.blitFramebuffer = vi.fn();
  const sampleCounts = vi.fn(() => [4]);
  gl.getInternalformatParameter = sampleCounts;
  gl.getExtension = () => null;
  const target = new RenderTarget({
    width: 1,
    height: 1,
    samples: 4,
    depth: false,
  });
  const cache = new RenderTargetCache(gl);
  const surface = cache.acquire(target)!.multisample!;
  vi.spyOn(gl, "getParameter").mockReturnValue(false);
  const disable = vi.spyOn(gl, "disable");
  surface.resolve();
  expect(disable).not.toHaveBeenCalled();
  const hdr = new RenderTarget({
    width: 1,
    height: 1,
    samples: 4,
    format: "rgba16float",
  });
  expect(() => cache.acquire(hdr)).toThrow(/format/);
  const stencil = new RenderTarget({
    width: 1,
    height: 1,
    samples: 4,
    stencil: true,
  });
  cache.acquire(stencil);
  expect(sampleCounts).toHaveBeenCalledWith(
    GL.RENDERBUFFER,
    GL.DEPTH24_STENCIL8,
    0x80a9,
  );
  const depth = new RenderTarget({ width: 1, height: 1, samples: 4 });
  const reversed = new RenderTargetCache(gl, true);
  reversed.acquire(depth);
  expect(sampleCounts).toHaveBeenCalledWith(
    GL.RENDERBUFFER,
    GL.DEPTH_COMPONENT32F,
    0x80a9,
  );
  target.dispose();
  hdr.dispose();
  stencil.dispose();
  depth.dispose();
  cache.dispose();
  reversed.dispose();
});
