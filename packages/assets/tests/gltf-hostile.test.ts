import { isFourError } from "@fourjs/core";
import { describe, expect, it } from "vitest";

import { createGltfLoader, type FetchResponse } from "../src/index.js";

function jsonResponse(document: unknown): FetchResponse {
  const text = JSON.stringify(document);
  return {
    ok: true,
    status: 200,
    text: () => Promise.resolve(text),
    json: () => Promise.resolve(JSON.parse(text) as unknown),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(text).buffer),
  };
}

describe("hostile glTF documents", () => {
  it("validates a very long node chain in time linear in its length", async () => {
    const count = 200_000;
    const nodes = Array.from({ length: count }, (_unused, i) =>
      i + 1 < count ? { children: [i + 1] } : {},
    );
    const started = performance.now();
    const asset = await createGltfLoader().load(
      jsonResponse({ asset: { version: "2.0" }, nodes }),
      "chain.gltf",
    );
    expect(asset.nodes).toHaveLength(count);
    expect(performance.now() - started).toBeLessThan(5000);
  }, 60_000);

  it("refuses a node cycle that no scene reaches", async () => {
    const error: unknown = await createGltfLoader()
      .load(
        jsonResponse({
          asset: { version: "2.0" },
          nodes: [{ children: [1] }, { children: [2] }, { children: [0] }],
        }),
        "cycle.gltf",
      )
      .catch((caught: unknown) => caught);
    expect(isFourError(error)).toBe(true);
    expect((error as Error).message).toMatch(/cycle/);
  });

  /** One 3-vertex POSITION accessor shared by `count` primitives. */
  function sharedAccessorDocument(count: number): Record<string, unknown> {
    const bytes = new Uint8Array(new Float32Array(9).buffer);
    return {
      asset: { version: "2.0" },
      buffers: [
        {
          byteLength: 36,
          uri:
            "data:application/octet-stream;base64," +
            Buffer.from(bytes).toString("base64"),
        },
      ],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
      ],
      meshes: [
        {
          primitives: Array.from({ length: count }, () => ({
            attributes: { POSITION: 0 },
          })),
        },
      ],
    };
  }

  it("bounds the bytes that repeated reads of one accessor expand to", async () => {
    // Each primitive copies the 36-byte accessor again: 100 references are
    // 3600 decoded bytes from a 36-byte buffer.
    const document = sharedAccessorDocument(100);
    const error: unknown = await createGltfLoader({
      maximumAccessorBytes: 3599,
    })
      .load(jsonResponse(document), "shared.gltf")
      .catch((caught: unknown) => caught);
    expect(isFourError(error)).toBe(true);
    expect((error as Error).message).toMatch(/maximumAccessorBytes/);
    const asset = await createGltfLoader({ maximumAccessorBytes: 3600 }).load(
      jsonResponse(document),
      "shared.gltf",
    );
    expect(asset.meshes[0].primitives).toHaveLength(100);
  });

  it("applies a finite accessor budget by default and validates the option", async () => {
    const error: unknown = await createGltfLoader({ maximumBytes: 64 })
      .load(jsonResponse(sharedAccessorDocument(100)), "shared.gltf")
      .catch((caught: unknown) => caught);
    expect(isFourError(error)).toBe(true);
    expect((error as Error).message).toMatch(/maximumAccessorBytes/);
    expect(() => createGltfLoader({ maximumAccessorBytes: 0 })).toThrow(
      "maximumAccessorBytes",
    );
    expect(() =>
      createGltfLoader({ maximumAccessorBytes: Number.NaN }),
    ).toThrow("maximumAccessorBytes");
    await expect(
      createGltfLoader({ maximumAccessorBytes: Infinity }).load(
        jsonResponse(sharedAccessorDocument(4)),
        "shared.gltf",
      ),
    ).resolves.toBeDefined();
  });

  it("bounds the pixels that repeated decodes of one image expand to", async () => {
    const png = Buffer.from(new Uint8Array(8)).toString("base64");
    const count = 10;
    const document = {
      asset: { version: "2.0" },
      images: [{ uri: "data:image/png;base64," + png }],
      textures: Array.from({ length: count }, () => ({ source: 0 })),
      materials: Array.from({ length: count }, (_unused, index) => ({
        pbrMetallicRoughness: { baseColorTexture: { index } },
      })),
    };
    let decodes = 0;
    const decodeTexture = () => {
      decodes += 1;
      return Promise.resolve({
        width: 16,
        height: 16,
        data: new Uint8Array(16 * 16 * 4),
      });
    };
    const error: unknown = await createGltfLoader({
      decodeTexture,
      maximumTextureBytes: 3 * 1024,
    })
      .load(jsonResponse(document), "textures.gltf")
      .catch((caught: unknown) => caught);
    expect(isFourError(error)).toBe(true);
    expect((error as Error).message).toMatch(/maximumTextureBytes/);
    expect(decodes).toBe(3);
    decodes = 0;
    const asset = await createGltfLoader({
      decodeTexture,
      maximumTextureBytes: count * 1024,
    }).load(jsonResponse(document), "textures.gltf");
    expect(asset.textures).toHaveLength(count);
    expect(() => createGltfLoader({ maximumTextureBytes: -1 })).toThrow(
      "maximumTextureBytes",
    );
  });

  it("refuses a __proto__ key in extras with the loader's own error", async () => {
    const text =
      '{"asset":{"version":"2.0"},"scenes":[{"extras":{"__proto__":{"x":1}}}]}';
    const error: unknown = await createGltfLoader()
      .load(
        {
          ok: true,
          status: 200,
          text: () => Promise.resolve(text),
          json: () => Promise.resolve(JSON.parse(text) as unknown),
          arrayBuffer: () =>
            Promise.resolve(new TextEncoder().encode(text).buffer),
        },
        "extras.gltf",
      )
      .catch((caught: unknown) => caught);
    expect(isFourError(error)).toBe(true);
    expect(({} as Record<string, unknown>)["x"]).toBeUndefined();
  });

  it("counts repeated Draco decodes of one view against the accessor budget", async () => {
    const count = 50;
    const document = {
      asset: { version: "2.0" },
      extensionsUsed: ["KHR_draco_mesh_compression"],
      extensionsRequired: ["KHR_draco_mesh_compression"],
      buffers: [
        { byteLength: 4, uri: "data:application/octet-stream;base64,AAAAAA==" },
      ],
      bufferViews: [{ buffer: 0, byteLength: 4 }],
      accessors: [{ componentType: 5126, count: 3, type: "VEC3" }],
      meshes: [
        {
          primitives: Array.from({ length: count }, () => ({
            attributes: { POSITION: 0 },
            extensions: {
              KHR_draco_mesh_compression: {
                bufferView: 0,
                attributes: { POSITION: 0 },
              },
            },
          })),
        },
      ],
    };
    let decodes = 0;
    const dracoDecoder = () => {
      decodes += 1;
      return { vertexCount: 3, positions: new Float32Array(9) };
    };
    const error: unknown = await createGltfLoader({
      dracoDecoder,
      maximumAccessorBytes: 36 * 10,
    })
      .load(jsonResponse(document), "draco.gltf")
      .catch((caught: unknown) => caught);
    expect(isFourError(error)).toBe(true);
    expect((error as Error).message).toMatch(/maximumAccessorBytes/);
    expect(decodes).toBe(10);
    const asset = await createGltfLoader({
      dracoDecoder,
      maximumAccessorBytes: 36 * count,
    }).load(jsonResponse(document), "draco.gltf");
    expect(asset.meshes[0].primitives).toHaveLength(count);
  });
});
