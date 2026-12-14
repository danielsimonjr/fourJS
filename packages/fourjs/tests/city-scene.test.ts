import { expect, it } from "vitest";
import { CityGenerator } from "three/addons/generators/CityGenerator.js";
import { InstancedMesh } from "three";
import { UnlitMaterial, type StandardMaterial } from "@fourjs/materials";
import { Mesh, type Texture } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { createCity } from "../src/city-scene.js";

it.each([13, 87])(
  "assembles seed %i towers and street draws in r187 world-space, sharing and releasing owned resources",
  (seed) => {
    const options = { seed, lotsX: 1, lotsZ: 1, blocksX: 1, blocksZ: 1 };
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
      expect(street.children).toHaveLength(transforms.length);
      expect(
        street.children
          .map((n) => key(n.transform.localMatrix.elements))
          .sort(),
      ).toEqual(transforms.sort());
      const lamps = street.children.filter(
        (c) => c.name === "lights",
      ) as Mesh[];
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
  },
);
it.each([
  ["square corners", { curbRadius: 0 }, 2],
  ["street-only curb removal", { curbHeight: 0 }, 0],
] as const)("supports %s", (_, curb, count) => {
  const surface = new UnlitMaterial();
  const city = createCity(
    { lotsX: 1, lotsZ: 1, blocksX: 1, blocksZ: 1, ...curb },
    () => surface,
  );
  try {
    expect(city.root.children[1].children).toHaveLength(count);
  } finally {
    city.dispose();
    surface.dispose();
  }
});
it("reports caller material failures and the detailed tower limit", () => {
  const options = { lotsX: 1, lotsZ: 1, blocksX: 1, blocksZ: 1 };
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

it("shares role-specific physical maps and preserves the intensities of the two lit street fixtures", () => {
  const roles = ["lights", "signals", "hydrants", "benches", "cans", "trees"];
  const other = new UnlitMaterial();
  const city = createCity(
    { seed: 15, lotsX: 2, lotsZ: 1, blocksX: 1, blocksZ: 1 },
    (role) => (roles.includes(role) ? undefined : other),
  );
  const props = city.root.children.at(-1)!.children as Mesh<StandardMaterial>[];
  try {
    for (const key of roles) {
      const mesh = props.find((n) => n.name === key)!;
      const tex = mesh.material.map as Texture;
      expect(tex.source.width).toBeLessThanOrEqual(512);
      expect(mesh.geometry.uvs1?.length).toBe(mesh.geometry.vertexCount * 2);
      expect(mesh.material.metalRoughnessMap).toBeTruthy();
      if (key === "lights" || key === "signals") {
        expect(mesh.material.emissive[0]).toBe(key === "lights" ? 60 : 18);
        expect(mesh.geometry.indices).toBeTruthy();
        expect(mesh.material.emissiveMap).toBeTruthy();
      } else expect(mesh.geometry.indices).toBeUndefined();
    }
  } finally {
    city.dispose();
    other.dispose();
  }
});

it("shares the posed pedestrian mesh while keeping distinct seeded clothing and face resources", () => {
  const other = new UnlitMaterial();
  const city = createCity(
    {
      seed: 15,
      lotsX: 2,
      lotsZ: 1,
      blocksX: 1,
      blocksZ: 1,
    },
    (role) => (role === "walk" || role === "stand" ? undefined : other),
  );
  const walkers = city.root.children
    .at(-1)!
    .children.filter((n) => n.name === "walk") as Mesh<StandardMaterial>[];
  try {
    expect(walkers.length).toBeGreaterThan(1);
    const [a, b] = walkers,
      ta = a.material.map as Texture,
      tb = b.material.map as Texture;
    expect(a.geometry).toBe(b.geometry);
    expect(a.material).not.toBe(b.material);
    expect(ta.source.width).toBe(128);
    expect(ta.source.height).toBe(96);
    expect(a.geometry.uvs1?.length).toBe(2 * a.geometry.vertexCount);
    expect(ta.source.data).not.toEqual(tb.source.data);
    city.dispose();
    expect(ta.disposed).toBe(true);
    expect(tb.disposed).toBe(true);
  } finally {
    city.dispose();
    other.dispose();
  }
});
