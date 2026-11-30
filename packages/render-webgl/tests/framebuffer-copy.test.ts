import { expect, it, vi } from "vitest";
import { Rectangle2 } from "@fourjs/math";
import { RenderTarget, Texture } from "@fourjs/render";
import { copyWebglFramebufferToTexture, WebglRenderer } from "../src/index.js";
import { webglTargetResources } from "../src/target-resources.js";
import {
  RecordingCanvas,
  createRecordingGl,
} from "../../../tests/integration/helpers/recording-gl.js";
it("checks mip bounds and source compatibility before issuing the framebuffer copy", async () => {
  const { gl } = createRecordingGl(),
    renderer = new WebglRenderer();
  const texture = new Texture({
    width: 4,
    height: 4,
    mipmaps: true,
    role: "data",
  });
  const target = new RenderTarget({ width: 2, height: 2 });
  const copy = (opt?: Parameters<typeof copyWebglFramebufferToTexture>[2]) =>
    copyWebglFramebufferToTexture(renderer, texture, opt);
  expect(() => copy()).toThrow(/live/);
  await renderer.initialize({ canvas: new RecordingCanvas(gl) });
  const copyPixels = vi.fn();
  gl.copyTexSubImage2D = copyPixels;
  copy({ source: target, mipLevel: 1 });
  expect(copyPixels).toHaveBeenCalledWith(0x0de1, 1, 0, 0, 0, 0, 2, 2);
  expect(() => copy({ source: target })).toThrow(/source framebuffer/);
  expect(() =>
    copy({ source: target, region: new Rectangle2(0, 1, 2, 2) }),
  ).toThrow(/source framebuffer/);
  expect(() => copy({ mipLevel: 3 })).toThrow(/mip/);
  expect(() => copy({ region: new Rectangle2(0, 0, 5, 1) })).toThrow(
    /rectangle/,
  );
  const hdr = new RenderTarget({ width: 4, height: 4, format: "rgba16float" });
  expect(() => copy({ source: hdr })).toThrow(/component type/);
  const [, targets, textures] = renderer[webglTargetResources]();
  vi.spyOn(targets!, "acquire").mockReturnValueOnce(null);
  expect(() => copy({ source: target, mipLevel: 1 })).toThrow(/acquire source/);
  vi.spyOn(textures!, "acquireResource").mockReturnValueOnce(null);
  expect(() => copy({ source: null })).toThrow(/acquire destination/);
  // Only the default framebuffer inherits the canvas extent. An external read
  // FBO may be larger than the canvas drawing buffer.
  Object.defineProperties(gl, {
    drawingBufferWidth: { value: 2 },
    drawingBufferHeight: { value: 2 },
  });
  expect(() =>
    copy({ source: null, region: new Rectangle2(1, 0, 2, 1) }),
  ).toThrow(/source framebuffer/);
  expect(() =>
    copy({ source: null, region: new Rectangle2(0, 1, 1, 2) }),
  ).toThrow(/source framebuffer/);
  const getParameter = gl.getParameter.bind(gl);
  vi.spyOn(gl, "getParameter").mockImplementation((p) =>
    p === 0x8caa ? {} : getParameter(p),
  );
  copy();
  texture.dispose();
  expect(() => copy()).toThrow(/destination/);
  renderer.dispose();
  target.dispose();
  hdr.dispose();
});
