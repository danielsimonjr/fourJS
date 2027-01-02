import { generateCity, type CityOptions } from "@fourjs/geometry";
import { BoxGeometry, PlaneGeometry } from "../../geometry.js";
import { Matrix4 } from "../../math.js";
import { Mesh } from "../../mesh.js";
import { Group } from "../../object3d.js";
import {
  MeshStandardMaterial,
  type MeshStandardMaterialParameters,
} from "../../standard.js";
import { BenchGenerator } from "./city/BenchGenerator.js";
import { CarGenerator } from "./city/CarGenerator.js";
import { HydrantGenerator } from "./city/HydrantGenerator.js";
import { PersonGenerator } from "./city/PersonGenerator.js";
import { SidewalkGenerator } from "./city/SidewalkGenerator.js";
import {
  SkyscraperGenerator,
  pickBuildingColor,
} from "./city/SkyscraperGenerator.js";
import { StreetTreeGenerator } from "./city/StreetTreeGenerator.js";
import { StreetlightGenerator } from "./city/StreetlightGenerator.js";
import { TrafficlightGenerator } from "./city/TrafficlightGenerator.js";
import { TrashcanGenerator } from "./city/TrashcanGenerator.js";

/** Creates a standard facade material for procedural city buildings. */
export function createBuildingMaterial(
  options: MeshStandardMaterialParameters = {},
): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: 0xc2b183,
    roughness: 0.72,
    metalness: 0.12,
    ...options,
  });
}

/** Creates an asphalt road surface material for procedural city streets. */
export function createRoadMaterial(
  options: MeshStandardMaterialParameters = {},
): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: 0x2c2e31,
    roughness: 0.9,
    metalness: 0.04,
    ...options,
  });
}

/**
 * Procedural city block generator backed by native `@fourjs/geometry`
 * {@link generateCity} and modular street, sidewalk, vehicle, pedestrian, and
 * skyscraper generators.
 */
export class CityGenerator {
  readonly parameters: CityOptions;
  readonly layout: ReturnType<typeof generateCity>;
  readonly #owned: { dispose(): void }[] = [];

  constructor(options: CityOptions = {}) {
    this.parameters = { ...options };
    this.layout = generateCity(options);
  }

  #own<T extends { dispose(): void }>(resource: T): T {
    this.#owned.push(resource);
    return resource;
  }

  /** Builds the complete city scene including road plane, skyscrapers, sidewalks, and street furniture. */
  build(): Group {
    this.dispose();
    const root = new Group();
    root.name = "City";
    const curbHeight = this.parameters.curbHeight ?? 0.15;

    const roadGeometry = this.#own(
      new PlaneGeometry(
        this.layout.layout.cityW + 40,
        this.layout.layout.cityD + 40,
      ),
    );
    const roadMaterial = this.#own(createRoadMaterial());
    const road = new Mesh(roadGeometry, roadMaterial);
    road.name = "Road";
    road.rotation.x = -Math.PI / 2;
    root.add(road);

    const towers = new Group();
    towers.name = "Buildings";
    for (const [i, shape] of this.layout.shapes.entries()) {
      const gen = this.#own(new SkyscraperGenerator(shape));
      const mesh = gen.build();
      const tower = this.layout.towers[i];
      if (tower) mesh.position.set(tower.x, curbHeight, tower.z);
      towers.add(mesh);
    }
    root.add(towers);

    if (this.layout.sidewalks.length > 0) {
      const sidewalkGen = this.#own(
        new SidewalkGenerator({
          width: this.layout.layout.blockW,
          depth: this.layout.layout.blockD,
          height: curbHeight,
          radius: this.parameters.curbRadius ?? 5,
        }),
      );
      const matrices = this.layout.sidewalks.map((m) => new Matrix4().copy(m));
      root.add(sidewalkGen.build(matrices));
    }

    root.add(this.buildFurniture());
    return root;
  }

  /** Builds street furniture, trees, vehicles, and pedestrians for the generated city layout. */
  buildFurniture(): Group {
    const group = new Group();
    group.name = "StreetFurniture";
    const furniture = this.layout.furniture;

    const pairs: readonly [
      readonly Matrix4[],
      new () => { build(m: readonly Matrix4[]): Group; dispose(): void },
    ][] = [
      [
        furniture.lights.map((m) => new Matrix4().copy(m)),
        StreetlightGenerator,
      ],
      [
        furniture.signals.map((m) => new Matrix4().copy(m)),
        TrafficlightGenerator,
      ],
      [furniture.cans.map((m) => new Matrix4().copy(m)), TrashcanGenerator],
      [furniture.benches.map((m) => new Matrix4().copy(m)), BenchGenerator],
      [furniture.hydrants.map((m) => new Matrix4().copy(m)), HydrantGenerator],
      [furniture.trees.map((m) => new Matrix4().copy(m)), StreetTreeGenerator],
    ];

    for (const [matrices, Generator] of pairs) {
      if (matrices.length === 0) continue;
      const gen = this.#own(new Generator());
      group.add(gen.build(matrices));
    }

    if (furniture.people.length > 0) {
      const peopleGen = this.#own(new PersonGenerator());
      const matrices = furniture.people.map((m) => new Matrix4().copy(m));
      group.add(peopleGen.build(matrices));
    }

    if (furniture.cars.length > 0) {
      const carGen = this.#own(new CarGenerator());
      const placements = furniture.cars.map((car) => ({
        matrix: new Matrix4().copy(car.matrix),
        color: car.color,
      }));
      group.add(carGen.build(placements));
    }

    return group;
  }

  /** Builds lightweight proxy massing boxes for every tower in the city layout. */
  buildProxy(): Group {
    const group = new Group();
    group.name = "CityProxy";
    const curbHeight = this.parameters.curbHeight ?? 0.15;
    for (const [i, tower] of this.layout.towers.entries()) {
      const shape = this.layout.shapes[i];
      const w = shape?.footprint.width ?? 12;
      const d = shape?.footprint.depth ?? 12;
      const h = shape?.totalHeight ?? 25;
      const geometry = this.#own(new BoxGeometry(w, h, d));
      const material = this.#own(
        createBuildingMaterial({
          color: pickBuildingColor(shape?.seed ?? i + 1),
        }),
      );
      const mesh = new Mesh(geometry, material);
      mesh.name = `TowerProxy_${i}`;
      mesh.position.set(tower.x, curbHeight + h / 2, tower.z);
      group.add(mesh);
    }
    return group;
  }

  /** Releases all geometries, materials, and child generators owned by this city. */
  dispose(): void {
    for (const item of this.#owned) item.dispose();
    this.#owned.length = 0;
  }
}
