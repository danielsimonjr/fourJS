import { expect, it, vi } from "vitest";
import { Texture, RenderTarget } from "@fourjs/render";
import { copyWebglTextureRegion } from "../src/texture-region-copy.ts";
import { webglTargetResources } from "../src/target-resources.ts";
it("restores split framebuffer bindings and scissor state when attachment or allocation fails", () => {
  const a = new Texture({ width: 2, height: 2 }),
    b = new Texture({ width: 2, height: 2 });
  const gl = {
    blitFramebuffer: vi.fn(),
    getParameter: (n) => (n === 0xc11 ? true : n),
    createFramebuffer: vi.fn(() => ({})),
    bindFramebuffer: vi.fn(),
    deleteFramebuffer: vi.fn(),
    disable: vi.fn(),
    enable: vi.fn(),
    framebufferTexture2D: vi.fn(),
    checkFramebufferStatus: vi.fn(() => 0x8cd5),
  };
  const cache = { acquireResource: vi.fn(() => ({ texture: {} })) };
  const r = { [webglTargetResources]: () => [gl, null, cache] };
  const run = () => copyWebglTextureRegion(r, a, b);
  const target = new RenderTarget({ width: 8, height: 8 });
  expect(() => copyWebglTextureRegion(r, a, target)).toThrow(/acquire/);
  const color = {};
  const rr = {
    [webglTargetResources]: () => [
      gl,
      { acquire: () => ({ texture: color, colorTexture: color }) },
      cache,
    ],
  };
  copyWebglTextureRegion(rr, a, target);
  target.dispose();
  run();
  expect(gl.enable).toHaveBeenCalledWith(0xc11);
  gl.checkFramebufferStatus.mockReturnValueOnce(0);
  expect(run).toThrow(/Incomplete/);
  gl.createFramebuffer.mockReturnValueOnce(null);
  expect(run).toThrow(/allocate/);
  gl.createFramebuffer.mockReturnValueOnce({}).mockReturnValueOnce(null);
  expect(run).toThrow(/allocate/);
  expect(gl.bindFramebuffer).toHaveBeenCalledWith(0x8ca8, 0x8caa);
  expect(gl.bindFramebuffer).toHaveBeenCalledWith(0x8ca9, 0x8ca6);
  cache.acquireResource.mockReturnValueOnce(null);
  expect(run).toThrow(/acquire/);
  r.contextLost = true;
  expect(run).toThrow(/live/);
  r.contextLost = false;
  const layered = new Texture({
    width: 2,
    height: 2,
    dimension: "array",
    depth: 2,
  });
  expect(() => copyWebglTextureRegion(r, a, layered)).toThrow(/layered/);
  gl.framebufferTextureLayer = vi.fn();
  copyWebglTextureRegion(r, a, layered);
  expect(gl.framebufferTextureLayer).toHaveBeenCalled();
  const hdr = new Texture({ width: 1, height: 1, format: "rgba16float" }),
    other = new Texture({ width: 1, height: 1, format: "rgba16float" });
  expect(() => copyWebglTextureRegion(r, hdr, other)).toThrow(/EXT_color/);
  for (const x of [a, b, layered, hdr, other]) x.dispose();
});
