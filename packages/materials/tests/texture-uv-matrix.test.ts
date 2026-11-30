import { Matrix3 } from "@fourjs/math";
import { it, expect } from "vitest";
import { StandardMaterial } from "../src/index.js";

it("copies affine rows into the selected UV binding and validates before replacing them", () => {
  const m = new StandardMaterial();
  try {
    const matrix = new Matrix3().set(1, 2, 3, -1, 1, 5, 0, 0, 1);
    m.setTextureTransform("map", { texCoord: 1, matrix });
    expect(Array.from(m.textureTransformRows!.slice(0, 8))).toEqual([
      0, 2, 3, 1, -1, 0, 5, 0,
    ]);
    matrix.elements[2] = 0.1;
    expect(() => m.setTextureTransform("map", { matrix })).toThrow(/affine/);
    matrix.elements[2] = 0;
    matrix.elements[0] = NaN;
    expect(() => m.setTextureTransform("map", { matrix })).toThrow(/finite/);
    expect(Array.from(m.textureTransformRows!.slice(0, 8))).toEqual([
      0, 2, 3, 1, -1, 0, 5, 0,
    ]);
    m.setTextureTransform("map", { matrix: new Matrix3() });
    expect(m.textureTransformRows).toBeNull();
  } finally {
    m.dispose();
  }
});
