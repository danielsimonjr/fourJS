import { expect, it } from "vitest";
import { ArrayTexture } from "../src/index.js";
it("retains independent revision history and falls back after full changes and history overflow", () => {
  const t = new ArrayTexture({
    width: 1,
    height: 1,
    depth: 3,
    data: new Uint8Array(12),
  });
  const layersSince = (version: number) => {
    const value = t.getDirtyLayers(version);
    return value && [...value.keys()];
  };
  t.addLayerUpdate(2);
  t.addLayerUpdate(0);
  t.addLayerUpdate(2);
  expect(layersSince(0)).toEqual([2, 0]);
  expect(layersSince(1)).toEqual([0, 2]);
  expect(layersSince(3)).toBeNull();
  expect(layersSince(0.5)).toBeNull();
  t.markDirty();
  expect(layersSince(2)).toBeNull();
  t.addLayerUpdate(1);
  expect(layersSince(3)).toBeNull();
  expect(layersSince(4)).toEqual([1]);
  for (let i = 0; i < 33; i++) t.addLayerUpdate(i % 3);
  expect(layersSince(5)).toBeNull();
  expect(layersSince(6)).toEqual([1, 2, 0]);
  for (const i of [-1, 3, 1.5])
    expect(() => t.addLayerUpdate(i)).toThrow(RangeError);
  t.dispose();
  expect(() => t.addLayerUpdate(0)).toThrow(RangeError);
});

it("retains sparse authored block levels for all readers and requests a full refresh after source replacement", () => {
  const levels = [new Uint8Array(192), new Uint8Array(48), new Uint8Array(48)];
  const t = new ArrayTexture({
    width: 8,
    height: 8,
    depth: 3,
    format: "bc7-rgba-unorm",
    levels,
  });
  try {
    t.addLayerUpdate(2);
    t.addLayerUpdate(2);
    t.addLayerUpdate(0);
    const result: number[][] = [];
    for (let pass = 0; pass < 2; pass++)
      expect(
        t.visitDirtyBlocks(0, (mip, layer, w, h, row, rows, b) => {
          if (!pass)
            result.push([mip, layer, w, h, row, rows, b.byteOffset, b.length]);
        }),
      ).toBe(true);
    expect(result).toEqual([
      [0, 2, 8, 8, 32, 2, 128, 64],
      [0, 0, 8, 8, 32, 2, 0, 64],
      [1, 2, 4, 4, 16, 1, 32, 16],
      [1, 0, 4, 4, 16, 1, 0, 16],
      [2, 2, 2, 2, 16, 1, 32, 16],
      [2, 0, 2, 2, 16, 1, 0, 16],
    ]);
    expect(t.getDirtyLayers(0)).toBeNull();
    t.source = { ...t.source, levels: levels.map((l) => l.slice()) };
    expect(t.visitDirtyBlocks(0, () => {})).toBe(false);
  } finally {
    t.dispose();
  }
});
