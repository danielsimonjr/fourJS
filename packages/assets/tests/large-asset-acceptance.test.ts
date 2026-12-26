import { readFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { expect, it } from "vitest";
import {
  AssetManager,
  composeUsd,
  createBoundedPngDecoder,
  createGltfLoader,
  createUsdLoader,
  type AssetLoader,
  type GltfLoaderOptions,
} from "../src/index.js";

function load(document: object, options?: GltfLoaderOptions) {
  return createGltfLoader(options).load(
    new Response(JSON.stringify(document)),
    "sample.gltf",
  );
}

it("loads 17 meshes sharing a 16,384-triangle accessor and honors its aggregate override", async () => {
  const triangles = 16384;
  const positions = new Float32Array(triangles * 9);
  for (let i = 0; i < triangles; i++) {
    const x = i % 128,
      y = Math.floor(i / 128);
    positions.set([x, y, 0, x + 1, y, 0, x, y + 1, 0], i * 9);
  }
  const byteLength = positions.byteLength;
  const document = {
    asset: { version: "2.0" },
    buffers: [
      {
        byteLength,
        uri:
          "data:application/octet-stream;base64," +
          Buffer.from(positions.buffer).toString("base64"),
      },
    ],
    bufferViews: [{ buffer: 0, byteLength }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        type: "VEC3",
        count: 3 * triangles,
        min: [0, 0, 0],
        max: [128, 128, 0],
      },
    ],
    meshes: Array.from({ length: 17 }, () => ({
      primitives: [{ attributes: { POSITION: 0 } }],
    })),
    nodes: Array.from({ length: 17 }, (_, mesh) => ({
      mesh,
      translation: [0, 0, mesh],
    })),
    scenes: [{ nodes: Array.from({ length: 17 }, (_, i) => i) }],
    scene: 0,
  };
  const total = 17 * byteLength;
  for (const options of [
    undefined,
    { maximumBytes: byteLength, maximumAccessorBytes: total },
  ]) {
    const asset = await load(document, options);
    try {
      const arrays = asset.meshes.map((mesh) => mesh.primitives[0].positions);
      expect(arrays.reduce((n, p) => n + p.byteLength, 0)).toBe(total);
      expect([...arrays[16].slice(-3)]).toEqual([127, 128, 0]);
    } finally {
      asset.dispose();
    }
  }
  // Reducing only the resource limit derives a budget of 16 accessor copies.
  await expect(load(document, { maximumBytes: byteLength })).rejects.toThrow(
    /maximumAccessorBytes/,
  );
  await expect(
    load(document, { maximumAccessorBytes: total - 1 }),
  ).rejects.toThrow(/maximumAccessorBytes/);
}, 30000);

function png() {
  const chunk = (type: string, data: Uint8Array) => {
    const bytes = Buffer.alloc(data.length + 12);
    bytes.writeUInt32BE(data.length);
    bytes.write(type, 4);
    bytes.set(data, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(256, 0);
  header.writeUInt32BE(256, 4);
  header.set([8, 6], 8);
  const rows = Buffer.alloc(256 * (1 + 256 * 4), 255);
  for (let i = 0; i < 256; i++) rows[i * 1025] = 0;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", new Uint8Array()),
  ]);
}

it("decodes 33 texture slots sharing one valid 256-square PNG", async () => {
  const decodeTexture = await createBoundedPngDecoder({
    wasmBinary: readFileSync(
      new URL("./fixtures/squoosh-png-3.1.1.wasm", import.meta.url),
    ),
  });
  const document = {
    asset: { version: "2.0" },
    images: [{ uri: "data:image/png;base64," + png().toString("base64") }],
    textures: Array.from({ length: 33 }, () => ({ source: 0 })),
    materials: Array.from({ length: 33 }, (_, index) => ({
      pbrMetallicRoughness: { baseColorTexture: { index } },
    })),
  };
  const maximumDecodedBytes = 256 * 256 * 4;
  const maximumTextureBytes = 33 * maximumDecodedBytes;
  for (const options of [
    { decodeTexture },
    { decodeTexture, maximumDecodedBytes, maximumTextureBytes },
  ]) {
    const asset = await load(document, options);
    try {
      expect(asset.textures).toHaveLength(33);
      expect(
        asset.textures.reduce((n, t) => n + (t?.data?.byteLength ?? 0), 0),
      ).toBe(maximumTextureBytes);
      expect(asset.textures[32]?.data?.[0]).toBe(255);
    } finally {
      asset.dispose();
    }
  }
  // The next decode cannot start once the first 32 consume the derived budget.
  await expect(
    load(document, { decodeTexture, maximumDecodedBytes }),
  ).rejects.toThrow(/maximumTextureBytes/);
}, 30000);

it("counts shared dependencies once at 4096 assets and accepts a larger explicit graph", async () => {
  const children = Array.from({ length: 4094 }, (_, i) => "part-" + i);
  const manager = new AssetManager({
    fetch: (url) =>
      Promise.resolve(
        new Response(
          JSON.stringify(
            url === "root" ? children : url === "shared" ? [] : ["shared"],
          ),
        ),
      ),
  });
  const loader: AssetLoader<{ dependencies: string[] }> = {
    name: "manifest",
    async load(response) {
      return { dependencies: (await response.json()) as string[] };
    },
  };
  const verify = async (maximumAssets?: number) => {
    const graph = await manager.loadGraph("root", loader, { maximumAssets });
    expect(graph.loaded.size).toBe(children.length + 2);
    expect(graph.loaded.has("shared")).toBe(true);
    for (const url of graph.loaded.keys()) manager.release(url, loader);
    expect(manager.size).toBe(0);
  };
  try {
    await verify();
    children.push("part-4094");
    await expect(manager.loadGraph("root", loader)).rejects.toMatchObject({
      context: { limit: 4096, reason: "dependency-limit" },
    });
    expect(manager.size).toBe(0);
    await verify(4097);
  } finally {
    manager.dispose();
  }
}, 30000);

it("composes three valid layers to 256 prim path segments and rejects the next segment", async () => {
  const layer = (parents: number, leaf: string) =>
    '#usda 1.0\n(defaultPrim = "P")\n' +
    'def "P" {\n'.repeat(parents) +
    leaf +
    "\n" +
    "}\n".repeat(parents);
  const root = await createUsdLoader().load(
    new Response(layer(85, 'def "P" (references = @middle.usda@) {}')),
    "root.usda",
  );
  const compose = (depth: number) =>
    composeUsd(root, {
      readExternalLayer: (url) => {
        const body =
          url === "middle.usda"
            ? layer(85, 'def "P" (references = @end.usda@) {}')
            : layer(depth - 171, 'def "P" { int marker = 42 }');
        return Promise.resolve(new TextEncoder().encode(body));
      },
    });
  const result = await compose(256);
  expect(result.prims.size).toBe(256);
  expect(
    result.prims.get("/P".repeat(256))?.properties.get("marker")?.value,
  ).toBe(42);
  await expect(compose(257)).rejects.toMatchObject({
    code: "UNTRUSTED_INPUT_REJECTED",
    message: expect.stringContaining("nested too deeply"),
  });
});
