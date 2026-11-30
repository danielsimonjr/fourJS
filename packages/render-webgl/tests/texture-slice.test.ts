import { Rectangle2 } from "@fourjs/math";
import { expect, it, vi } from "vitest";
import { Texture, TextureSliceTarget, type Renderer } from "@fourjs/render";
import {
  WebglRenderer,
  copyWebglTextureSlice,
  renderWebglTextureSlice,
  readWebglTextureSlice,
} from "../src/index.js";
import { type WebglContext } from "../src/gl-program.js";
import { webglTargetResources } from "../src/target-resources.js";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
it("uses native storage, restores transient read attachments and releases failed pack buffers", async () => {
  const gl = createRecordingGl().gl as WebglContext,
    renderer = new WebglRenderer();
  const texture = new Texture({
      width: 2,
      height: 2,
      depth: 2,
      dimension: "array",
      colorSpace: "srgb",
    }),
    target = new TextureSliceTarget({ texture, layer: 1 });
  const vol = new Texture({
      width: 2,
      height: 2,
      depth: 2,
      dimension: "3d",
      format: "rgba16float",
    }),
    volume = new TextureSliceTarget({ texture: vol, layer: 1, mipLevel: 0 });
  const copy = () =>
      copyWebglTextureSlice(renderer, target.surface, target.slice),
    read = () => readWebglTextureSlice(renderer, target.slice);
  expect(copy).toThrow(/live/);
  expect(read).toThrow(/live/);
  await renderer.initialize({
    canvas: {
      width: 2,
      height: 2,
      getContext: () => gl,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  });
  gl.texImage3D = vi.fn();
  gl.getExtension = () => ({});
  gl.copyTexSubImage3D = vi.fn();
  gl.framebufferTextureLayer = vi.fn();
  try {
    expect(copy).toThrow(/pixel-buffer/);
    gl.readPixels = vi.fn();
    gl.texSubImage3D = vi.fn();
    copy();
    expect(read().byteLength).toBe(16);
    copyWebglTextureSlice(renderer, volume.surface, volume.slice);
    expect(readWebglTextureSlice(renderer, volume.slice).byteLength).toBe(64);
    const region = new Rectangle2(1, 0, 1, 2);
    expect(
      readWebglTextureSlice(renderer, volume.slice, region).byteLength,
    ).toBe(32);
    expect(gl.readPixels).toHaveBeenLastCalledWith(
      1,
      0,
      1,
      2,
      0x1908,
      0x1406,
      expect.any(Float32Array),
    );
    expect(() =>
      readWebglTextureSlice(renderer, volume.slice, new Rectangle2(1, 1, 2, 1)),
    ).toThrow(RangeError);

    vi.spyOn(gl, "createBuffer").mockReturnValueOnce(null);
    expect(copy).toThrow(/transfer buffer/);
    vi.spyOn(gl, "createFramebuffer").mockReturnValueOnce(null);
    expect(read).toThrow(/readback framebuffer/);
    vi.spyOn(gl, "checkFramebufferStatus").mockReturnValueOnce(0);
    expect(read).toThrow(/Incomplete/);
    const [, targets, textures] = renderer[webglTargetResources]();
    vi.spyOn(textures!, "acquireResource").mockReturnValueOnce(null);
    expect(read).toThrow(/slice texture/);
    vi.spyOn(targets!, "acquire").mockReturnValueOnce(null);
    expect(copy).toThrow(/resources/);
    const root = {} as Parameters<Renderer["render"]>[0],
      draw = vi.spyOn(renderer, "render").mockImplementation(() => {});
    vi.spyOn(renderer, "renderEffect").mockImplementation(() => {});
    renderWebglTextureSlice(renderer, root, [], target);
    expect(draw).not.toHaveBeenCalled();
    renderWebglTextureSlice(
      renderer,
      root,
      [{} as Parameters<Renderer["render"]>[1][number]],
      target,
    );
    expect(draw).toHaveBeenCalledOnce();
  } finally {
    renderer.dispose();
    target.dispose();
    volume.dispose();
    texture.dispose();
    vol.dispose();
  }
});
