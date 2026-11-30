import { registerExtendedTextureFormats } from "@fourjs/core";
import { ArrayTexture, Texture } from "@fourjs/render";
import { resetDevWarnings } from "@fourjs/core";
import { describe, expect, it, vi } from "vitest";

import {
  WgpuTextureCache,
  supportedCompressedFormats,
} from "../src/wgpu-texture.js";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";

const source = (
  format: "bc7-rgba-unorm" | "etc2-rgba8unorm" | "astc-4x4-unorm",
  extra = {},
) => ({
  width: 8,
  height: 8,
  format,
  levels: [new Uint8Array(64).fill(1), new Uint8Array(16).fill(2)],
  ...extra,
});

describe("compressed WebGPU uploads (§77, R-30c)", () => {
  it("reports supported engine formats from device features", () => {
    registerExtendedTextureFormats();
    expect(supportedCompressedFormats(undefined)).toEqual([]);
    expect(
      supportedCompressedFormats({
        has: (n) => n !== "texture-compression-etc2",
      }),
    ).toEqual([
      "bc7-rgba-unorm",
      "astc-4x4-unorm",
      "bc1-rgba-unorm",
      "bc2-rgba-unorm",
      "bc3-rgba-unorm",
      "bc4-r-unorm",
      "bc4-r-snorm",
      "bc5-rg-unorm",
      "bc5-rg-snorm",
      "bc6h-rgb-ufloat",
      "bc6h-rgb-float",
      "astc-6x6-unorm",
      "astc-5x4-unorm",
      "astc-5x5-unorm",
      "astc-6x5-unorm",
      "astc-8x5-unorm",
      "astc-8x6-unorm",
      "astc-8x8-unorm",
      "astc-10x5-unorm",
      "astc-10x6-unorm",
      "astc-10x8-unorm",
      "astc-10x10-unorm",
      "astc-12x10-unorm",
      "astc-12x12-unorm",
    ]);
  });

  it("writes each level with block-row pitch when the feature is present", () => {
    const gpu = createRecordingGpu({ features: ["texture-compression-bc"] });
    const cache = new WgpuTextureCache(gpu.device!);
    const t = new Texture(source("bc7-rgba-unorm", { colorSpace: "srgb" }));
    const record = cache.acquire(t)!;
    expect(record.levels).toBe(2);
    expect(record.byteLength).toBe(80);
    expect(gpu.callsOf("device.createTexture")[0].args[0]).toMatchObject({
      size: [8, 8],
      format: "bc7-rgba-unorm-srgb",
      mipLevelCount: 2,
    });
    const writes = gpu.callsOf("queue.writeTexture");
    expect(writes).toHaveLength(2);
    expect(writes[0].args[2]).toMatchObject({
      bytesPerRow: 32,
      rowsPerImage: 2,
    });
    expect(writes[0].args[3]).toEqual([8, 8]);
    expect(writes[1].args[0]).toMatchObject({ mipLevel: 1 });
    expect(writes[1].args[3]).toEqual([4, 4]);
    expect(gpu.countOf("encoder.beginRenderPass")).toBe(0);
    t.dispose();
    cache.dispose();
  });

  it("falls back to zero-filled rgba8 storage without the feature", () => {
    const gpu = createRecordingGpu({ features: [] });
    const cache = new WgpuTextureCache(gpu.device!);
    const t = new Texture(source("etc2-rgba8unorm"));
    const record = cache.acquire(t)!;
    expect(gpu.callsOf("device.createTexture")[0].args[0]).toMatchObject({
      format: "rgba8unorm",
    });
    expect(gpu.countOf("queue.writeTexture")).toBe(0);
    expect(record.byteLength).toBe(340); // zero-filled full chain
    t.dispose();
    cache.dispose();
  });

  it("warns once naming the format and missing device feature", () => {
    resetDevWarnings();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const gpu = createRecordingGpu({ features: [] });
    const cache = new WgpuTextureCache(gpu.device!);
    for (let i = 0; i < 2; i++) {
      cache.acquire(new Texture(source("etc2-rgba8unorm")));
    }
    const hits = warn.mock.calls.filter((c) =>
      String(c[0]).includes("texture-compression-etc2"),
    );
    expect(hits).toHaveLength(1);
    expect(String(hits[0][0])).toContain("etc2-rgba8unorm");
    warn.mockRestore();
    resetDevWarnings();
    cache.dispose();
  });
});

it.each(["array", "cube"] as const)(
  "allocates a sampleable compressed %s and writes every layer at each mip",
  (dimension) => {
    const layers = dimension === "cube" ? 6 : 3;
    const gpu = createRecordingGpu({ features: ["texture-compression-bc"] }),
      cache = new WgpuTextureCache(gpu.device!);
    const t = new Texture(
      source("bc7-rgba-unorm", {
        dimension,
        depth: layers,
        levels: [64, 16, 16].map((bytes) => new Uint8Array(bytes * layers)),
      }),
    );
    const record = cache.acquireResource(t)!;
    expect(record.byteLength).toBe(96 * layers);
    const allocation = gpu.callsOf("device.createTexture")[0].args[0] as {
      usage: number;
    };
    expect(allocation.usage & 16).toBe(0);
    expect(gpu.callsOf("queue.writeTexture").map((c) => c.args[3])).toEqual([
      [8, 8, layers],
      [4, 4, layers],
      [4, 4, layers],
    ]);
    expect(gpu.callsOf("texture.createView")[0].args[1]).toMatchObject({
      dimension: dimension === "cube" ? "cube" : "2d-array",
    });
    t.dispose();
    cache.dispose();
  },
);

it("copies rectangular ASTC block rows and pads partial mip extents", () => {
  registerExtendedTextureFormats();
  const gpu = createRecordingGpu({ features: ["texture-compression-astc"] });
  const cache = new WgpuTextureCache(gpu.device!);
  const texture = new Texture({
    width: 20,
    height: 10,
    format: "astc-10x5-unorm",
    levels: [new Uint8Array(64), new Uint8Array(16), new Uint8Array(16)],
  });
  expect(cache.acquire(texture)).toBeTruthy();
  const writes = gpu.callsOf("queue.writeTexture");
  expect(writes.map((w) => w.args[3])).toEqual([
    [20, 10],
    [10, 5],
    [10, 5],
  ]);
  expect(writes[0].args[2]).toMatchObject({ bytesPerRow: 32, rowsPerImage: 2 });
  texture.dispose();
  cache.dispose();
});

it("writes physical block rows into the published array layer and retains allocation until full invalidation", () => {
  const gpu = createRecordingGpu({ features: ["texture-compression-bc"] }),
    cache = new WgpuTextureCache(gpu.device!);
  const texture = new ArrayTexture({
    width: 8,
    height: 8,
    depth: 2,
    format: "bc7-rgba-unorm",
    levels: [new Uint8Array(128), new Uint8Array(32), new Uint8Array(32)],
  });
  try {
    const first = cache.acquireResource(texture)!.texture;
    gpu.reset();
    texture.addLayerUpdate(1);
    expect(cache.acquireResource(texture)!.texture).toBe(first);
    const writes = gpu.callsOf("queue.writeTexture");
    expect(writes.map((w) => w.args[3])).toEqual([
      [8, 8, 1],
      [4, 4, 1],
      [4, 4, 1],
    ]);
    for (const [mip, w] of writes.entries())
      expect(w.args[0]).toEqual({
        texture: first,
        mipLevel: mip,
        origin: [0, 0, 1],
      });
    texture.markDirty();
    expect(cache.acquireResource(texture)!.texture).not.toBe(first);
  } finally {
    texture.dispose();
    cache.dispose();
  }
});
