import { expect, it } from "vitest";
import { pickBuildingColor } from "three/addons/generators/city/SkyscraperGenerator.js";
import { skyscraperColor, createSkyscraper } from "../src/skyscraper.ts";
it("matches seeded palette selection and owns all nine facade surfaces and emission", () => {
  for (const seed of [-9, 0, 1, 6, 35, 87, 2500])
    expect(skyscraperColor(seed)).toBe(pickBuildingColor(seed));
  const building = createSkyscraper({ seed: 12, totalHeight: 36 });
  const mats = building.material,
    g = building.geometry;
  expect(building.name).toBe("Skyscraper");
  expect(mats.length).toBe(9);
  expect(g.uvs1.length).toBe(g.vertexCount * 2);
  expect(g.colors.length).toBe(g.vertexCount * 4);
  expect(mats[6].roughness).toBeLessThan(mats[0].roughness);
  expect(mats[0].normalMap).not.toBeNull();
  expect(mats[0].map).toBe(mats[1].map);
  const lights = mats[4].emissiveMap;
  expect(lights.data.some((n, i) => i % 4 !== 3 && n > 0)).toBe(true);
  building.dispose();
  building.dispose();
  expect(lights.disposed).toBe(true);
  expect(g.disposed).toBe(true);
  expect(mats.every((m) => m.disposed)).toBe(true);
  const dark = createSkyscraper(
    { seed: 35, totalHeight: 25 },
    { interiors: false, weathering: false, relief: false, color: 0x772211 },
  );
  expect(dark.material[0].normalMap).toBeNull();
  expect(
    dark.material[4].emissiveMap.data.every((n, i) => i % 4 === 3 || n === 0),
  ).toBe(true);
  dark.dispose();
});
it("builds and owns distinct room graphs that share a packed furniture atlas", () => {
  const building = createSkyscraper(
    { seed: 12, totalHeight: 45 },
    { interiors: true },
  );
  const flat = building.material[4],
    shop = building.material[6],
    rooms = flat.getTexture("rooms"),
    stock = shop.getTexture("stock");
  expect(shop.getTexture("rooms")).toBe(rooms);
  expect(() => flat.getTexture("stock")).toThrow(/no texture/);
  expect(rooms.format).toBe("rgba16float");
  expect(stock.width).toBeGreaterThan(8);
  expect(rooms.width).toBe(rooms.height * 2);
  for (const material of [flat, shop]) {
    expect(
      material.graph.nodes.some(
        (n) => n.kind === "light" && n.member === "cameraPosition",
      ),
    ).toBe(true);
    expect(material.graph.nodes.length).toBeLessThan(1024);
  }
  building.dispose();
  expect(rooms.disposed).toBe(true);
  expect(stock.disposed).toBe(true);
});
