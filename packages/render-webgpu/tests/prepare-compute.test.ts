import { expect, it, vi } from "vitest";
import { WebgpuRenderer } from "../src/webgpu-renderer.js";
import {
  withHostGpu,
  createRecordingGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import type { ComputePassDescriptor } from "@fourjs/render";
import type {
  GpuDevice,
  GpuComputePipelineDescriptor,
} from "../src/webgpu-device.js";
import { WgpuComputeCache } from "../src/wgpu-compute.js";

const pass: ComputePassDescriptor = {
  shader: "@compute @workgroup_size(1) fn computeMain() {}",
  bindings: [],
  workgroups: [1, 1, 1],
};

it("shares pending compilations and dispatches from the warm cache without recompiling", async () => {
  const gpu = createRecordingGpu(),
    device = gpu.device as GpuDevice;
  const create = vi.fn((_descriptor: GpuComputePipelineDescriptor) =>
    Promise.resolve({}),
  );
  const cache = new WgpuComputeCache({
    ...device,
    createComputePipelineAsync: create,
  });
  await Promise.all([
    cache.prepare(pass),
    cache.prepare({ ...pass, label: "another" }),
  ]);
  await cache.prepare(pass);
  expect(create).toHaveBeenCalledTimes(1);
  expect(gpu.countOf("queue.submit")).toBe(0);
  expect(cache.dispatch(pass)).toBe(true);
  expect(gpu.countOf("queue.submit")).toBe(1);
  expect(gpu.countOf("device.createComputePipeline")).toBe(0);
  await cache.prepare({ ...pass, entryPoint: "anotherEntry" });
  expect(create).toHaveBeenCalledTimes(2);
  expect(cache.moduleCount).toBe(1);
});

it("retries a failed compiler and drops a late result after disposal", async () => {
  const gpu = createRecordingGpu();
  let finish: () => void = () => {
    throw Error("not compiling");
  };
  const create = vi
    .fn<NonNullable<GpuDevice["createComputePipelineAsync"]>>()
    .mockRejectedValueOnce(new Error("bad WGSL"))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({});
        }),
    );
  const cache = new WgpuComputeCache({
    ...(gpu.device as GpuDevice),
    createComputePipelineAsync: create,
  });
  await expect(cache.prepare(pass)).rejects.toThrow("bad WGSL");
  const pending = cache.prepare(pass);
  cache.dispose();
  finish();
  await expect(pending).rejects.toThrow(/released/);
  await expect(cache.prepare(pass)).rejects.toThrow(/released/);
  expect(cache.pipelineCount).toBe(0);
  expect(create).toHaveBeenCalledTimes(2);
});

it("preserves an intervening synchronous dispatch and supports a synchronous-only compiler", async () => {
  const gpu = createRecordingGpu(),
    device = gpu.device as GpuDevice;
  const cache = new WgpuComputeCache({
    ...device,
    createComputePipelineAsync: () => Promise.resolve({}),
  });
  const pending = cache.prepare(pass);
  cache.dispatch(pass);
  await pending;
  expect(cache.pipelineCount).toBe(1);
  const fallback = new WgpuComputeCache(device);
  await fallback.prepare(pass);
  fallback.dispatch(pass);
  expect(gpu.countOf("device.createComputePipeline")).toBe(2);
  const unsupported = { ...device };
  delete unsupported.createComputePipeline;
  await expect(new WgpuComputeCache(unsupported).prepare(pass)).rejects.toThrow(
    /compile/,
  );
});

it("snapshots a preparation list and reports progress for every descriptor through the renderer", async () => {
  const gpu = createRecordingGpu();
  const renderer = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => renderer.initialize({ canvas: gpu.canvas }));
  const list = Array.from({ length: 10 }, (_, i) => ({
    ...pass,
    entryPoint: "entry" + i,
  }));
  const progress = vi.fn();
  const pending = renderer.prepareCompute(list, progress);
  list.length = 0;
  await pending;
  expect(progress.mock.calls).toEqual(
    Array.from({ length: 10 }, (_, i) => [i + 1, 10]),
  );
  expect(gpu.countOf("queue.submit")).toBe(0);
  await renderer.prepareCompute([]);
  await renderer.prepareCompute([pass]);
  await expect(
    renderer.prepareCompute([pass], () => {
      throw Error("stop progress");
    }),
  ).rejects.toThrow("stop progress");
  renderer.dispose();
  await expect(renderer.prepareCompute([])).rejects.toThrow(/disposed/);
});

it("prepares storage textures by format and access and rejects aliased or released views", async () => {
  const gpu = createRecordingGpu(),
    device = gpu.device as GpuDevice;
  const cache = new WgpuComputeCache(device);
  const image = cache.createStorageTexture(
    { width: 2, height: 2, format: "r32uint" },
    true,
  );
  const writer = { ...pass, bindings: [{ texture: image }] };
  const reader = {
    ...pass,
    bindings: [{ texture: image, access: "read-only" as const }],
  };
  await cache.prepare(writer);
  await cache.prepare(reader);
  expect(cache.pipelineCount).toBe(2);
  expect(gpu.countOf("queue.submit")).toBe(0);
  await expect(
    cache.prepare({
      ...pass,
      bindings: [...writer.bindings, ...reader.bindings],
    }),
  ).rejects.toThrow(/once per dispatch/);
  expect(cache.dispatch(writer)).toBe(true);
  expect(gpu.countOf("device.createComputePipeline")).toBe(2);
  image.dispose();
  await expect(cache.prepare(writer)).rejects.toThrow(/disposed|live/);
});
