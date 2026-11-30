import { expect, it } from "vitest";
import { createGltfLoader } from "@fourjs/assets";
import {
  BufferAttribute,
  Float16BufferAttribute,
  BufferGeometry,
  exportMeshHierarchyGlb,
  exportGeometryGlb,
} from "@fourjs/geometry";
import { instantiateGltf } from "fourJS";
import { Mesh } from "@fourjs/render";
import { validateBytes } from "gltf-validator";

function customDocument() {
  const buffer = Buffer.alloc(72);
  const values = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  values.forEach((v, i) => buffer.writeFloatLE(v, i * 4));
  for (let i = 0; i < 3; i++) buffer.set([1 + i, 2 + i, 3 + i], 40 + i * 8);
  buffer[60] = 1;
  buffer.set([128, 0, 127], 64);
  return {
    asset: { version: "2.0" },
    buffers: [
      {
        uri:
          "data:application/octet-stream;base64," + buffer.toString("base64"),
        byteLength: buffer.length,
      },
    ],
    bufferViews: [
      { buffer: 0, byteLength: 36, target: 34962 },
      {
        buffer: 0,
        byteOffset: 36,
        byteLength: 24,
        byteStride: 8,
        target: 34962,
      },
      { buffer: 0, byteOffset: 60, byteLength: 1 },
      { buffer: 0, byteOffset: 64, byteLength: 3 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
      {
        bufferView: 1,
        byteOffset: 4,
        componentType: 5120,
        normalized: true,
        count: 3,
        type: "VEC3",
        sparse: {
          count: 1,
          indices: { bufferView: 2, componentType: 5121 },
          values: { bufferView: 3 },
        },
      },
    ],
    meshes: [
      {
        primitives: [
          {
            attributes: {
              POSITION: 0,
              _wind: 1,
              _position: 1,
              _gltfAttribute0: 1,
            },
            mode: 4,
          },
        ],
      },
    ],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  };
}
it("carries a sparse overlay on interleaved signed bytes through native names, geometry cloning and grouped GLB reimport", async () => {
  const original = customDocument();
  const asset = await createGltfLoader().load(
    new Response(JSON.stringify(original)),
    "input.gltf",
  );
  const instance = instantiateGltf(asset);
  const mesh = instance.nodes[0] as Mesh;
  const geo = mesh.geometry.clone();
  const attribute = geo.getAttribute("wind")!;
  expect(attribute.array).toEqual(Int8Array.of(1, 2, 3, -128, 0, 127, 3, 4, 5));
  expect(attribute.normalized).toBe(true);
  expect(attribute.toFloat32()[3]).toBe(-1);
  expect(geo.getAttribute("gltfAttribute1")?.semantic).toBe("_position");
  expect(geo.getAttribute("gltfAttribute0")?.semantic).toBe("_gltfAttribute0");
  const bytes = exportMeshHierarchyGlb(
    [
      {
        geometry: geo,
        draws: [
          { start: 0, count: 3 },
          { start: 0, count: 3 },
        ],
      },
    ],
    [0],
  );
  const report = await validateBytes(new Uint8Array(bytes));
  expect(report.issues.numErrors, JSON.stringify(report.issues.messages)).toBe(
    0,
  );
  const json = JSON.parse(
    new TextDecoder().decode(
      new Uint8Array(bytes, 20, new DataView(bytes).getUint32(12, true)),
    ),
  );
  const [a, b] = json.meshes[0].primitives;
  expect(a.attributes).toEqual(b.attributes);
  const accessor = json.accessors[a.attributes._wind];
  expect(accessor).toMatchObject({
    componentType: 5120,
    normalized: true,
    type: "VEC3",
    count: 3,
  });
  expect(json.bufferViews[accessor.bufferView]).toMatchObject({
    byteStride: 4,
    target: 34962,
  });
  const restored = await createGltfLoader().load(
    new Response(bytes),
    "output.glb",
  );
  for (const prim of restored.meshes[0].primitives)
    expect(prim.customAttributes).toEqual(
      asset.meshes[0].primitives[0].customAttributes,
    );
  geo.dispose();
  asset.dispose();
  restored.dispose();
});
it("exports authored vertex inputs with legal component widths while retaining instance data locally", async () => {
  const g = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0),
    mode: "points",
  });
  g.setAttribute("byte", new BufferAttribute(Uint8Array.of(1), 1));
  g.setAttribute(
    "signed",
    new BufferAttribute(Int16Array.of(-32768, 123, 32767), 3, true),
  );
  g.setAttribute("wide", new BufferAttribute(Uint16Array.of(65535, 1), 2));
  g.setAttribute(
    "vector",
    new BufferAttribute(Float32Array.of(-1, 2, 3, 4), 4),
  );
  g.setAttribute(
    "perInstance",
    new BufferAttribute(Float32Array.of(7), 1, false, "instance"),
  );
  const bytes = exportGeometryGlb(g);
  const { issues } = await validateBytes(new Uint8Array(bytes));
  expect(issues.numErrors, JSON.stringify(issues.messages)).toBe(0);
  const asset = await createGltfLoader().load(
    new Response(bytes),
    "points.glb",
  );
  const result = asset.meshes[0].primitives[0].customAttributes!;
  expect(result.map((s) => s.semantic)).toEqual([
    "_byte",
    "_signed",
    "_wide",
    "_vector",
  ]);
  for (const s of result)
    expect(s.array).toEqual(g.getAttribute(s.semantic.slice(1))?.array);
  for (const bad of [
    new BufferAttribute(Uint32Array.of(1), 1),
    new BufferAttribute(Float32Array.of(0.5), 1, true),
    new BufferAttribute(Float32Array.of(Infinity), 1),
  ]) {
    g.setAttribute("invalid", bad);
    expect(() => exportGeometryGlb(g)).toThrow(/glTF custom/);
  }
  asset.dispose();
  g.dispose();
});

it("checks custom accessor layout, counts, floating-point finiteness and sparse expansion budgets", async () => {
  const load = (doc: ReturnType<typeof customDocument>, options = {}) =>
    createGltfLoader(options).load(
      new Response(JSON.stringify(doc)),
      "input.gltf",
    );
  for (const invalid of [
    { type: "MAT2" },
    { componentType: 5125 },
    { componentType: 5126, normalized: true },
    { count: 4 },
  ]) {
    const doc = customDocument();
    Object.assign(doc.accessors[1], invalid);
    await expect(load(doc)).rejects.toThrow();
  }
  const doc = customDocument();
  await expect(load(doc, { maximumSparseBytes: 8 })).rejects.toThrow(
    /maximumSparseBytes/,
  );
  Object.assign(doc.accessors[1], {
    bufferView: 0,
    byteOffset: 0,
    normalized: false,
    sparse: undefined,
    componentType: 5126,
  });
  const bad = Buffer.alloc(36);
  bad.writeFloatLE(Infinity);
  doc.buffers.push({
    uri: "data:application/octet-stream;base64," + bad.toString("base64"),
    byteLength: 36,
  });
  doc.bufferViews.push({ buffer: 1, byteOffset: 0, byteLength: 36 });
  doc.accessors[1].bufferView = 4;
  await expect(load(doc)).rejects.toThrow(/Non-finite custom/);
});

it("exports half-float words and normalized binary16 as float accessors", async () => {
  const g = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
  });
  for (const normalized of [false, true]) {
    const attr = new Float16BufferAttribute([0xb800, 0, 0x7800], 1, normalized);
    g.setAttribute("data", attr);
    const file = exportGeometryGlb(g);
    const report = await validateBytes(new Uint8Array(file));
    expect(report.issues.numErrors).toBe(0);
    const scene = instantiateGltf(
      await createGltfLoader().load(new Response(file), "test.glb"),
    );
    const copied = (scene.nodes[0] as Mesh).geometry.getAttribute("data")!;
    expect(copied.array).toEqual(attr.toFloat32());
    expect(copied.normalized).toBe(false);
  }
});
