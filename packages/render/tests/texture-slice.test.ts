import { expect, it, vi } from "vitest";
import {
  Texture,
  RenderTarget,
  TextureSliceTarget,
  textureSliceSize,
  validateTextureSliceCopy,
} from "../src/index.js";
it("selects independent mip slices and validates dimensions and ownership", () => {
  const array = new Texture({
      width: 8,
      height: 4,
      depth: 4,
      dimension: "array",
      mipmaps: true,
    }),
    volume = new Texture({
      width: 8,
      height: 4,
      depth: 4,
      dimension: "3d",
      format: "rgba16float",
      mipmaps: true,
    });
  const target = new TextureSliceTarget({ texture: volume, layer: 3 }),
    version = target.surface.version;
  expect(target.surface.format).toBe("rgba16float");
  target.select(2);
  expect(target.surface.version).toBe(version);
  target.select(1, 1);
  expect(target.slice.layer).toBe(1);
  expect(target.surface.width).toBe(4);
  expect(() => target.select(2, 1)).toThrow(/layer/);
  expect(textureSliceSize({ texture: array, layer: 3, mipLevel: 3 })).toEqual({
    width: 1,
    height: 1,
  });
  for (const mipLevel of [-1, 0.5, 4])
    expect(() => target.select(0, mipLevel)).toThrow(/mip/);
  for (const layer of [-1, 0.5])
    expect(() => target.select(layer)).toThrow(/layer/);
  const flat = new Texture({ width: 4, height: 4 }),
    one = new Texture({ width: 2, height: 2, depth: 2, dimension: "array" }),
    scratch = new TextureSliceTarget({ texture: one, layer: 0 });
  expect(() => textureSliceSize({ texture: flat, layer: 0 })).toThrow(/array/);
  expect(() => scratch.select(0, 1)).toThrow(/mip/);
  const mismatch = new RenderTarget({
    width: 2,
    height: 2,
    colorSpace: "srgb",
  });
  expect(() => validateTextureSliceCopy(mismatch, scratch.slice)).toThrow(
    /matching/,
  );
  expect(() =>
    validateTextureSliceCopy(target.surface, scratch.slice),
  ).toThrow();
  expect(() =>
    validateTextureSliceCopy(scratch.surface, scratch.slice),
  ).not.toThrow();
  target.dispose();
  expect(() => target.select(0)).toThrow(/disposed/);
  expect(volume.disposed).toBe(false);
  volume.dispose();
  expect(() => textureSliceSize({ texture: volume, layer: 0 })).toThrow();
  mismatch.dispose();
  flat.dispose();
  one.dispose();
  array.dispose();
  scratch.dispose();
});
it("encodes sRGB after scene shading and reuses its linear scene target across mip selections", () => {
  const texture = new Texture({
      dimension: "array",
      width: 4,
      height: 2,
      depth: 2,
      colorSpace: "srgb",
      mipmaps: true,
    }),
    target = new TextureSliceTarget({ texture, layer: 0 });
  const render = vi.fn(),
    renderEffect = vi.fn();
  type Host = Parameters<TextureSliceTarget["renderScene"]>[0];
  type Root = Parameters<TextureSliceTarget["renderScene"]>[1];
  const host = { render, renderEffect } as unknown as Host,
    root = {} as Root,
    views = [{} as Parameters<TextureSliceTarget["renderScene"]>[2][number]];
  expect(target.renderScene(host, root, [])).toBe(false);
  expect(target.renderScene(host, root, views)).toBe(true);
  const staging = render.mock.calls[0][3] as RenderTarget;
  expect(staging.colorSpace).toBe("linear");
  expect(renderEffect.mock.calls[0][0]).toMatchObject({
    source: staging.colorTexture,
    target: target.surface,
    effect: { kind: "output-transform" },
  });
  target.select(1, 1);
  target.renderScene(host, root, views);
  expect(render.mock.calls[1][3]).toBe(staging);
  expect([staging.width, staging.height]).toEqual([2, 1]);
  target.dispose();
  expect(staging.disposed).toBe(true);
  texture.dispose();
  const linear = new Texture({
      dimension: "3d",
      width: 1,
      height: 1,
      depth: 1,
    }),
    volume = new TextureSliceTarget({ texture: linear, layer: 0 });
  expect(volume.renderScene(host, root, views)).toBe(true);
  expect(render.mock.calls[2][3]).toBe(volume.surface);
  expect(renderEffect).toHaveBeenCalledTimes(2);
  volume.dispose();
  linear.dispose();
});
