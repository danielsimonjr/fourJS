import { describe, expect, it } from "vitest";
import { MeshBasicMaterial } from "../src/compat/basic.js";
import { BoxGeometry, BufferGeometry } from "../src/compat/geometry.js";
import { Matrix4 } from "../src/compat/math.js";
import { CityGenerator } from "../src/compat/addons/generators/CityGenerator.js";
import { ForestGenerator } from "../src/compat/addons/generators/ForestGenerator.js";
import { TerrainGenerator } from "../src/compat/addons/generators/TerrainGenerator.js";
import { CarGenerator } from "../src/compat/addons/generators/city/CarGenerator.js";
import { part } from "../src/compat/addons/generators/city/CityGeneratorUtils.js";
import { createInstances } from "../src/compat/addons/generators/city/InstancedMeshGenerator.js";
import { SkyscraperGenerator } from "../src/compat/addons/generators/city/SkyscraperGenerator.js";

const empty = (list: readonly unknown[]) => {
  (list as unknown[]).length = 0;
};

const small = () => new CityGenerator({ blocksX: 1, blocksZ: 1 });

describe("CityGenerator", () => {
  it("builds no furniture or sidewalks for an emptied layout", () => {
    const city = small();
    const furniture = city.layout.furniture;
    for (const list of Object.values(furniture)) empty(list);
    empty(city.layout.sidewalks);
    expect(city.buildFurniture().children).toHaveLength(0);
    const names = city.build().children.map((child) => child.name);
    expect(names).toEqual(["Road", "Buildings", "StreetFurniture"]);
    city.dispose();
  });

  it("uses default proxy sizes when a tower has no shape", () => {
    const city = small();
    empty(city.layout.shapes);
    const proxy = city.buildProxy().children;
    expect(proxy).toHaveLength(city.layout.towers.length);
    expect(proxy[0]?.position.y).toBeCloseTo(0.15 + 25 / 2);
    city.dispose();
  });

  it("leaves a tower at the origin when the layout lists no place", () => {
    const city = small();
    empty(city.layout.towers);
    for (const list of Object.values(city.layout.furniture)) empty(list);
    const buildings = city
      .build()
      .children.find((child) => child.name === "Buildings");
    expect(buildings?.children[0]?.position.toArray()).toEqual([0, 0, 0]);
    city.dispose();
  });
});

describe("generator options and updates", () => {
  it("keeps the authored terrain seed and gain", () => {
    const terrain = new TerrainGenerator({ seed: 9, gain: 0.25 });
    expect(terrain.parameters).toMatchObject({ seed: 9, gain: 0.25 });
    const defaults = new TerrainGenerator();
    expect(defaults.parameters).toMatchObject({ seed: 1, gain: 0.5 });
  });

  it("ignores a camera update for a disposed forest", () => {
    const forest = new ForestGenerator(new TerrainGenerator({ size: 40 }), {
      count: 20,
    });
    forest.build();
    forest.dispose();
    expect(() => forest.setCameraPosition(forest.cameraPosition)).not.toThrow();
  });

  it("tags no vertices for a geometry without positions", () => {
    const geometry = part(new BufferGeometry(), 3);
    expect(geometry.getAttribute("partId")?.count).toBe(0);
  });

  it("names a car kind from its paint when the type is absent", () => {
    const cars = new CarGenerator();
    const group = cars.build([
      { matrix: new Matrix4(), color: 0xf5c518 },
      { matrix: new Matrix4(), color: 0x112233 },
      { matrix: new Matrix4(), color: 0x445566, type: "suv" },
      { matrix: new Matrix4(), color: 0x665544, type: "suv" },
    ]);
    expect(group.children.map((child) => child.name).sort()).toEqual([
      "sedan",
      "suv",
      "taxi",
    ]);
    cars.dispose();
  });

  it("builds a skyscraper on the first rebuild", () => {
    const tower = new SkyscraperGenerator();
    const mesh = tower.rebuild({ seed: 4 });
    expect(mesh.geometry.getAttribute("position")?.count).toBeGreaterThan(0);
    tower.dispose();
  });

  it("tints an instance of an unlisted material type", () => {
    const batch = createInstances(
      new BoxGeometry(1, 1, 1),
      {
        native: new MeshBasicMaterial().native,
        visible: true,
        wireframe: false,
      },
      [new Matrix4()],
    );
    batch.setColorAt(0, 0xff0000);
    const [mesh] = batch.children;
    expect(mesh).toMatchObject({ material: { isMeshStandardMaterial: true } });
  });
});
