import { readFileSync } from "node:fs";
import rhino3dm from "rhino3dm";
import { createRhinoLoader } from "@fourjs/assets";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Group, resolveWorldTransforms } from "@fourjs/scene";
import { rhinoSceneFixture } from "../../assets/tests/rhino-scene-fixture.js";
import type { Texture } from "@fourjs/render";
import { expect, it, vi } from "vitest";
import { instantiateRhino } from "../src/rhino.js";

const codec = await rhino3dm();

it("builds native point and surface draws from an actual 3DM and releases them", async () => {
  const bytes = Uint8Array.from(
    readFileSync(
      new URL("../../assets/tests/fixtures/rhino/cached.3dm", import.meta.url),
    ),
  ).buffer;
  const asset = await createRhinoLoader(codec).load(
    new Response(bytes),
    "scene.3dm",
  );
  const instance = instantiateRhino(asset);
  const root = new Group();
  root.add(instance.scene);
  expect(instance.scene.children[0].name).toBe("Design");
  expect(instance.meshes.map((m) => m.geometry.mode)).toEqual([
    "triangles",
    "points",
    "triangles",
    "triangles",
    "points",
    "lines",
  ]);
  expect(instance.meshes[0].material).toBeInstanceOf(StandardMaterial);
  expect(instance.meshes[1].material).toBeInstanceOf(UnlitMaterial);
  expect(instance.meshes[1].material.vertexColors).toBe(true);
  expect(instance.meshes[4].material.vertexColors).toBe(false);
  expect(instance.meshes[5].material).toBeInstanceOf(UnlitMaterial);
  expect(instance.meshes[5].geometry.indices).toEqual(Uint32Array.of(0, 1));
  expect(instance.meshes[2].geometry.indices).toEqual(
    instance.meshes[0].geometry.indices,
  );
  instance.dispose();
  expect(root.children).toHaveLength(0);
  for (const m of instance.meshes) {
    expect(m.geometry.disposed).toBe(true);
    expect(m.material.disposed).toBe(true);
  }
});
it("honors object and ancestor layer visibility and gives unlayered objects a root", () => {
  const obj = {
    id: "object",
    name: "object",
    layerIndex: 7,
    visible: false,
    color: [1, 1, 1, 1] as const,
    primitives: [
      {
        mode: "triangles" as const,
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      },
    ],
  };
  const instance = instantiateRhino({
    layers: [
      { id: "B", parentId: "A", index: 7, name: "inner", visible: true },
      { id: "A", parentId: "", index: 2, name: "outer", visible: false },
    ],
    objects: [obj, { ...obj, layerIndex: -1 }],
    skipped: [],
  });
  expect(instance.scene.children[0].visible).toBe(false);
  expect(instance.scene.children[0].children[0].children[0].visible).toBe(
    false,
  );
  expect(instance.scene.children[1].name).toBe("object");
  expect(instance.meshes[0].geometry.normals).toHaveLength(9);
  instance.dispose();
});

it("retains native shear and nested block placements while sharing and releasing their draw resources", async () => {
  const { bytes } = await rhinoSceneFixture(codec),
    asset = createRhinoLoader(codec).parse(bytes);
  const [west, east] = asset.objects.slice(-2);
  const block = {
    ...west,
    name: "Assembly",
    instance: {
      definitionId: "nested",
      transform: [1, 0, 0, 0, 0.5, 1, 0, 0, 0, 0, 1, 0, 1, 0, 2, 1],
    },
  };
  const definitions = new Map(asset.definitions);
  definitions.set("nested", [west, east]);
  const model = { ...asset, objects: [block], definitions };
  const scene = instantiateRhino(model);
  resolveWorldTransforms(scene.scene);
  expect(
    scene.meshes.map((mesh) => [
      ...mesh.transform.worldMatrix.elements.slice(12, 15),
    ]),
  ).toEqual([
    [0, 2, 3],
    [5, 2, 6],
  ]);
  expect(scene.meshes[0].geometry).toBe(scene.meshes[1].geometry);
  expect(scene.meshes[0].material).toBe(scene.meshes[1].material);
  scene.dispose();
  expect(scene.meshes[0].geometry.disposed).toBe(true);
  expect(() => instantiateRhino(model, { maximumBlockObjects: 2 })).toThrow(
    /maximumBlockObjects/,
  );
  expect(() => instantiateRhino(model, { maximumBlockObjects: -1 })).toThrow(
    /maximumBlockObjects/,
  );
  definitions.set("nested", [block]);
  expect(() => instantiateRhino(model)).toThrow(/Cyclic/);
});

it("preserves spot falloff and arbitrary rectangular axes inside a placed block", async () => {
  const { bytes } = await rhinoSceneFixture(codec, true);
  const asset = createRhinoLoader(codec).parse(bytes);
  const spot = asset.objects.find((object) => object.light?.type === "spot")!;
  const area = asset.objects.find(
    (object) => object.light?.type === "rectangular",
  )!;
  if (area.light?.type !== "rectangular")
    throw new Error("Missing rectangular light");
  const rotated = {
    ...area,
    light: {
      ...area.light,
      enabled: false,
      position: [0, 0, 0] as const,
      width: [2, 2, 0] as const,
      length: [0, 0, 4] as const,
      direction: [2, -2, 0] as const,
    },
  };
  const placement = asset.objects.find((object) => object.instance)!;
  const model = instantiateRhino({
    ...asset,
    objects: [placement],
    definitions: new Map([[placement.instance!.definitionId, [spot, rotated]]]),
  });
  try {
    resolveWorldTransforms(model.scene);
    const [cone, rectangle] = model.lights;
    if (!("outerConeAngle" in cone) || !("width" in rectangle))
      throw new Error("Missing native lights");
    expect(cone.outerConeAngle).toBeCloseTo(0.45);
    expect(cone.innerConeAngle).toBeCloseTo(0.18);
    expect(cone.shadow.normalBias).toBe(0.1);
    const beam = cone.transform.worldMatrix.elements.slice(8, 11);
    expect(-beam[0]).toBeCloseTo(0);
    expect(-beam[1]).toBeCloseTo(-1);
    expect(-beam[2]).toBeCloseTo(0);
    expect(rectangle.visible).toBe(false);
    expect(rectangle.width).toBeCloseTo(Math.sqrt(8));
    expect(rectangle.height).toBe(4);
    const m = rectangle.transform.worldMatrix.elements;
    expect([...m.slice(12, 15)]).toEqual([-1, 3, 3]);
    expect(-m[8]).toBeCloseTo(Math.SQRT1_2);
    expect(-m[9]).toBeCloseTo(-Math.SQRT1_2);
    expect(-m[10]).toBeCloseTo(0);
  } finally {
    model.dispose();
  }
});

it("defers text rasterization until placement and rejects it without a canvas", async () => {
  const { bytes } = await rhinoSceneFixture(codec, false, true);
  const asset = createRhinoLoader(codec).parse(bytes);
  expect(() => instantiateRhino(asset)).toThrow(/2D canvas/);
  expect(instantiateRhino({ ...asset, objects: [] }).textDots).toEqual([]);
});

it("shares a bounded raster across placements, flips canvas rows and releases each resource", async () => {
  const { bytes } = await rhinoSceneFixture(codec, false, true);
  const asset = createRhinoLoader(codec).parse(bytes);
  class Surface {
    getContext() {
      return {
        measureText: () => ({ width: 10 }),
        setTransform: vi.fn(),
        fillRect: vi.fn(),
        fillText: vi.fn(),
        getImageData(_x: number, _y: number, w: number, h: number) {
          const data = new Uint8ClampedArray(w * h * 4);
          data[0] = 12;
          data[(h - 1) * w * 4] = 34;
          return { data };
        },
      };
    }
  }
  vi.stubGlobal("OffscreenCanvas", Surface);
  try {
    const size = 20 * 28 * 4;
    expect(() =>
      instantiateRhino({ ...asset, textDotRasterBytes: 2 * size - 1 }),
    ).toThrow(/maximumDecodedBytes/);
    const app = instantiateRhino({ ...asset, textDotRasterBytes: 2 * size });
    try {
      const dots = app.textDots.filter((s) => s.name === "Block label");
      expect(dots).toHaveLength(2);
      expect(dots[0].material).toBe(dots[1].material);
      expect(dots[0].geometry).not.toBe(dots[1].geometry);
      const texture = dots[0].material.texture as Texture;
      expect(texture.data![0]).toBe(34);
      expect(texture.data![(texture.height - 1) * texture.width * 4]).toBe(12);
      app.dispose();
      expect(texture.disposed).toBe(true);
      expect(
        dots.every((s) => s.geometry.disposed && s.material.disposed),
      ).toBe(true);
    } finally {
      app.dispose();
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it("rejects invalid deferred raster budgets on hand-authored models", () => {
  for (const textDotRasterBytes of [
    NaN,
    Infinity,
    -1,
    2.5,
    Number.MAX_SAFE_INTEGER + 1,
  ])
    expect(() =>
      instantiateRhino({
        objects: [],
        layers: [],
        skipped: [],
        textDotRasterBytes,
      }),
    ).toThrow(/nonnegative safe integer/);
});
