import { it, expect } from "vitest";
import { StandardMaterial, fitTextureUv } from "@fourjs/materials";
import { pmremLodToRoughness } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it("matches recorded r187 crop and containment matrices in the material's uploaded UV transform rows", () => {
  const image = { width: 159, height: 94 };
  for (const aspect of [0.7, 2.4]) {
    for (const mode of ["cover", "contain"]) {
      const uvs = [
        [0, 1],
        [0.3, 0.4],
        [1, 0],
      ];
      const expected = reference(`${mode} at aspect ${aspect}`);
      const mat = new StandardMaterial({
        textureTransforms: { map: fitTextureUv(image, aspect, mode) },
      });
      try {
        const r = mat.textureTransformRows;
        for (const [i, [u, v]] of uvs.entries()) {
          const [x, y] = expected[i];
          expect(u + r[0] * u + r[1] * v + r[2]).toBeCloseTo(x, 6);
          expect(v + r[4] * u + r[5] * v + r[6]).toBeCloseTo(y, 6);
        }
      } finally {
        mat.dispose();
      }
    }
  }
});
it("matches recorded r187 WebGL PMREM roughness for fractional mip levels and single-level captures", () => {
  for (const max of [0, 1, 3, 7]) {
    const fractions = [0, 0.125, 0.33, 0.5, 0.875, 1];
    const expected = reference(`roughness of ${max} levels`);
    for (const [i, fraction] of fractions.entries())
      expect(pmremLodToRoughness(max * fraction, max)).toBeCloseTo(
        expected[i],
        13,
      );
  }
});
