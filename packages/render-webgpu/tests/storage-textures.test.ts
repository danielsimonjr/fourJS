import { describe, expect, it } from "vitest";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import {
  GPU_TEXTURE_USAGE,
  WebgpuRenderer,
  WgpuComputeCache,
  type GpuDevice,
  type StorageTextureOptions,
  type ComputePassDescriptor,
} from "../src/index.js";

const grid = { shader: "kernel", workgroups: [1, 1, 1] as const };

describe("WebGPU storage images", () => {
  it("separates layout identities and releases each live texture once", () => {
    const gpu = createRecordingGpu(),
      device = gpu.device as GpuDevice,
      cache = new WgpuComputeCache(device);
    const make = (opts: StorageTextureOptions) =>
      cache.createStorageTexture(opts, true);
    const flat = make({ width: 5, height: 2 }),
      volume = make({ width: 2, height: 3, depth: 1, format: "rgba8sint" });
    expect(gpu.callsOf("device.createTexture").map((c) => c.args[0])).toEqual([
      {
        mipLevelCount: 1,
        dimension: "2d",
        size: [5, 2, 1],
        format: "rgba8unorm",
        usage:
          GPU_TEXTURE_USAGE.COPY_SRC |
          GPU_TEXTURE_USAGE.TEXTURE_BINDING |
          GPU_TEXTURE_USAGE.STORAGE_BINDING,
      },
      {
        mipLevelCount: 1,
        dimension: "3d",
        size: [2, 3, 1],
        format: "rgba8sint",
        usage: 13,
      },
    ]);
    const dispatch = (bindings: ComputePassDescriptor["bindings"]) =>
      cache.dispatch({ ...grid, bindings });
    for (const texture of [flat, volume, flat]) dispatch([{ texture }]);
    dispatch([
      { texture: flat, access: "read-only" },
      { texture: flat, access: "read-only" },
    ]);
    expect(cache.pipelineCount).toBe(3);
    expect(() =>
      dispatch([{ texture: flat, access: "read-only" }, { texture: flat }]),
    ).toThrow(/once per dispatch/);
    expect(() =>
      dispatch([
        { texture: { isStorageTexture: true, disposed: false, dispose() {} } },
      ]),
    ).toThrow(/native WebGPU/);
    expect(() =>
      dispatch([{ texture: flat, access: "invalid" as "read-only" }]),
    ).toThrow(/Unknown/);
    expect(() => dispatch([{ texture: flat, access: "read-write" }])).toThrow(
      /tier2/,
    );
    const limited = new WgpuComputeCache({
      ...device,
      limits: { maxStorageTexturesPerShaderStage: 0 },
    });
    expect(() =>
      limited.dispatch({ ...grid, bindings: [{ texture: flat }] }),
    ).toThrow(/Too many/);
    expect(() => flat.allocation({ ...device })).toThrow(/belong/);
    expect(flat.externalRecord(device)).toBeTruthy();
    flat.dispose();
    flat.dispose();
    expect(flat.externalRecord(device)).toBeNull();
    expect(() => dispatch([{ texture: flat }])).toThrow(/live/);
    cache.dispose();
    cache.dispose();
    expect(volume.disposed).toBe(true);
    expect(gpu.callsOf("texture.destroy")).toHaveLength(2);
    expect(() => make({ width: 1, height: 1 })).toThrow(/disposed/);
  });
  it("checks device limits, format, access support and partial allocations", () => {
    const gpu = createRecordingGpu();
    const raw = gpu.device as GpuDevice;
    const device = {
      ...raw,
      limits: { maxTextureDimension2D: 6, maxTextureDimension3D: 2 },
      features: { has: (n: string) => n === "texture-formats-tier2" },
    };
    const cache = new WgpuComputeCache(device);
    expect(() =>
      cache.createStorageTexture({ width: 7, height: 1 }, true),
    ).toThrow(/1 to 6/);
    expect(() =>
      cache.createStorageTexture({ width: 1, height: 1, depth: 3 }, true),
    ).toThrow(/1 to 2/);
    expect(() =>
      cache.createStorageTexture(
        { width: 1, height: 1, format: "depth" as "rgba8uint" },
        true,
      ),
    ).toThrow(/format/);
    expect(() =>
      cache.createStorageTexture(
        { width: 3, height: 2, mipLevelCount: 3 },
        true,
      ),
    ).toThrow(/mip count/);
    const mipped = cache.createStorageTexture(
      { width: 3, height: 2, mipLevelCount: 2 },
      true,
    );
    expect(() => mipped.storageView(device, "read-only", -1)).toThrow(
      /mip level/,
    );
    expect(mipped.storageView(device, "read-only", 1)).toBe(
      mipped.storageView(device, "read-only", 1),
    );
    expect(
      cache.dispatch({
        ...grid,
        bindings: [
          { texture: mipped, access: "read-only" },
          { texture: mipped, mipLevel: 1 },
        ],
      }),
    ).toBe(true);
    const unreadable = cache.createStorageTexture(
      { width: 1, height: 1 },
      false,
    );
    expect(() =>
      cache.dispatch({
        ...grid,
        bindings: [{ texture: unreadable, access: "read-only" }],
      }),
    ).toThrow(/readonly_and_readwrite/);
    for (const format of ["rgba8uint", "r32uint"] as const) {
      const texture = cache.createStorageTexture(
        { width: 1, height: 1, format },
        true,
      );
      expect(
        cache.dispatch({
          ...grid,
          bindings: [{ texture, access: "read-write" }],
        }),
      ).toBe(true);
    }
    expect(() =>
      new WgpuComputeCache({
        ...device,
        createComputePipeline: undefined,
      }).createStorageTexture({ width: 1, height: 1 }, true),
    ).toThrow(/compute support/);
    const broken = new WgpuComputeCache({
      ...device,
      createBindGroup: () => {
        throw new Error("binding refused");
      },
    });
    expect(() =>
      broken.createStorageTexture({ width: 1, height: 1 }, true),
    ).toThrow("binding refused");
    expect(gpu.callsOf("texture.destroy")).toHaveLength(1);
    cache.dispose();
  });
  it("reads the requested slice and releases device-owned handles on loss", async () => {
    const gpu = createRecordingGpu();
    await withHostGpu(
      {
        ...gpu.gpu,
        wgslLanguageFeatures: new Set([
          "readonly_and_readwrite_storage_textures",
        ]),
      },
      async () => {
        const renderer = new WebgpuRenderer();
        await renderer.initialize({ canvas: gpu.canvas });
        const volume = renderer.createStorageTexture({
          width: 3,
          height: 2,
          depth: 2,
        });
        renderer.compute({
          ...grid,
          bindings: [{ texture: volume, access: "read-only" }],
        });
        expect((await renderer.readStorageTexture(volume, 1)).byteLength).toBe(
          24,
        );
        expect(
          gpu.callsOf("encoder.copyTextureToBuffer").at(-1)?.args[0],
        ).toMatchObject({ origin: [0, 0, 1] });
        await expect(renderer.readStorageTexture(volume, -1)).rejects.toThrow(
          /slice/,
        );
        await expect(renderer.readStorageTexture(volume, 2)).rejects.toThrow(
          /slice/,
        );
        gpu.loseDevice();
        await Promise.resolve();
        expect(volume.disposed).toBe(true);
        renderer.dispose();
      },
    );
  });
});
