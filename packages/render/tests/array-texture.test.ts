import { expect, it } from "vitest";
import { ArrayTexture } from "../src/index.js";
it("retains independent revision history and falls back after full changes and history overflow", () => {
  const t = new ArrayTexture({
    width: 1,
    height: 1,
    depth: 3,
    data: new Uint8Array(12),
  });
  t.addLayerUpdate(2);
  t.addLayerUpdate(0);
  t.addLayerUpdate(2);
  expect(t.getDirtyLayers(0)).toEqual([2, 0]);
  expect(t.getDirtyLayers(1)).toEqual([0, 2]);
  expect(t.getDirtyLayers(3)).toBeNull();
  expect(t.getDirtyLayers(0.5)).toBeNull();
  t.markDirty();
  expect(t.getDirtyLayers(2)).toBeNull();
  t.addLayerUpdate(1);
  expect(t.getDirtyLayers(3)).toBeNull();
  expect(t.getDirtyLayers(4)).toEqual([1]);
  for (let i = 0; i < 33; i++) t.addLayerUpdate(i % 3);
  expect(t.getDirtyLayers(5)).toBeNull();
  expect(t.getDirtyLayers(6)).toEqual([1, 2, 0]);
  for (const i of [-1, 3, 1.5])
    expect(() => t.addLayerUpdate(i)).toThrow(RangeError);
  t.dispose();
  expect(() => t.addLayerUpdate(0)).toThrow(RangeError);
});
