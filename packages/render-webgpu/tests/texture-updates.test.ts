import { describe, expect, it } from "vitest";
import { ArrayTexture, Texture } from "@fourjs/render";
import { Rectangle2 } from "@fourjs/math";
import { WgpuTextureCache } from "../src/wgpu-texture.js";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";

describe("regional WebGPU upload", () => {
  it("retains bindings, writes the dirty origin/stride, and regenerates mips", () => {
    const gpu = createRecordingGpu(),
      cache = new WgpuTextureCache(gpu.device!);
    const t = new Texture({
      width: 4,
      height: 4,
      data: new Uint8Array(64),
      mipmaps: true,
      colorSpace: "srgb",
    });
    const first = cache.acquire(t)!;
    const bytes = cache.byteLength;
    t.markDirty(new Rectangle2(1, 2, 2, 1));
    const second = cache.acquire(t)!;
    expect(second.texture).toBe(first.texture);
    expect(second.bindGroup).toBe(first.bindGroup);
    expect(cache.byteLength).toBe(bytes);
    const call = gpu.callsOf("queue.writeTexture").at(-1)!;
    expect(call.args[0]).toMatchObject({ origin: [1, 2, 0] });
    expect(call.args[2]).toEqual({
      offset: 36,
      bytesPerRow: 16,
      rowsPerImage: 4,
    });
    expect(call.args[3]).toEqual([2, 1]);
    expect(gpu.countOf("queue.submit")).toBe(2);
    t.dispose();
    expect(cache.acquire(t)).toBeNull();
    expect(cache.byteLength).toBe(0);
    cache.dispose();
  });
  it("handles linear mips, mip-free updates, metadata edits, and full invalidation", () => {
    const gpu = createRecordingGpu(),
      cache = new WgpuTextureCache(gpu.device!);
    const source = {
      width: 2,
      height: 2,
      data: new Uint8Array(16),
      mipmaps: true,
    };
    const t = new Texture(source);
    let old = cache.acquire(t)!;
    t.markDirty(new Rectangle2(0, 0, 1, 1));
    expect(cache.acquire(t)!.texture).toBe(old.texture);
    source.mipmaps = false;
    t.markDirty(new Rectangle2(0, 0, 1, 1));
    expect(cache.acquire(t)!.texture).not.toBe(old.texture);
    old = cache.acquire(t)!;
    t.markDirty(new Rectangle2(0, 0, 1, 1));
    expect(cache.acquire(t)!.texture).toBe(old.texture);
    t.markDirty();
    expect(cache.acquire(t)!.texture).not.toBe(old.texture);
    t.dispose();
    cache.dispose();
  });
});

it.each(["r8unorm", "rg8unorm"] as const)(
  "retains %s allocation and narrow byte strides on odd regional uploads",
  (format) => {
    const channels = format === "r8unorm" ? 1 : 2;
    const gpu = createRecordingGpu(),
      cache = new WgpuTextureCache(gpu.device!);
    const t = new Texture({
      width: 3,
      height: 3,
      format,
      mipmaps: true,
      data: new Uint8Array(9 * channels),
    });
    const first = cache.acquire(t)!;
    expect(first.byteLength).toBe(10 * channels);
    expect(cache.byteLength).toBe(t.byteLength);
    expect(gpu.callsOf("device.createTexture").at(-1)?.args[0]).toMatchObject({
      format,
    });
    t.markDirty(new Rectangle2(1, 1, 1, 2));
    expect(cache.acquire(t)?.texture).toBe(first.texture);
    expect(gpu.callsOf("queue.writeTexture").at(-1)?.args[2]).toEqual({
      offset: 4 * channels,
      bytesPerRow: 3 * channels,
      rowsPerImage: 3,
    });
    t.dispose();
    expect(cache.acquire(t)).toBeNull();
    expect(cache.byteLength).toBe(0);
    cache.dispose();
  },
);

it("writes sparse layers once and regenerates only their native mip views", () => {
  const gpu = createRecordingGpu(),
    cache = new WgpuTextureCache(gpu.device!);
  const data = Uint8Array.from({ length: 48 }, (_, i) => i);
  const t = new ArrayTexture({
    width: 2,
    height: 2,
    depth: 3,
    data,
    mipmaps: true,
  });
  const initial = cache.acquireResource(t)!;
  const oldViews = gpu.countOf("texture.createView");
  for (const layer of [2, 0, 2]) t.addLayerUpdate(layer);
  expect(cache.acquireResource(t)!.texture).toBe(initial.texture);
  const writes = gpu.callsOf("queue.writeTexture");
  expect(writes).toHaveLength(3);
  expect(writes.slice(1).map((c) => [c.args[0], c.args[1], c.args[3]])).toEqual(
    [2, 0].map((layer) => [
      { texture: initial.texture, origin: [0, 0, layer] },
      Array.from(data.slice(layer * 16, layer * 16 + 16)),
      [2, 2, 1],
    ]),
  );
  expect(
    gpu
      .callsOf("texture.createView")
      .slice(oldViews)
      .map(
        (call) => (call.args[1] as { baseArrayLayer: number }).baseArrayLayer,
      ),
  ).toEqual([2, 2, 0, 0]);
  const slower = new WgpuTextureCache(gpu.device!);
  slower.acquireResource(t);
  expect(gpu.callsOf("queue.writeTexture").at(-1)!.args[3]).toEqual([2, 2, 3]);
  cache.dispose();
  slower.dispose();
  t.dispose();
});

it("uploads drawable snapshots through a flipped base level, reuses the destination and reports unavailable queues", () => {
  const gpu = createRecordingGpu(),
    device = gpu.device!;
  let error: unknown;
  const texture = Object.assign(
    new Texture({ width: 4, height: 2, mipmaps: true }),
    {
      drawable: {
        image: {},
        canvas: {},
        failed: (e: unknown) => {
          error = e;
        },
      },
    },
  );
  const cache = new WgpuTextureCache(device);
  const first = cache.acquire(texture)!;
  expect(error).toBeInstanceOf(Error);
  const draws: object[] = [];
  device.queue.drawElementImageToTexture = (s) => {
    draws.push(s.source);
  };
  texture.markDirty();
  expect(cache.acquire(texture)!.texture).toBe(first.texture);
  expect(draws).toEqual([texture.drawable.image]);
  expect(gpu.countOf("pass.draw")).toBeGreaterThan(0);
  texture.dispose();
  cache.dispose();
});

it("premultiplies RGBA8 uploads and skips mip blits when auto-update is off", () => {
  const gpu = createRecordingGpu(),
    cache = new WgpuTextureCache(gpu.device!);
  const t = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(255, 128, 0, 128),
    premultiplyAlpha: true,
    mipmaps: true,
    mipmapsAutoUpdate: false,
  });
  cache.acquire(t);
  const uploaded = gpu.callsOf("queue.writeTexture").at(0)?.args[1];
  expect(uploaded).toEqual([128, 64, 0, 128]);
  expect(gpu.countOf("pass.draw")).toBe(0);
  const integer = new Texture({
    width: 1,
    height: 1,
    format: "rgba8uint",
    data: Uint8Array.of(255, 128, 0, 128),
    premultiplyAlpha: true,
  });
  cache.acquireResource(integer);
  expect(gpu.callsOf("queue.writeTexture").at(-1)?.args[1]).toEqual([
    255, 128, 0, 128,
  ]);
  const narrow = new Texture({
    width: 1,
    height: 1,
    format: "r8unorm",
    data: Uint8Array.of(200),
    premultiplyAlpha: true,
  });
  cache.acquire(narrow);
  expect(gpu.callsOf("queue.writeTexture").at(-1)?.args[1]).toEqual([200]);
  t.dispose();
  integer.dispose();
  narrow.dispose();
  cache.dispose();
});

it("uses bottom-first host pixels on a software device without importing a compositor image", () => {
  const gpu = createRecordingGpu(),
    device = gpu.device!;
  Object.defineProperty(device, "adapterInfo", {
    value: { isFallbackAdapter: true },
  });
  const bytes = new Uint8Array(16),
    failed = (e: unknown) => {
      throw e;
    };
  const t = Object.assign(new Texture({ width: 2, height: 2, mipmaps: true }), {
    drawable: { image: {}, canvas: {}, failed, readPixels: () => bytes },
  });
  device.queue.drawElementImageToTexture = () => {
    throw new Error("unsafe compositor import");
  };
  const cache = new WgpuTextureCache(device);
  cache.acquire(t);
  expect(gpu.callsOf("queue.writeTexture").at(-1)!.args[1]).toEqual([...bytes]);
  expect(gpu.countOf("pass.draw")).toBe(1);
  t.dispose();
  cache.dispose();
});

it.each(["rgba8sint", "rgba8uint"] as const)(
  "binds %s storage with matching integer sample type",
  (format) => {
    const gpu = createRecordingGpu(),
      cache = new WgpuTextureCache(gpu.device!);
    const t = new Texture({
      width: 1,
      height: 1,
      format,
      data: Uint8Array.of(0, 127, 128, 255),
    });
    expect(cache.acquire(t)).toBeNull();
    expect(cache.acquireResource(t)).not.toBeNull();
    expect(gpu.callsOf("device.createTexture").at(-1)!.args[0]).toMatchObject({
      format,
    });
    const layout = gpu.callsOf("device.createBindGroupLayout").at(-1)!
      .args[0] as { entries: { texture?: { sampleType: string } }[] };
    expect(layout.entries[0].texture?.sampleType).toBe(
      format === "rgba8sint" ? "sint" : "uint",
    );
    t.dispose();
    cache.dispose();
  },
);
