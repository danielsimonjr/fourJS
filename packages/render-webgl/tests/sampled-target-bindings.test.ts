import { expect, it, vi } from "vitest";
import { RenderTarget } from "@fourjs/render";
import { GL, type WebglContext } from "../src/gl-program.js";
import { RenderTargetCache } from "../src/gl-render-target.js";
import { TextureCache } from "../src/gl-texture.js";
import { resolveTexture } from "../src/resolve-texture.js";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";

it.each([1, 4] as const)(
  "keeps the active draw intact when sampling a %ix target",
  (samples) => {
    const gl = createRecordingGl().gl as WebglContext;
    gl.renderbufferStorageMultisample = vi.fn();
    gl.blitFramebuffer = vi.fn();
    gl.getInternalformatParameter = () => new Int32Array([4, 2]);
    const targets = new RenderTargetCache(gl);
    const textures = new TextureCache(gl);
    const active = new RenderTarget({ width: 6, height: 4, samples: 4 });
    const output = targets.acquire(active)!;
    const read = output.framebuffer;
    const draw = output.multisample!.framebuffer;
    const texture = gl.createTexture();
    const depth = gl.createRenderbuffer();
    const bindings = new Map<number, unknown>([
      [0x8caa, read],
      [0x8ca6, draw],
      [0x8069, texture],
      [0x8ca7, depth],
    ]);
    const queries = vi
      .spyOn(gl, "getParameter")
      .mockImplementation((key) => bindings.get(key));
    gl.bindFramebuffer = (kind, value) => {
      if (kind === GL.FRAMEBUFFER || kind === 0x8ca8)
        bindings.set(0x8caa, value);
      if (kind === GL.FRAMEBUFFER || kind === 0x8ca9)
        bindings.set(0x8ca6, value);
    };
    gl.bindTexture = (_, value) => {
      bindings.set(0x8069, value);
    };
    gl.bindRenderbuffer = (_, value) => {
      bindings.set(0x8ca7, value);
    };
    const check = () => {
      expect(bindings.get(0x8ca6)).toBe(draw);
      expect(bindings.get(0x8caa)).toBe(read);
      expect(bindings.get(0x8069)).toBe(texture);
      expect(bindings.get(0x8ca7)).toBe(depth);
    };
    const source = new RenderTarget({ width: 4, height: 3, samples });
    const sample = () =>
      resolveTexture(textures, targets, active, source.colorTexture);
    const initial = sample();
    expect(initial).not.toBeNull();
    check();
    queries.mockClear();
    expect(sample()).toBe(initial);
    expect(queries).not.toHaveBeenCalled();
    source.resize(8, 6);
    expect(sample()).not.toBe(initial);
    check();
    source.resize(16, 12);
    vi.spyOn(gl, "checkFramebufferStatus").mockReturnValueOnce(0);
    expect(sample()).toBeNull();
    check();
    expect(sample()).not.toBeNull();
    check();
  },
);
