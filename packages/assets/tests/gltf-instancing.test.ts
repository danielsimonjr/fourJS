import { expect, it } from "vitest";
import { createGltfLoader } from "../src/gltf.js";

const extension = "EXT_mesh_gpu_instancing";
function fixture(attributes: Record<string, number>) {
  const positions = Float32Array.of(1, 2, 3);
  const rotations = Int8Array.of(-128, 0, 0, 0);
  const identifiers = Uint32Array.of(0xffffffff);
  const bytes = Buffer.concat([
    Buffer.from(positions.buffer),
    Buffer.from(rotations.buffer),
    Buffer.from(identifiers.buffer),
  ]);
  return {
    asset: { version: "2.0" },
    extensionsRequired: [extension],
    extensionsUsed: [extension],
    buffers: [
      {
        uri: "data:application/octet-stream;base64," + bytes.toString("base64"),
        byteLength: bytes.length,
      },
    ],
    bufferViews: [
      { buffer: 0, byteLength: 12 },
      { buffer: 0, byteOffset: 12, byteLength: 4 },
      { buffer: 0, byteOffset: 16, byteLength: 4 },
    ],
    accessors: [
      { bufferView: 0, type: "VEC3", count: 1, componentType: 5126 },
      {
        bufferView: 1,
        type: "VEC4",
        count: 1,
        componentType: 5120,
        normalized: true,
      },
      { bufferView: 2, type: "SCALAR", count: 1, componentType: 5125 },
    ],
    meshes: [{ primitives: [{ mode: 0, attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0, extensions: { [extension]: { attributes } } }],
  };
}
const load = (doc: unknown) =>
  createGltfLoader().load(new Response(JSON.stringify(doc)), "instanced.gltf");
it("decodes signed normalized rotations and exact unsigned custom identifiers", async () => {
  const asset = await load(fixture({ ROTATION: 1, SCALE: 0, _ID: 2 }));
  const instances = asset.nodes[0].instances!;
  expect(instances.count).toBe(1);
  expect([...instances.attributes.get("ROTATION")!]).toEqual([-1, 0, 0, 0]);
  expect([...instances.attributes.get("SCALE")!]).toEqual([1, 2, 3]);
  expect([...instances.attributes.get("_ID")!]).toEqual([4294967295]);
  expect(asset.ignored).toEqual([]);
});
it("rejects invalid instance layouts before scene assembly", async () => {
  await expect(load(fixture({}))).rejects.toThrow(/nonempty/);
  await expect(load(fixture({ POSITION: 0 }))).rejects.toThrow(
    /Unknown instance attribute/,
  );
  await expect(load(fixture({ TRANSLATION: 1 }))).rejects.toThrow(/VEC3/);
  const missing = fixture({ SCALE: 0 });
  Reflect.deleteProperty(missing.nodes[0], "mesh");
  await expect(load(missing)).rejects.toThrow(/requires a mesh/);
  const mixed = fixture({ SCALE: 0, _ID: 2 });
  mixed.accessors[2].count = 2;
  await expect(load(mixed)).rejects.toThrow(/counts differ|bufferView/);
});
