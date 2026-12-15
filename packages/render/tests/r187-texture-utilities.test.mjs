import * as T from "three";
import { it, expect } from "vitest";
import { StandardMaterial, fitTextureUv } from "@fourjs/materials";
import { pmremLodToRoughness } from "../src/index.js";

it("matches r187 crop and containment matrices in the material's uploaded UV transform rows", () => {
  const texture = new T.Texture({ width: 159, height: 94 });
  for (const aspect of [0.7, 2.4]) {
    for (const mode of ["cover", "contain"]) {
      if (mode === "cover") T.TextureUtils.cover(texture, aspect);
      else T.TextureUtils.contain(texture, aspect);
      texture.updateMatrix();
      const mat = new StandardMaterial({
        textureTransforms: { map: fitTextureUv(texture.image, aspect, mode) },
      });
      try {
        const r = mat.textureTransformRows;
        for (const [u, v] of [
          [0, 1],
          [0.3, 0.4],
          [1, 0],
        ]) {
          const ref = new T.Vector2(u, v).applyMatrix3(texture.matrix);
          expect(u + r[0] * u + r[1] * v + r[2]).toBeCloseTo(ref.x, 6);
          expect(v + r[4] * u + r[5] * v + r[6]).toBeCloseTo(ref.y, 6);
        }
      } finally {
        mat.dispose();
      }
    }
  }
  texture.dispose();
});
it("matches WebGL PMREM roughness for fractional mip levels and single-level captures", () => {
  for (const max of [0, 1, 3, 7]) {
    for (const fraction of [0, 0.125, 0.33, 0.5, 0.875, 1]) {
      const level = max * fraction;
      expect(pmremLodToRoughness(level, max)).toBeCloseTo(
        T.PMREMGenerator.lodToRoughness(level, max),
        13,
      );
    }
  }
});
