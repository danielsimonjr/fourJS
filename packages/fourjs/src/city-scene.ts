import {
  generateCity,
  type CityOptions,
  type BufferGeometry,
} from "@fourjs/geometry";
import { StandardMaterial, type Material } from "@fourjs/materials";
import { type Matrix4, srgbToLinear } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { createCityCarSurface } from "./city-car-surface.js";
import { carGeometry, carInstances } from "./city-car.js";
import {
  streetlightGeometry,
  trafficlightGeometry,
  hydrantGeometry,
  benchGeometry,
  trashcanGeometry,
} from "./city-furniture.js";
import { pedestrianGeometry, pedestrianInstances } from "./city-pedestrian.js";
import { sidewalkGeometry } from "./city-sidewalk.js";
import { streetTreeGeometry } from "./city-street-tree.js";
import {
  mapPersonGeometry,
  cityPersonMaterial,
} from "./city-person-surface.js";
import { cityPropSurface } from "./city-prop-surface.js";
import { createCityPaving, mapCityPaving } from "./city-paving.js";
import { createSkyscraper } from "./skyscraper.js";

const colors = {
  slab: 0xb6b3aa,
  curb: 0xbdbcb3,
  lights: 0x48524f,
  signals: 0xd1a24c,
  cans: 0x384b40,
  benches: 0x856141,
  hydrants: 0xb44539,
  trees: 0x417542,
  walk: 0x53657c,
  stand: 0x65604c,
  sedan: 0xffffff,
  suv: 0xffffff,
  taxi: 0xf5c518,
};
/** Names of the repeated street surfaces whose materials can be supplied by the caller. */
export type CitySurface = keyof typeof colors;
/** Creates a live native city hierarchy with shared street geometry and separately placed detailed towers. */
export function createCity(
  options: CityOptions = {},
  materialFor?: (surface: CitySurface, color: number) => Material | undefined,
) {
  const city = generateCity(options);
  if (city.towers.length > 64)
    throw new RangeError(
      "A detailed city supports at most 64 towers. Use generateCity for larger layouts.",
    );
  const root = new Group(),
    owned = new Set<{ dispose(): void }>(),
    palette = new Map<string, Material>();
  root.name = "City";
  function own<T extends { dispose(): void }>(resource: T): T {
    owned.add(resource);
    return resource;
  }
  function dispose() {
    root.parent?.remove(root);
    for (const child of [...root.children]) root.remove(child);
    for (const resource of owned) resource.dispose();
    owned.clear();
    palette.clear();
  }
  function material(
    surface: CitySurface,
    color: number,
    geometry: BufferGeometry,
  ) {
    const key = surface + "/" + color;
    let value = palette.get(key);
    if (!value) {
      const custom = materialFor?.(surface, color);
      if (!custom && (surface === "slab" || surface === "curb"))
        mapCityPaving(geometry, surface === "curb");
      value =
        custom ??
        own(
          surface === "slab" || surface === "curb"
            ? createCityPaving(
                surface === "curb",
                (options.curbHeight ?? 0.15) + (surface === "curb" ? 0.01 : 0),
                own,
              )
            : new StandardMaterial({
                baseColor: [
                  srgbToLinear(((color >>> 16) & 255) / 255),
                  srgbToLinear(((color >>> 8) & 255) / 255),
                  srgbToLinear((color & 255) / 255),
                  1,
                ],
              }),
        );
      palette.set(key, value);
    }
    return value;
  }
  function place(
    parent: Group,
    surface: CitySurface,
    positions: readonly Matrix4[],
    build: () => BufferGeometry,
    paints?: readonly number[],
    seeds?: readonly number[],
  ) {
    if (!positions.length) return;
    let geometry = own(build());
    let propMaterial: Material | undefined;
    if (
      surface === "lights" ||
      surface === "signals" ||
      surface === "cans" ||
      surface === "benches" ||
      surface === "hydrants" ||
      surface === "trees"
    ) {
      propMaterial = materialFor?.(surface, colors[surface]);
      if (!propMaterial) {
        const shaded = cityPropSurface(surface, geometry, own);
        if (geometry !== shaded.geometry) {
          owned.delete(geometry);
          geometry.dispose();
        }
        geometry = shaded.geometry;
        propMaterial = shaded.material;
      }
    }
    if (seeds && (surface === "walk" || surface === "stand")) {
      propMaterial = materialFor?.(surface, colors[surface]);
      if (!propMaterial) {
        const mapped = own(mapPersonGeometry(geometry));
        if (mapped !== geometry) {
          owned.delete(geometry);
          geometry.dispose();
          geometry = mapped;
        }
      }
    }
    for (let i = 0; i < positions.length; i++) {
      const mesh = own(
        new Mesh(
          geometry,
          propMaterial ??
            (seeds
              ? own(cityPersonMaterial(seeds[i], own))
              : material(surface, paints?.[i] ?? colors[surface], geometry)),
        ),
      );
      mesh.name = surface;
      if (seeds) mesh.metadata = { seed: seeds[i] };
      mesh.transform.matrixAutoUpdate = false;
      mesh.transform.setLocalMatrix(positions[i]);
      parent.add(mesh);
    }
  }
  try {
    for (const [i, shape] of city.shapes.entries()) {
      const tower = own(createSkyscraper(shape));
      const { x, z } = city.towers[i];
      tower.position.set(x, options.curbHeight ?? 0.15, z);
      root.add(tower);
    }
    const sidewalks = new Group(),
      street = new Group();
    sidewalks.name = "Sidewalk";
    street.name = "StreetFurniture";
    root.add(sidewalks);
    root.add(street);
    if (city.sidewalks.length) {
      const { slab, curb } = sidewalkGeometry({
        width: city.layout.blockW,
        depth: city.layout.blockD,
        height: options.curbHeight ?? 0.15,
        radius: options.curbRadius ?? 5,
      });
      own(slab);
      own(curb);
      place(sidewalks, "slab", city.sidewalks, () => slab);
      place(sidewalks, "curb", city.sidewalks, () => curb);
    }
    const p = city.furniture;
    for (const [surface, builder] of [
      ["lights", streetlightGeometry],
      ["signals", trafficlightGeometry],
      ["cans", trashcanGeometry],
      ["benches", benchGeometry],
      ["hydrants", hydrantGeometry],
      ["trees", streetTreeGeometry],
    ] as const)
      place(street, surface, p[surface], builder);
    for (const [pose, batch] of Object.entries(pedestrianInstances(p.people))) {
      const kind = pose as "walk" | "stand";
      place(
        street,
        kind,
        batch.matrices,
        () => pedestrianGeometry(kind),
        undefined,
        batch.seeds,
      );
    }
    const paint = new Map(p.cars.map((c) => [c.matrix, c.color] as const));
    for (const [kind, batch] of carInstances(p.cars)) {
      let styled: ReturnType<typeof createCityCarSurface> | undefined;
      let raw: BufferGeometry | undefined;
      const variants = new Map<
        number,
        { material: Material; geometry: BufferGeometry }
      >();
      for (const matrix of batch.matrices) {
        const color = paint.get(matrix)!;
        let variant = variants.get(color);
        if (!variant) {
          const override = materialFor?.(kind, color);
          if (override) {
            raw ??= own(carGeometry(kind));
            variant = { material: override, geometry: raw };
          } else {
            styled ??= own(createCityCarSurface(kind));
            variant = {
              material: styled.material(color),
              geometry: styled.geometry,
            };
          }
          variants.set(color, variant);
        }
        const mesh = own(new Mesh(variant.geometry, variant.material));
        mesh.name = kind;
        mesh.transform.matrixAutoUpdate = false;
        mesh.transform.setLocalMatrix(matrix);
        street.add(mesh);
      }
    }
    return { root, layout: city, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
