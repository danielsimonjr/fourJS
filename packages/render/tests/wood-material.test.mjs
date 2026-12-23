import { expect, it } from "vitest";
import { WoodMaterial } from "../src/index.js";
it("binds a generated color map and matches the four reference clearcoat finishes", () => {
  // Clearcoat and roughness of three r187 GetWoodPreset("teak", finish).
  for (const [finish, clearcoat, clearcoatRoughness] of [
    ["raw", 0, 0],
    ["matte", 1, 1],
    ["semigloss", 1, 0.4],
    ["gloss", 1, 0.1],
  ]) {
    const m = new WoodMaterial({ finish, width: 4, height: 3 });
    expect(m.clearcoat).toBe(clearcoat);
    expect(m.clearcoatRoughness).toBe(clearcoatRoughness);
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
it("updates live wood shader parameters without changing the resource and keeps all alpha samples opaque", async () => {
  const { LiveWoodMaterial } = await import("../src/index.js");
  const material = new LiveWoodMaterial();
  const table = material.map,
    initial = table.data.slice(),
    version = table.version;
  expect(material.liveWood).toBe(true);
  expect([table.width, table.height, table.colorSpace]).toEqual([
    34,
    2,
    "linear",
  ]);
  const value = (i) => {
    const a = i * 4,
      b = (i + 34) * 4;
    return new DataView(
      Uint8Array.from([
        table.data[a],
        table.data[a + 1],
        table.data[a + 2],
        table.data[b],
      ]).buffer,
    ).getFloat32(0, true);
  };
  expect(value(19)).toBe(Math.fround(1 / 34));
  material.setGrain({
    species: "pine",
    parameters: { ringThickness: 0.043 },
    finish: "gloss",
  });
  expect(material.map).toBe(table);
  expect(table.version).toBeGreaterThan(version);
  expect(value(19)).toBe(Math.fround(0.043));
  expect(table.data).not.toEqual(initial);
  expect(material.clearcoat).toBe(1);
  expect(material.clearcoatRoughness).toBe(0.1);
  for (let i = 3; i < table.data.length; i += 4)
    expect(table.data[i]).toBe(255);
  const valid = table.data.slice();
  expect(() => material.setGrain({ parameters: { ringThickness: 0 } })).toThrow(
    RangeError,
  );
  expect(() =>
    material.setGrain({ parameters: { ringThickness: 1e100 } }),
  ).toThrow(RangeError);
  expect(table.data).toEqual(valid);
  material.dispose();
  expect(table.disposed).toBe(true);
  new LiveWoodMaterial({ species: "cherry" }).dispose();
});
