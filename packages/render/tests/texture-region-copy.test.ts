import { expect, it } from "vitest";
import { Texture, resolveTextureRegionCopy } from "../src/index.js";
it("checks independent mip bounds, layer counts, same-resource feedback and format compatibility", () => {
  const src = new Texture({
    width: 8,
    height: 4,
    dimension: "array",
    depth: 4,
    mipmaps: true,
  });
  const dst = new Texture({
    width: 4,
    height: 2,
    dimension: "array",
    depth: 4,
    mipmaps: true,
  });
  expect(
    resolveTextureRegionCopy(src, dst, {
      sourceMip: 1,
      sourceOrigin: [1, 1, 2],
    }).extent,
  ).toEqual([3, 1, 2]);
  expect(
    resolveTextureRegionCopy(src, src, { sourceMip: 2, destinationMip: 1 })
      .extent,
  ).toEqual([2, 1, 4]);
  expect(() => resolveTextureRegionCopy(src, src)).toThrow(/same/);
  for (const region of [
    { sourceMip: 4 },
    { destinationMip: -1 },
    { extent: [2, 1, 0] as const },
    { sourceOrigin: [0, 0.1, 0] as const },
    { destinationOrigin: [0, 0, 3] as const, extent: [1, 1, 2] as const },
  ])
    expect(() => resolveTextureRegionCopy(src, dst, region)).toThrow();
  const volume = new Texture({
    width: 4,
    height: 4,
    depth: 4,
    dimension: "3d",
    mipmaps: true,
  });
  expect(() => resolveTextureRegionCopy(volume, dst)).toThrow();
  expect(() =>
    resolveTextureRegionCopy(volume, volume, {
      sourceMip: 1,
      destinationMip: 2,
      extent: [1, 1, 2],
    }),
  ).toThrow();
  const img = new Texture({ width: 4, height: 2 });
  expect(() => resolveTextureRegionCopy(img, dst, { sourceMip: 1 })).toThrow();
  expect(resolveTextureRegionCopy(img, dst).extent).toEqual([4, 2, 1]);
  src.dispose();
  expect(() => resolveTextureRegionCopy(src, dst)).toThrow();
  dst.dispose();
  img.dispose();
  volume.dispose();
});
