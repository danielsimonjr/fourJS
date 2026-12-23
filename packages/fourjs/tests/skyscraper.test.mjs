import { expect, it } from "vitest";
import { skyscraperColor, createSkyscraper } from "../src/skyscraper.ts";
it("matches seeded palette selection and owns all nine facade surfaces and emission", () => {
  // Seed and color pairs from the r187 SkyscraperGenerator pickBuildingColor.
  for (const [seed, color] of [
    [-9, 0xc6c0b2],
    [0, 0xa8553c],
    [1, 0xdbd6cb],
    [6, 0xd1ccbe],
    [35, 0xbdb7a8],
    [87, 0xd1ccbe],
    [2500, 0xc6c0b2],
  ])
    expect(skyscraperColor(seed)).toBe(color);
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
it("refreshes masonry and its pane film after parent movement, reusing a stationary tower's data", async () => {
  const { Node, resolveWorldTransforms } = await import("@fourjs/scene");
  const tower = createSkyscraper(
      { seed: 12, totalHeight: 24 },
      { interiors: true },
    ),
    parent = new Node().add(tower);
  resolveWorldTransforms(parent);
  const geometry = tower.bindGeometry,
    before = geometry.colors.slice(),
    film = tower.material[4].getTexture("weather");
  const textureVersion = film.version,
    geometryVersion = geometry.version;
  expect(tower.geometry).toBe(geometry);
  expect(geometry.version).toBe(geometryVersion);
  expect(film.version).toBe(textureVersion);
  parent.position.set(13, 300, -2);
  resolveWorldTransforms(parent);
  expect(tower.bindGeometry).toBe(geometry);
  expect(film.version).toBeGreaterThan(textureVersion);
  expect(geometry.colors.some((v, i) => v !== before[i])).toBe(true);
  const sky = tower.material[4].getTexture("sceneRadiance");
  tower.dispose();
  expect(film.disposed).toBe(true);
  expect(sky.disposed).toBe(true);
});
