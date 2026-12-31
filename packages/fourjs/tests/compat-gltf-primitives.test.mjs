import { expect, it, vi } from "vitest";
import { GLTFExporter } from "../src/compat/addons/exporters/GLTFExporter.js";
import { GLTFLoader } from "../src/compat/addons/loaders/GLTFLoader.js";
import * as F from "../src/compat/three.js";

function shape(indexed) {
  const geometry = new F.BufferGeometry()
    .setFromPoints([
      new F.Vector2(-1, -1),
      new F.Vector2(1, -1),
      new F.Vector2(1, 1),
      new F.Vector2(-1, 1),
    ])
    .setAttribute(
      "color",
      new F.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1], 3),
    );
  if (indexed) geometry.setIndex([3, 1, 2, 0]);
  return geometry;
}

function documentOf(data) {
  if (!(data instanceof ArrayBuffer)) return data;
  const length = new DataView(data).getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, length)));
}

it.each([true, false])(
  "preserves distinct glTF line modes, indices and shared point resources (binary %s)",
  async (binary) => {
    const geometry = shape(true);
    const lineMaterial = new F.LineBasicMaterial({
      color: 0x3377ff,
      vertexColors: true,
      transparent: true,
      opacity: 0.75,
    });
    lineMaterial.name = "Stroke";
    lineMaterial.userData = { layer: "routes" };
    const dotMaterial = new F.PointsMaterial({
      color: 0x44dd88,
      vertexColors: true,
    });
    const dots = new F.Points(geometry, dotMaterial);
    dots.position.set(1, 2, 3);
    dots.name = "Dots";
    const segments = new F.LineSegments(geometry, lineMaterial);
    const loop = new F.LineLoop(geometry, lineMaterial);
    const line = new F.Line(geometry, lineMaterial);
    const repeated = line.clone();
    const scene = new F.Scene().add(dots, segments, loop, line, repeated);
    const live = geometry.native;
    const meshes = [];
    const exporter = new GLTFExporter().register(() => ({
      writeMesh(object, definition) {
        meshes.push([object.type, definition.primitives[0].mode]);
      },
    }));
    const output = await exporter.parseAsync(scene, { binary });
    const json = documentOf(output);
    expect(meshes).toEqual([
      ["Points", 0],
      ["LineSegments", 1],
      ["LineLoop", 2],
      ["Line", 3],
    ]);
    expect(json.meshes.map((mesh) => mesh.primitives[0].mode)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(json.nodes[3].mesh).toBe(json.nodes[4].mesh);
    expect(json.materials).toHaveLength(2);
    expect(live.disposed).toBe(false);
    expect(geometry.native).toBe(live);
    expect([...live.indices]).toEqual([3, 1, 2, 0]);
    const result = await new GLTFLoader().parseAsync(output);
    const children = result.scene.children;
    expect(children.map((node) => node.type)).toEqual([
      "Points",
      "LineSegments",
      "LineLoop",
      "Line",
      "Line",
    ]);
    const [points, pairs, closed, strip, again] = children;
    expect(points.position.toArray()).toEqual([1, 2, 3]);
    expect(points.material.isPointsMaterial).toBe(true);
    expect(points.material.color.getHex()).toBe(0x44dd88);
    expect(points.material.sizeAttenuation).toBe(false);
    expect(pairs.material).toBe(closed.material);
    expect(strip.material).toBe(pairs.material);
    expect(strip.material).toMatchObject({
      isLineBasicMaterial: true,
      name: "Stroke",
      userData: { layer: "routes" },
      opacity: 0.75,
      transparent: true,
      vertexColors: true,
    });
    expect(strip.geometry).toBe(again.geometry);
    for (const draw of children) {
      expect([...draw.geometry.index.array]).toEqual([3, 1, 2, 0]);
      draw.syncResources();
    }
    expect([...points.native.source.indices]).toEqual([3, 1, 2, 0]);
    expect([...pairs.native.geometry.indices]).toEqual([3, 1, 2, 0]);
    expect([...closed.native.geometry.indices]).toEqual([
      3, 1, 1, 2, 2, 0, 0, 3,
    ]);
    expect([...strip.native.geometry.indices]).toEqual([3, 1, 1, 2, 2, 0]);
    const persisted = documentOf(
      await exporter.parseAsync(children, { binary }),
    );
    expect(persisted.meshes.map((mesh) => mesh.primitives[0].mode)).toEqual([
      0, 1, 2, 3,
    ]);
    const dispose = vi.spyOn(strip.geometry, "dispose");
    result.dispose();
    result.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(strip.native.geometry.disposed).toBe(true);
    expect(points.native.source.disposed).toBe(true);
    expect(strip.material.native.disposed).toBe(true);
  },
);

it("round-trips unindexed strips and loops without inventing indices or duplicate edges", async () => {
  for (const Type of [F.Line, F.LineLoop]) {
    const source = shape(false);
    const line = new Type(source);
    const binary = await new GLTFExporter().parseAsync(line, { binary: true });
    const result = await new GLTFLoader().parseAsync(binary);
    const draw = result.scene.children[0];
    expect(draw).toBeInstanceOf(Type);
    expect(draw.geometry.index).toBeNull();
    expect(draw.geometry.attributes.position.count).toBe(4);
    expect(draw.material.vertexColors).toBe(false);
    draw.syncResources();
    expect(draw.native.geometry.indices.length).toBe(Type === F.Line ? 6 : 8);
    result.dispose();
  }
});

it("clips source index ranges before strip assembly and discards unmatched segment endpoints", async () => {
  const source = shape(true);
  source.setDrawRange(1, 3);
  const scene = new F.Scene().add(
    new F.Line(source),
    new F.LineSegments(source),
    new F.Points(source),
  );
  const output = await new GLTFExporter().parseAsync(scene);
  const result = await new GLTFLoader().parseAsync(output);
  const [strip, segments, cloud] = result.scene.children;
  expect([...strip.geometry.index.array]).toEqual([1, 2, 0]);
  expect([...segments.geometry.index.array]).toEqual([1, 2]);
  expect([...cloud.geometry.index.array]).toEqual([1, 2, 0]);
  result.dispose();
  source.setDrawRange(1, 1);
  await expect(new GLTFExporter().parseAsync(scene)).rejects.toThrow(
    /at least/,
  );
  expect(source.native.disposed).toBe(false);
});

it("keeps different draw kinds and vertex tints separate even with a common glTF material", async () => {
  const source = shape(false);
  const input = await new GLTFExporter().parseAsync(
    new F.Points(
      source,
      new F.PointsMaterial({ color: 0x224488, vertexColors: true }),
    ),
  );
  const primitive = input.meshes[0].primitives[0];
  input.meshes[0].primitives.push(
    { ...primitive, mode: 3 },
    {
      ...primitive,
      mode: 1,
      attributes: { POSITION: primitive.attributes.POSITION },
    },
  );
  const result = await new GLTFLoader().parseAsync(input);
  const [points, line, segments] = result.scene.children[0].children;
  expect(points.material.isPointsMaterial).toBe(true);
  expect(line.material.isLineBasicMaterial).toBe(true);
  expect(segments.material).not.toBe(line.material);
  expect(line.material.vertexColors).toBe(true);
  expect(segments.material.vertexColors).toBe(false);
  expect(segments.material.color.getHex()).toBe(0x224488);
  result.dispose();
});

it("retains refusal of skin and morph data on primitive scenes", async () => {
  const output = await new GLTFExporter().parseAsync(
    new F.Points(shape(false)),
  );
  const loader = new GLTFLoader();
  output.skins = [{ joints: [0] }];
  output.nodes[0].skin = 0;
  await expect(loader.parseAsync(output)).rejects.toThrow(/skin/i);
  delete output.skins;
  delete output.nodes[0].skin;
  const primitive = output.meshes[0].primitives[0];
  primitive.targets = [{ POSITION: primitive.attributes.POSITION }];
  await expect(loader.parseAsync(output)).rejects.toThrow(/morph/);
});

it("keeps authored distances, supports cancellation and retries the same GLB", async () => {
  const geometry = shape(false);
  const path = new F.Line(
    geometry,
    new F.LineDashedMaterial(),
  ).computeLineDistances();
  const data = await new GLTFExporter().parseAsync(path, { binary: true });
  const loader = new GLTFLoader();
  const first = loader.parseAsync(data);
  loader.abort();
  await expect(first).rejects.toThrow(/abort/i);
  const result = await loader.parseAsync(data);
  const draw = result.scene.children[0];
  expect(draw.type).toBe("Line");
  expect(draw.material.type).toBe("LineBasicMaterial");
  expect([...draw.geometry.attributes.lineDistance.array]).toEqual([
    0, 2, 4, 6,
  ]);
  result.dispose();
});

it("refuses malformed line lists and invalid indices before creating editable objects", async () => {
  const input = await new GLTFExporter().parseAsync(new F.Line(shape(true)));
  const primitive = input.meshes[0].primitives[0];
  primitive.mode = 1;
  input.accessors[primitive.indices].count = 3;
  await expect(new GLTFLoader().parseAsync(input)).rejects.toThrow(
    /multiple of 2/,
  );
  primitive.indices = 1234;
  await expect(new GLTFLoader().parseAsync(input)).rejects.toThrow(/indices/);
});

it("disposes generated point buffers when cancellation wins just before delivery", async () => {
  const loader = new GLTFLoader();
  const model = await loader.parseAsync(
    await new GLTFExporter().parseAsync(new F.Points(shape(false))),
  );
  const points = model.scene.children[0];
  points.syncResources();
  vi.spyOn(loader, "fetchAndParse").mockImplementationOnce(async () => {
    loader.abort();
    return model;
  });
  await expect(loader.loadAsync("cancel.gltf")).rejects.toThrow(/abort/i);
  expect(points.native.source.disposed).toBe(true);
  expect(points.material.native.disposed).toBe(true);
});

it.each([true, false])(
  "rejects incomplete mesh edits while preserving visible point draws (binary %s)",
  async (binary) => {
    const geometry = shape(false).setIndex([0, 1, 2]);
    const mesh = new F.Mesh(geometry);
    const points = new F.Points(geometry);
    const scene = new F.Scene().add(points, mesh);
    const exporter = new GLTFExporter();
    try {
      geometry.setIndex([0, 1, 2, 0]);
      await expect(exporter.parseAsync(scene, { binary })).rejects.toThrow(
        /complete triangles/,
      );
      mesh.visible = false;
      const visible = documentOf(await exporter.parseAsync(scene, { binary }));
      expect(visible.meshes.map((m) => m.primitives[0].mode)).toEqual([0]);
      await expect(
        exporter.parseAsync(scene, { binary, onlyVisible: false }),
      ).rejects.toThrow(/complete triangles/);
      geometry.setIndex([0, 1, 2]);
      mesh.visible = true;
      const corrected = documentOf(
        await exporter.parseAsync(scene, { binary }),
      );
      expect(corrected.meshes.map((m) => m.primitives[0].mode ?? 4)).toEqual([
        0, 4,
      ]);
    } finally {
      geometry.dispose();
      mesh.material.dispose();
      points.dispose();
      points.material.dispose();
    }
  },
);
