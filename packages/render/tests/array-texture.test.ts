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
