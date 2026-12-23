import { expect, it } from "vitest";
import { Texture, TextureSliceTarget } from "../src/index.js";

it("addresses every base slice of a non-cubic r187 RenderTarget3D", () => {
  // The image extents of an r187 RenderTarget3D(7, 3, 5).
  const [width, height, depth] = [7, 3, 5];
  const volume = new Texture({
    dimension: "3d",
    width,
    height,
    depth,
  });
  const native = new TextureSliceTarget({ texture: volume, layer: 0 });
  try {
    expect(volume.depth).toBe(depth);
    for (let layer = 0; layer < depth; layer++) {
      native.select(layer);
      expect([
        native.surface.width,
        native.surface.height,
        native.slice.layer,
      ]).toEqual([width, height, layer]);
    }
    expect(() => native.select(depth)).toThrow(/layer/);
  } finally {
    native.dispose();
    volume.dispose();
  }
});
