import { expect, it } from "vitest";
import { RenderTarget3D } from "three";
import { Texture, TextureSliceTarget } from "../src/index.js";

it("addresses every base slice of a non-cubic r187 RenderTarget3D", () => {
  const ref = new RenderTarget3D(7, 3, 5);
  const volume = new Texture({
    dimension: "3d",
    width: 7,
    height: 3,
    depth: 5,
  });
  const native = new TextureSliceTarget({ texture: volume, layer: 0 });
  try {
    const { width, height, depth } = ref.texture.image;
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
    ref.dispose();
  }
});
