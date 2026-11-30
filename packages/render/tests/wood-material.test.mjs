import { expect, it } from "vitest";
import { WoodMaterial } from "../src/index.js";
import { GetWoodPreset } from "three/addons/materials/WoodNodeMaterial.js";
it("binds a generated color map and matches the four reference clearcoat finishes", () => {
  for (const finish of ["raw", "matte", "semigloss", "gloss"]) {
    const m = new WoodMaterial({ finish, width: 4, height: 3 }),
      ref = GetWoodPreset("teak", finish);
    expect(m.clearcoat).toBe(ref.clearcoat);
    expect(m.clearcoatRoughness).toBe(ref.clearcoatRoughness);
    expect(m.map).toBe(m.grainTexture);
    expect(m.map.colorSpace).toBe("srgb");
    expect(m.map.width).toBe(4);
    expect(m.map.height).toBe(3);
    m.dispose();
    m.dispose();
    expect(m.grainTexture.disposed).toBe(true);
  }
  expect(() => new WoodMaterial({ width: 0 })).toThrow(RangeError);
  const project = (u, v) => [u, v, 0.5, 6];
  const m = new WoodMaterial({
    species: "cedar",
    width: 2,
    height: 2,
    project,
  });
  m.dispose();
});
