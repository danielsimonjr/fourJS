import { expect, it } from "vitest";
import { createGltfLoader } from "../src/gltf.js";
const ext = "KHR_mesh_quantization";
function fixture(componentType: number, normalized: boolean, values: number[]) {
  const raw =
    componentType === 5120
      ? Int8Array.from(values)
      : componentType === 5121
        ? Uint8Array.from(values)
        : componentType === 5122
          ? Int16Array.from(values)
          : componentType === 5123
            ? Uint16Array.from(values)
            : Uint32Array.from(values);
  const uri =
    "data:application/octet-stream;base64," +
    Buffer.from(raw.buffer).toString("base64");
  const attributes: Record<string, number> = { POSITION: 0 };
  const primitive: {
    mode: number;
    attributes: Record<string, number>;
    targets?: Record<string, number>[];
  } = { mode: 0, attributes };
  return {
    asset: { version: "2.0" },
    extensionsRequired: [ext],
    extensionsUsed: [ext],
    buffers: [{ byteLength: raw.byteLength, uri }],
    bufferViews: [{ buffer: 0, byteLength: raw.byteLength }],
    accessors: [
      { count: 1, bufferView: 0, type: "VEC3", componentType, normalized },
    ],
    meshes: [{ primitives: [primitive] }],
  };
}
const load = (doc: unknown) =>
  createGltfLoader().load(new Response(JSON.stringify(doc)), "quant.gltf");
it("decodes each signed and unsigned component width, including saturation at negative extrema", async () => {
  for (const [type, min, max] of [
    [5120, -128, 127],
    [5121, 0, 255],
    [5122, -32768, 32767],
    [5123, 0, 65535],
  ]) {
    for (const norm of [false, true]) {
      const doc = fixture(type, norm, [min, 2, max]);
      const cloud = (await load(doc)).meshes[0].primitives[0];
      expect([...cloud.positions]).toEqual(
        norm ? [min === 0 ? 0 : -1, Math.fround(2 / max), 1] : [min, 2, max],
      );
    }
  }
  const doc = fixture(5122, false, [-5, 6, 7]);
  doc.extensionsRequired = [];
  expect((await load(doc)).ignored).toEqual([]);
  doc.extensionsUsed = [];
  await expect(load(doc)).rejects.toThrow(/component type/);
  await expect(load(fixture(5125, false, [1, 2, 3]))).rejects.toThrow(
    /component type/,
  );
});
it("keeps tangent, normal, morph, and ordinary color encoding rules independent", async () => {
  for (const [type, norm, semantic] of [
    [5121, true, "NORMAL"],
    [5122, false, "NORMAL"],
    [5122, false, "COLOR_0"],
  ] as const) {
    const doc = fixture(type, norm, [1, 2, 3]);
    doc.meshes[0].primitives[0].attributes[semantic] = 0;
    await expect(load(doc)).rejects.toThrow(/component type/);
  }
  const doc = fixture(5123, true, [1, 2, 3]);
  doc.meshes[0].primitives[0].targets = [{ POSITION: 0 }];
  await expect(load(doc)).rejects.toThrow(/component type/);
  const tangents = fixture(5120, true, [0, 0, 127, 0]);
  tangents.accessors.push({ ...tangents.accessors[0], type: "VEC4" });
  Object.assign(tangents.meshes[0].primitives[0].attributes, {
    NORMAL: 0,
    TANGENT: 1,
  });
  await expect(load(tangents)).rejects.toThrow(/unit XYZ and W/);
});
it("applies signed quantized sparse overrides to a zero-initialized position stream", async () => {
  const doc = fixture(5122, false, [-200, 10, 34, 0]);
  const data = Buffer.alloc(12);
  data.writeUInt8(1);
  data.writeInt16LE(-200, 4);
  data.writeInt16LE(10, 6);
  data.writeInt16LE(34, 8);
  doc.buffers[0] = {
    byteLength: 12,
    uri: "data:application/octet-stream;base64," + data.toString("base64"),
  };
  doc.bufferViews = [
    { buffer: 0, byteLength: 1 },
    { buffer: 0, byteLength: 6, ...{ byteOffset: 4 } },
  ];
  Object.assign(doc.accessors[0], {
    count: 2,
    sparse: {
      count: 1,
      indices: { bufferView: 0, componentType: 5121 },
      values: { bufferView: 1 },
    },
  });
  Reflect.deleteProperty(doc.accessors[0], "bufferView");
  expect([...(await load(doc)).meshes[0].primitives[0].positions]).toEqual([
    0, 0, 0, -200, 10, 34,
  ]);
});
