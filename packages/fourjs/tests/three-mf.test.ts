import type { ThreeMfAsset } from "@fourjs/assets";
import { Matrix4 } from "@fourjs/math";
import { Texture } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { expect, it, vi } from "vitest";
import { instantiateTexturedThreeMf } from "../src/three-mf-images.js";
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

it("uses opaque and alpha extension vertex colors on unbound ranges without changing ordinary materials", () => {
  const asset = build(),
    base = asset.objects[0],
    geometry = base.geometry!;
  const colors = (alpha: number) =>
    new Float32Array([1, 0, 0, alpha, 0, 1, 0, 1, 0, 0, 1, 1]);
  const objects = [0.5, 1, 1].map((alpha, i) => ({
    ...base,
    id: i + 1,
    geometry: {
      ...geometry,
      vertexColors: i !== 2,
      colors: colors(alpha),
      indices: Uint32Array.of(0, 1, 2),
      ranges: [{ firstIndex: 0, indexCount: 3 }],
    },
  }));
  const instance = instantiateThreeMf({
    ...asset,
    objects,
    instances: objects.map((o) => ({
      objectId: o.id,
      transform: asset.instances[0].transform,
    })),
  });
  expect(
    instance.meshes.map((m) => [
      m.material[0].vertexColors,
      m.material[0].transparent,
    ]),
  ).toEqual([
    [true, true],
    [true, false],
    [false, false],
  ]);
  instance.dispose();
});

it("shares lattice draws across build instances, displays mixed triangle meshes, and releases the smooth joint material", () => {
  const source = build(),
    base = source.objects[0];
  const asset: ThreeMfAsset = {
    ...source,
    objects: [
      {
        ...base,
        lattice: {
          capped: false,
          beams: [
            {
              start: [0, 0, 0],
              end: [1, 0, 0],
              startRadius: 0.1,
              endRadius: 0.2,
            },
          ],
          balls: [{ center: [1, 0, 0], radius: 0.2 }],
        },
        geometry: {
          ...base.geometry!,
          ranges: [],
          indices: Uint32Array.of(0, 1, 2),
        },
      },
    ],
  };
  const inst = instantiateThreeMf(asset);
  expect(inst.meshes).toHaveLength(4);
  expect(inst.meshes[1].geometry).toBe(inst.meshes[3].geometry);
  expect(inst.meshes[1].material).toBe(inst.meshes[3].material);
  expect(inst.meshes[1].material[0].flatShading).toBe(false);
  expect(inst.meshes[1].geometry.drawCount / 3).toBe(96);
  const dispose = vi.spyOn(inst.meshes[1].geometry, "dispose");
  const material = vi.spyOn(inst.meshes[1].material[0], "dispose");
  inst.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(material).toHaveBeenCalledTimes(1);
  const empty = instantiateThreeMf({
    ...source,
    objects: [
      {
        ...base,
        lattice: { capped: true, beams: [], balls: [] },
        geometry: { ...base.geometry!, ranges: [] },
      },
    ],
  });
  expect(empty.meshes).toHaveLength(2);
  empty.dispose();
});

it("decodes a shared image part once for distinct samplers and owns the resulting textures", async () => {
  const asset = build();
  const first = {
    ...asset.textures[0],
    filter: "nearest",
    tileStyleU: "mirror",
  };
  const second = {
    ...first,
    id: 6,
    filter: "linear",
    tileStyleU: "none",
    tileStyleV: "wrap",
  };
  const decode = vi.fn(() =>
    Promise.resolve({
      width: 1,
      height: 1,
      data: Uint8Array.from([4, 5, 6, 255]),
    }),
  );
  const result = await instantiateTexturedThreeMf(
    {
      ...asset,
      properties: asset.properties.map((p) =>
        p.id === 4 ? { ...p, textureId: 6 } : p,
      ),
      textures: [first, second, { ...second, id: 7, path: "unused.png" }],
    },
    { decode },
  );
  const [a, b] = result.meshes[0].material
    .slice(1)
    .map((m) => m.map as Texture);
  expect(decode).toHaveBeenCalledTimes(1);
  expect(a.source.data).toBe(b.source.data);
  expect(a.source).toMatchObject({
    colorSpace: "srgb",
    filter: "nearest",
    minFilter: "nearest",
    mipmaps: false,
    wrapS: "mirrored-repeat",
    wrapT: "clamp-to-edge",
  });
  expect(b.source).toMatchObject({
    colorSpace: "srgb",
    filter: "linear",
    minFilter: "linear",
    mipmaps: false,
    wrapS: "clamp-to-edge",
    wrapT: "repeat",
  });
  result.dispose();
  expect(a.disposed && b.disposed).toBe(true);
});
it("releases allocated 3MF textures if decoding a model image fails", async () => {
  const dispose = vi.spyOn(Texture.prototype, "dispose");
  try {
    await expect(
      instantiateTexturedThreeMf(build(), {
        decode: () => Promise.reject(new Error("invalid model image")),
      }),
    ).rejects.toThrow();
    expect(dispose).toHaveBeenCalledTimes(1);
  } finally {
    dispose.mockRestore();
  }
});
