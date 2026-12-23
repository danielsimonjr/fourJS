import { expect, it } from "vitest";
import { createRhinoLoader } from "../src/index.js";
import { rhinoFixture } from "./rhino-fixture.js";
const bytes = rhinoFixture("cached");
it("imports real OpenNURBS meshes, point clouds, cached faces and extrusions without rotating model coordinates", async () => {
  const asset = await createRhinoLoader().load(
    new Response(bytes),
    "cached.3dm",
  );
  expect(asset.layers[0].name).toBe("Design");
  expect(asset.objects.map((o) => o.name)).toEqual([
    "Quad",
    "Cloud",
    "Cached face",
    "Cached extrusion",
    "Point",
    "Curve",
  ]);
  expect(asset.skipped).toHaveLength(0);
  expect(asset.objects[5].primitives[0]).toMatchObject({
    mode: "lines",
    indices: Uint32Array.of(0, 1),
  });
  expect(createRhinoLoader().parse(bytes)).toEqual(asset);
  expect(() => createRhinoLoader({ maximumBytes: 3 }).parse(bytes)).toThrow(
    /maximumBytes/,
  );
  const quad = asset.objects[0].primitives[0];
  expect(Array.from(quad.positions)).toEqual([
    0, 0, 3, 2, 0, 3, 2, 1, 3, 0, 1, 3,
  ]);
  expect(Array.from(quad.indices!)).toEqual([0, 1, 2, 2, 3, 0]);
  expect(Array.from(quad.uvs!)).toEqual([0, 0, 1, 0, 1, 1, 0, 1]);
  expect(quad.colors![0]).toBeCloseTo(0.21586, 4);
  expect(asset.objects[2].primitives).toEqual([quad]);
  expect(asset.objects[3].primitives).toEqual([quad]);
  const cloud = asset.objects[1].primitives[0];
  expect(cloud.mode).toBe("points");
  expect(Array.from(cloud.positions)).toEqual([2, 3, 4]);
  expect(Array.from(cloud.normals!)).toEqual([0, 1, 0]);
  expect(asset.objects[4].color[1]).toBeCloseTo(0.21586, 4);
  expect(Array.from(asset.objects[4].primitives[0].positions)).toEqual([
    1, 2, 3,
  ]);
});
it("rejects oversized input, decoded meshes and invalid archives", async () => {
  await expect(
    createRhinoLoader({ maximumBytes: 8 }).load(new Response(bytes), "x"),
  ).rejects.toThrow(/maximumBytes/);
  await expect(
    createRhinoLoader({ maximumDecodedBytes: 12 }).load(
      new Response(bytes),
      "x",
    ),
  ).rejects.toThrow(/maximumDecodedBytes/);
  await expect(
    createRhinoLoader().load(new Response(new Uint8Array(8)), "x"),
  ).rejects.toThrow(/3DM/);
});

it("retains plain point clouds and reports an extrusion without render meshes", async () => {
  const asset = await createRhinoLoader().load(
    new Response(rhinoFixture("uncached")),
    "plain.3dm",
  );
  expect(asset.objects[0].primitives[0]).toEqual({
    mode: "points",
    positions: new Float32Array([0, 0, 1]),
    indices: undefined,
    normals: undefined,
    uvs: undefined,
    colors: undefined,
  });
  expect(asset.skipped).toEqual(["c0f9c8ad-aa8b-e44b-a183-2da44bc4eb4a"]);
});

it("preserves exact line and polyline vertices, samples smooth curves, and resolves ordered block members", () => {
  const bytes = rhinoFixture("scene"),
    loader = createRhinoLoader();
  const model = loader.parse(bytes);
  expect(model.skipped).toEqual([]);
  expect(model.objects.map((o) => o.name)).toEqual([
    "Segment",
    "Polyline",
    "Arc",
    "Spline",
    "Degree-one spline",
    "Composite",
    "West",
    "East",
  ]);
  const parts = model.objects.map((o) => o.primitives);
  expect([...parts[0][0].positions]).toEqual([0, 0, 0, 2, 0, 1]);
  expect([...parts[1][0].indices!]).toEqual([0, 1, 1, 2, 2, 3]);
  expect(parts[2][0].positions.length).toBeGreaterThanOrEqual(35 * 3);
  expect(parts[3][0].positions).toHaveLength(300);
  expect(parts[4][0].positions).toEqual(parts[1][0].positions);
  expect(parts[5]).toHaveLength(2);
  const placements = model.objects.slice(-2).map((o) => o.instance!);
  expect(placements[0].definitionId).toBe(placements[1].definitionId);
  expect(placements.map((p) => p.transform.slice(12, 15))).toEqual([
    [-2, 2, 1],
    [3, 2, 4],
  ]);
  expect(
    model
      .definitions!.get(placements[0].definitionId)!
      .map((child) => child.name),
  ).toEqual(["Block diagonal"]);
  expect(() =>
    createRhinoLoader({ maximumDecodedBytes: 256 }).parse(bytes),
  ).toThrow(/maximumDecodedBytes/);
});

it("reads all four world emitters and records unsupported linear lights by UUID", () => {
  const bytes = rhinoFixture("scene_lights");
  const asset = createRhinoLoader().parse(bytes);
  const lights = asset.objects.flatMap((o) => (o.light ? [o.light] : []));
  expect(lights.map((l) => l.type)).toEqual([
    "point",
    "directional",
    "spot",
    "rectangular",
  ]);
  expect(lights[0]).toMatchObject({
    position: [3, 2, 1],
    color: [128 / 255, 64 / 255, 200 / 255],
    intensity: 2.5,
    enabled: true,
    castsShadows: false,
  });
  expect(lights[1]).toMatchObject({
    direction: [0, -1, 0],
    castsShadows: true,
  });
  expect(lights[2]).toMatchObject({ angle: 0.45, hotSpot: 0.4 });
  expect(lights[3]).toMatchObject({ width: [0, 0, -4], length: [-6, 0, 0] });
  expect(asset.skipped).toHaveLength(1);
  expect(asset.skipped[0]).toMatch(/^[0-9a-f-]{36}$/i);
});

it("charges world light numeric components against the model decode limit", () => {
  const bytes = rhinoFixture("point_light");
  expect(() =>
    createRhinoLoader({ maximumDecodedBytes: 55 }).parse(bytes),
  ).toThrow(/maximumDecodedBytes/);
  expect(
    createRhinoLoader({ maximumDecodedBytes: 56 }).parse(bytes).objects[0].light
      ?.type,
  ).toBe("point");
});

it("preflights SubD growth before refinement and mesh allocation, then reuses the decoder", () => {
  const bytes = rhinoFixture("subd_creases");
  for (const value of [-1, 0.5, Infinity])
    expect(() => createRhinoLoader({ subdivisionLevel: value })).toThrow(
      /subdivisionLevel/,
    );
  for (const level of [0, 3, 64]) {
    expect(() =>
      createRhinoLoader({
        subdivisionLevel: level,
        maximumDecodedBytes: 100,
      }).parse(bytes),
    ).toThrow(/SubD.*maximumDecodedBytes/);
  }
  const cage = createRhinoLoader({ subdivisionLevel: 0 }).parse(bytes);
  expect(cage.objects[0].primitives[0].indices).toHaveLength(36);
  const refined = createRhinoLoader().parse(bytes);
  expect(refined.skipped).toEqual([]);
  expect(refined.objects[0].primitives[0].indices).toHaveLength(2304);
});

it("decodes model and block text dots without a canvas and charges their strings and coordinates", () => {
  const bytes = rhinoFixture("scene_text");
  const read = (maximumDecodedBytes: number) =>
    createRhinoLoader({ maximumDecodedBytes }).parse(bytes);
  const asset = read(8192);
  const label = asset.objects.find((o) => o.name === "Model label")!;
  expect(label.textDot).toEqual({
    text: "North 23",
    fontHeight: 18,
    fontFace: "monospace",
    point: [1, 2, 3],
    background: [24, 86, 138, 128],
  });
  expect(asset.layers.find((l) => l.index === label.layerIndex)?.name).toBe(
    "Annotations",
  );
  const member = [...asset.definitions!.values()]
    .flat()
    .find((o) => o.name === "Block label")!;
  expect(member.textDot).toEqual(label.textDot);
  const used = 8192 - asset.textDotRasterBytes!;
  expect(read(used).textDotRasterBytes).toBe(0);
  expect(() => read(used - 1)).toThrow(/maximumDecodedBytes/);
});
