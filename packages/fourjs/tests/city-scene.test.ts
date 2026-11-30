import { expect, it } from "vitest";
import { CityGenerator } from "three/addons/generators/CityGenerator.js";
import { InstancedMesh } from "three";
import { UnlitMaterial, type StandardMaterial } from "@fourjs/materials";
import { Mesh, type Texture } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { createCity } from "../src/city-scene.js";

it("assembles seeded towers and street draws in r187 world-space, sharing and releasing owned resources", () => {
  const options = { seed: 13, lotsX: 1, lotsZ: 1, blocksX: 1, blocksZ: 1 };
  const ref = new CityGenerator(options),
    reference = ref.build();
  const material = new UnlitMaterial(),
    city = createCity(options, () => material),
    root = new Group();
  root.add(city.root);
  try {
    const [tower, slabs, street] = city.root.children;
    expect(tower.position.toArray()).toEqual(
      reference.children[0].position.toArray(),
    );
    expect(slabs.children).toHaveLength(2);
    const transforms: string[] = [];
    const key = (m: ArrayLike<number>) =>
      Array.from(m, (n) => Math.round(n * 10000)).join(",");
    reference.children.at(-1)!.traverse((n) => {
      if (n instanceof InstancedMesh)
        for (let i = 0; i < n.count; i++)
          transforms.push(
            key(n.instanceMatrix.array.slice(i * 16, i * 16 + 16)),
          );
    });
    expect(
      street.children.map((n) => key(n.transform.localMatrix.elements)).sort(),
    ).toEqual(transforms.sort());
    const lamps = street.children.filter((c) => c.name === "lights") as Mesh[];
    expect(lamps.length).toBeGreaterThan(1);
    expect(lamps[1].geometry).toBe(lamps[0].geometry);
    city.dispose();
    city.dispose();
    expect(root.children).toHaveLength(0);
    expect(lamps[0].geometry.disposed).toBe(true);
    expect(material.disposed).toBe(false);
  } finally {
    city.dispose();
    material.dispose();
    ref.dispose();
  }
});
it("supports square corners, street-only curb removal and caller material failures", () => {
  const options = { lotsX: 1, lotsZ: 1, blocksX: 1, blocksZ: 1 };
  const surface = new UnlitMaterial();
  try {
    const square = createCity({ ...options, curbRadius: 0 }, () => surface);
    expect(square.root.children[1].children).toHaveLength(2);
    square.dispose();
    const level = createCity({ ...options, curbHeight: 0 }, () => surface);
    expect(level.root.children[1].children).toHaveLength(0);
    level.dispose();
  } finally {
    surface.dispose();
  }
  expect(() =>
    createCity(options, () => {
      throw Error("surface");
    }),
  ).toThrow("surface");
  expect(() => createCity({ ...options, blocksX: 65 })).toThrow(/at most 64/);
});

it("uses physical pavement maps with metre-scaled UVs and releases them with the city", () => {
  const other = new UnlitMaterial();
  const city = createCity(
    { lotsX: 1, lotsZ: 1, blocksX: 1, blocksZ: 1 },
    (role) => (role === "slab" || role === "curb" ? undefined : other),
  );
  const [slab, curb] = city.root.children[1]
    .children as Mesh<StandardMaterial>[];
  const texture = slab.material.map as Texture;
  const granite = curb.material.map as Texture;
  expect(granite).not.toBe(texture);
  expect(texture.source.width).toBe(256);
  expect(texture.source.wrapS).toBe("repeat");
  expect(slab.material.normalMap).toBeTruthy();
  expect(slab.material.metalRoughnessMap).toBeTruthy();
  expect(curb.geometry.colors!.some((n) => n < 0.8)).toBe(true);
  const g = slab.geometry;
  for (let i = 0; i < g.vertexCount; i++) {
    expect(g.uvs1![2 * i]).toBeCloseTo(g.positions[3 * i] / 6 + 0.5);
    expect(g.uvs1![2 * i + 1]).toBeCloseTo(-g.positions[3 * i + 2] / 6 + 0.5);
  }
  city.dispose();
  expect(texture.disposed).toBe(true);
  expect(granite.disposed).toBe(true);
  other.dispose();
});
