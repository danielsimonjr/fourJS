import { expect, it } from "vitest";
import { Group } from "@fourjs/scene";
import { instantiateTds } from "../src/index.js";
import type { TdsAsset } from "@fourjs/assets";
it("keeps normals continuous across material boundaries, shares materials and disposes owned surfaces", () => {
  const model: TdsAsset = {
    masterScale: 2,
    materials: [],
    meshes: [
      {
        name: "corner",
        mode: "triangles",
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
        indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
        groups: [
          { start: 0, count: 3, material: "base" },
          { start: 3, count: 3, material: "base" },
        ],
      },
    ],
  };
  const instance = instantiateTds(model),
    [a, b] = instance.meshes,
    parent = new Group();
  parent.add(instance.scene);
  expect(instance.scene.transform.scale.x).toBe(2);
  expect(instance.scene.children[0].name).toBe("corner");
  expect(a.material).toBe(b.material);
  expect(a.geometry.normals?.[0]).toBeCloseTo(Math.SQRT1_2);
  expect(b.geometry.normals?.[2]).toBeCloseTo(Math.SQRT1_2);
  expect(Array.from(b.geometry.positions)).toEqual([0, 0, 0, 0, 1, 0, 0, 0, 1]);
  instance.dispose();
  expect(parent.children).toHaveLength(0);
  expect(a.material.disposed && b.geometry.disposed).toBe(true);
});

it("applies opacity, additive blending and UV transforms from textured records", () => {
  const map = {
    name: "paint.png",
    scale: [2, 3] as [number, number],
    offset: [0.1, 0.2] as [number, number],
  };
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const asset: TdsAsset = {
    masterScale: 1,
    materials: [
      {
        name: "paint",
        diffuse: [0.5, 0.6, 0.7],
        specular: [0.4, 0.4, 0.4],
        ambient: [0, 0, 0],
        opacity: 0.5,
        shininess: 30,
        wireframe: false,
        doubleSided: false,
        wireWidth: 1,
        additive: true,
        maps: { diffuse: map, specular: map },
      },
    ],
    meshes: [
      {
        name: "panel",
        mode: "triangles",
        positions,
        uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
        indices: new Uint16Array([0, 1, 2]),
        groups: [{ start: 0, count: 3, material: "paint" }],
      },
    ],
  };
  const slots: string[] = [];
  const instance = instantiateTds(asset, (_map, slot) => {
    slots.push(slot);
    return null;
  });
  expect(slots).toEqual(["diffuse", "specular"]);
  const m = instance.meshes[0];
  expect(Array.from(m.material.getUniform("color"))).toEqual(
    Array.from(Float32Array.of(0.5, 0.6, 0.7)),
  );
  expect(m.material.opacity).toBe(0.5);
  expect(m.material.blendMode).toBe("additive");
  expect(m.geometry.uvs).toEqual(asset.meshes[0].uvs);
  expect(() =>
    instantiateTds(asset, () => {
      throw new Error("image unavailable");
    }),
  ).toThrow("image unavailable");
  instance.dispose();
});

it("keeps hard face normals and smooths overlapping bit masks across material ranges", () => {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const record = {
    name: "joined",
    mode: "triangles" as const,
    positions,
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
    groups: [
      { start: 0, count: 3, material: "a" },
      { start: 3, count: 3, material: "b" },
    ],
  };
  for (const [masks, expected] of [
    [
      [0, 0],
      [0, 0, 1],
    ],
    [
      [1, 2],
      [0, 0, 1],
    ],
    [
      [3, 1],
      [Math.SQRT1_2, 0, Math.SQRT1_2],
    ],
  ] as const) {
    const instance = instantiateTds({
      masterScale: 1,
      materials: [],
      meshes: [{ ...record, smoothingGroups: new Uint32Array(masks) }],
    });
    const n = instance.meshes[0].geometry.normals!;
    expected.forEach((x, i) => expect(n[i]).toBeCloseTo(x));
    instance.dispose();
  }
});
