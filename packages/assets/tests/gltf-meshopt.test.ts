import { readFile } from "node:fs/promises";
import { MeshoptDecoder } from "meshoptimizer/decoder";
import { MeshoptEncoder } from "meshoptimizer/encoder";
import { expect, it, vi } from "vitest";
import { createGltfLoader, type GltfLoaderOptions } from "../src/gltf.js";
const K = "KHR_meshopt_compression",
  E = "EXT_meshopt_compression";
const loader = (
  doc: unknown,
  opts: GltfLoaderOptions = { meshoptDecoder: MeshoptDecoder },
) =>
  createGltfLoader(opts).load(new Response(JSON.stringify(doc)), "model.gltf");
async function model(tag = K) {
  const values = Float32Array.of(1, -2, 3, 4, 5, 6),
    raw = new Uint8Array(values.buffer);
  await MeshoptEncoder.ready;
  const bytes = MeshoptEncoder.encodeGltfBuffer(
    raw,
    2,
    12,
    "ATTRIBUTES",
    tag === E ? 0 : 1,
  );
  const def = {
    buffer: 0,
    byteOffset: 0,
    byteLength: bytes.length,
    byteStride: 12,
    count: 2,
    mode: "ATTRIBUTES",
    filter: "NONE",
  };
  const view = {
    buffer: 1,
    byteLength: 24,
    byteOffset: 0,
    byteStride: 12,
    extensions: { [tag]: def },
  };
  const doc = {
    asset: { version: "2.0" },
    extensionsUsed: [tag],
    extensionsRequired: [tag],
    buffers: [
      { uri: "encoded.bin", byteLength: bytes.length },
      {
        uri: "raw.bin",
        byteLength: 24,
        extensions: { [tag]: { fallback: true } },
      },
    ],
    bufferViews: [view],
    accessors: [{ bufferView: 0, count: 2, type: "VEC3", componentType: 5126 }],
    meshes: [{ primitives: [{ mode: 0, attributes: { POSITION: 0 } }] }],
  };
  return { doc, bytes, raw, view, def };
}
it.each(["ext", "khr"])(
  "matches r187 geometry and animation from real MeshoptCubeTest bitstreams (%s)",
  async (tag) => {
    const b = await readFile(
      new URL(
        `../../../tests/fixtures/gltf/meshopt/${tag}-cube.glb`,
        import.meta.url,
      ),
    );
    const asset = await createGltfLoader({
      meshoptDecoder: MeshoptDecoder,
    }).load(new Response(Uint8Array.from(b)), "cube.glb");
    const primitive = asset.meshes[0].primitives[0];
    expect(primitive.positions.length).toBe(72);
    expect([...primitive.positions.slice(9, 12)]).toEqual([0.5, 0.5, -0.5]);
    expect([...primitive.normals!.slice(9, 12)]).toEqual([1, 0, 0]);
    expect(
      [...primitive.colors!.slice(12, 15)].map((v) => Math.round(v * 255)),
    ).toEqual(tag === "khr" ? [254, 129, 128] : [255, 128, 128]);
    expect(primitive.indices).toHaveLength(36);
    expect([...primitive.indices!.slice(0, 6)]).toEqual(
      tag === "khr" ? [0, 2, 1, 2, 0, 3] : [0, 2, 1, 0, 3, 2],
    );
    const channel = asset.animations[0].channels[0];
    expect([...channel.times]).toEqual([0, 1, 2]);
    expect(channel.values[5]).toBeCloseTo(0.707113862, 6);
    expect(asset.ignored.join(" ")).not.toContain("meshopt");
  },
);
it("fetches only the selected representation and preserves optional fallbacks for unavailable codecs", async () => {
  const { doc, bytes, raw } = await model();
  doc.extensionsRequired = [];
  const fetch = vi.fn((url: string) =>
    Promise.resolve(
      new Response(Uint8Array.from(url.endsWith("encoded.bin") ? bytes : raw)),
    ),
  );
  for (const codec of [
    MeshoptDecoder,
    undefined,
    { ...MeshoptDecoder, supported: false },
  ]) {
    fetch.mockClear();
    const result = await loader(doc, { meshoptDecoder: codec, fetch });
    expect([...result.meshes[0].primitives[0].positions]).toEqual([
      1, -2, 3, 4, 5, 6,
    ]);
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      codec?.supported ? "encoded.bin" : "raw.bin",
    ]);
  }
  doc.extensionsRequired = [K];
  await expect(loader(doc, { fetch })).rejects.toThrow(/requires extension/);
  Reflect.deleteProperty(doc.buffers[1], "uri");
  await expect(
    loader(doc, { meshoptDecoder: MeshoptDecoder, fetch }),
  ).resolves.toBeDefined();
  // The placeholder describes offsets, so even a large sparse address space allocates only the selected view.
  doc.buffers[1].byteLength = 1_000_000;
  await expect(
    loader(doc, {
      meshoptDecoder: MeshoptDecoder,
      maximumBytes: 4096,
      maximumDecodedBytes: 24,
      fetch,
    }),
  ).resolves.toBeDefined();
  doc.extensionsRequired = [];
  await expect(
    loader(doc, { meshoptDecoder: MeshoptDecoder, fetch }),
  ).rejects.toThrow(/requires the meshopt extension/);
});
it("validates modes, filter strides, counts, ranges and declared buffers before invoking the codec", async () => {
  const changes: [Record<string, unknown>, Record<string, unknown>][] = [
    [{ mode: "BAD" }, {}],
    [{ count: 1 }, {}],
    [{ byteStride: 6, count: 4 }, { byteStride: 6 }],
    [
      { byteStride: 260, count: 1 },
      { byteStride: 260, byteLength: 260 },
    ],
    [
      { mode: "TRIANGLES", count: 2, byteStride: 2 },
      { byteStride: 2, byteLength: 4 },
    ],
    [{ mode: "INDICES", byteStride: 12 }, {}],
    [{ filter: "QUATERNION" }, {}],
    [{ filter: "OCTAHEDRAL" }, {}],
    [{ filter: "COLOR" }, {}],
    [{ filter: "UNKNOWN" }, {}],
    [{ byteOffset: -1 }, {}],
    [{ byteOffset: 10000 }, {}],
    [{ byteLength: 0 }, {}],
    [{ buffer: 4 }, {}],
    [{ buffer: 1 }, {}],
    [{}, { buffer: 4 }],
    [{}, { byteOffset: 16 }],
    [{}, { byteStride: 16 }],
  ];
  for (const [attrs, viewProps] of changes) {
    const { doc, view, def } = await model();
    Object.assign(def, attrs);
    Object.assign(view, viewProps);
    await expect(loader(doc)).rejects.toThrow(/bufferViews/);
  }
  const ext = await model(E);
  ext.def.filter = "COLOR";
  await expect(loader(ext.doc)).rejects.toThrow(/filter/);
  const { doc, view } = await model();
  Reflect.deleteProperty(view, "extensions");
  await expect(loader(doc)).rejects.toThrow(/fallback buffer/);
  Object.assign(view, { extensions: { [K]: [] } });
  await expect(loader(doc)).rejects.toThrow(/expected an object/);
});
it("limits total decoded view bytes and reports compressed-stream failures with their location", async () => {
  const { doc, bytes, view } = await model();
  const fetch = vi.fn(() =>
    Promise.resolve(new Response(Uint8Array.from(bytes))),
  );
  Reflect.deleteProperty(view, "byteStride");
  Reflect.deleteProperty(view, "byteOffset");
  Reflect.deleteProperty(view.extensions[K], "byteOffset");
  Reflect.deleteProperty(view.extensions[K], "filter");
  doc.bufferViews.push(view);
  for (const limit of [0, NaN, 47])
    await expect(
      loader(doc, {
        meshoptDecoder: MeshoptDecoder,
        fetch,
        maximumDecodedBytes: limit,
      }),
    ).rejects.toThrow(/limit/);
  await expect(
    loader(doc, {
      meshoptDecoder: MeshoptDecoder,
      fetch,
      maximumDecodedBytes: 48,
    }),
  ).resolves.toBeDefined();
  expect(fetch.mock.calls.length).toBe(2);
  bytes.fill(0);
  await expect(
    loader(doc, { meshoptDecoder: MeshoptDecoder, fetch }),
  ).rejects.toThrow(/bufferViews\[0\].*decoder failed/);
});
