import type { ThreeMfAsset } from "@fourjs/assets";
import { Matrix4 } from "@fourjs/math";
import { Texture } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { expect, it, vi } from "vitest";
import { instantiateThreeMf } from "../src/three-mf.js";

function build(): ThreeMfAsset {
  const transform = Float32Array.from(new Matrix4().elements);
  return {
    unit: "meter",
    metersPerUnit: 1,
    ignoredExtensions: [],
    build: [],
    instances: [
      { objectId: 1, transform },
      {
        objectId: 1,
        transform: Float32Array.from(
          new Matrix4().makeTranslation(1, 2, 3).elements,
        ),
      },
    ],
    objects: [
      {
        id: 1,
        name: "part",
        components: [],
        geometry: {
          mode: "triangles",
          positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
          indices: Uint32Array.from([0, 1, 2, 1, 2, 0, 2, 0, 1, 0, 2, 1]),
          uvs: Float32Array.from([0, 0, 1, 0, 0, 1]),
          ranges: [
            { firstIndex: 0, indexCount: 3, propertyId: 2, materialIndex: 0 },
            { firstIndex: 3, indexCount: 3, propertyId: 3 },
            { firstIndex: 6, indexCount: 3, propertyId: 4 },
            { firstIndex: 9, indexCount: 3, propertyId: 3 },
          ],
        },
      },
    ],
    properties: [
      {
        id: 2,
        kind: "base",
        colors: [[1, 0.2, 0.3, 0.4]],
        names: ["lacquer"],
        coords: [],
      },
      ...[3, 4].map((id) => ({
        id,
        kind: "texture" as const,
        textureId: 5,
        colors: [],
        names: [],
        coords: [
          [0, 0],
          [1, 0],
          [0, 1],
        ],
      })),
    ],
    textures: [
      {
        id: 5,
        path: "Textures/face.png",
        contentType: "image/png",
        tileStyleU: "wrap",
        tileStyleV: "clamp",
        data: new Uint8Array([1]),
      },
    ],
  };
}

it("reuses object geometry, resolves embedded texture IDs once and retains each build transform", () => {
  const asset = build();
  const texture = new Texture({
    width: 1,
    height: 1,
    data: new Uint8Array([255, 0, 0, 255]),
  });
  const resolve = vi.fn(() => texture);
  const result = instantiateThreeMf(asset, resolve);
  const [first, second] = result.meshes;
  expect(resolve).toHaveBeenCalledExactlyOnceWith(asset.textures[0]);
  expect(first.name).toBe("part");
  expect(first.geometry).toBe(second.geometry);
  expect(first.geometry.groups.map((g) => g.materialIndex)).toEqual([
    0, 1, 2, 1,
  ]);
  expect(first.geometry.normals).toBeTruthy();
  expect(second.transform.localMatrix.elements.slice(12, 15)).toEqual(
    new Float64Array([1, 2, 3]),
  );
  expect(first.material[0].baseColor).toEqual([1, 0.2, 0.3, 0.4]);
  expect(first.material[0].transparent).toBe(true);
  expect(first.material[1].map).toBe(texture);
  expect(second.material[2]).toBe(first.material[2]);
  const parent = new Group();
  parent.add(result.scene);
  result.dispose();
  result.dispose();
  expect(parent.children).toHaveLength(0);
  expect(first.geometry.disposed).toBe(true);
  expect(first.material.every((m) => m.disposed)).toBe(true);
  expect(texture.disposed).toBe(false);
  texture.dispose();
});

it("rejects unavailable texture resources and build object references", () => {
  const asset = build();
  expect(() => instantiateThreeMf(asset)).toThrow(/texture resolver/);
  expect(() => instantiateThreeMf({ ...asset, objects: [] })).toThrow(
    /build geometry/,
  );
  expect(() => instantiateThreeMf({ ...asset, textures: [] })).toThrow(
    /texture resolver/,
  );
});

it("retains alpha on vertex-colored groups and supplies an unpainted material for empty resources", () => {
  const asset = build(),
    source = asset.objects[0],
    geometry = source.geometry!;
  for (const painted of [true, false]) {
    const instance = instantiateThreeMf({
      ...asset,
      objects: [
        {
          ...source,
          geometry: {
            ...geometry,
            colors: new Float32Array([1, 0, 0, 1, 0, 1, 0, 0.5, 0, 0, 1, 1]),
            indices: painted ? geometry.indices : new Uint32Array(),
            ranges: painted
              ? [
                  {
                    firstIndex: 0,
                    indexCount: geometry.indices.length,
                    propertyId: 2,
                  },
                ]
              : [],
          },
        },
      ],
      properties: [
        {
          id: 2,
          kind: "color",
          colors: [
            [1, 0, 0, 1],
            [0, 1, 0, 0.5],
          ],
          coords: [],
          names: [],
        },
      ],
    });
    expect(instance.meshes[0].material[0].vertexColors).toBe(painted);
    expect(instance.meshes[0].material[0].transparent).toBe(painted);
    instance.dispose();
  }
});
