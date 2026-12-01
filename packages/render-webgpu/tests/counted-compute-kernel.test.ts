import { expect, it, vi } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import type { ComputePassDescriptor } from "@fourjs/render";
import type { GpuDevice } from "../src/webgpu-device.js";
import { createCountedComputeKernel } from "../src/counted-compute-kernel.js";

function renderer(compute = vi.fn<(pass: ComputePassDescriptor) => void>()) {
  return {
    compute,
    prepareCompute: vi.fn(
      async (_passes: readonly ComputePassDescriptor[]) => {},
    ),
  };
}

const shader = "fn computeInvocation(index:u32, id:vec3u) {}";

it("splits an invocation count along all three grid axes and bounds the last row", () => {
  const gpu = createRecordingGpu();
  const device: GpuDevice = {
    ...(gpu.device as GpuDevice),
    limits: { maxComputeWorkgroupsPerDimension: 2 },
  };
  const submit = vi.fn<(pass: ComputePassDescriptor) => void>();
  const run = createCountedComputeKernel(() => device, renderer(submit), {
    shader,
    workgroupSize: [2, 2],
    label: "cells",
  });
  for (const count of [0, 1, 8, 29]) run.dispatch(count);
  expect(submit.mock.calls.map(([p]) => p.workgroups)).toEqual([
    [0, 1, 1],
    [1, 1, 1],
    [2, 1, 1],
    [2, 2, 2],
  ]);
  const last = submit.mock.lastCall![0];
  expect(last.label).toBe("cells");
  expect(last.shader).toBe(submit.mock.calls[0][0].shader);
  expect(gpu.callsOf("queue.writeBuffer").map((c) => c.args[2])).toEqual([
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [3, 1, 0, 0],
    [0, 3, 1, 0],
  ]);
  for (const count of [33, -1, 1.5, 0x100000000, NaN])
    expect(() => run.dispatch(count)).toThrow(RangeError);
  expect(submit).toHaveBeenCalledTimes(4);
  run.dispose();
  run.dispose();
  expect(() => run.dispatch(1)).toThrow(/live|disposed/);
  expect(gpu.countOf("buffer.destroy")).toBe(1);
});

it("checks workgroups against device limits before allocating storage", () => {
  const gpu = createRecordingGpu();
  const device: GpuDevice = {
    ...(gpu.device as GpuDevice),
    limits: {
      maxComputeWorkgroupSizeX: 8,
      maxComputeWorkgroupSizeY: 4,
      maxComputeWorkgroupSizeZ: 2,
      maxComputeInvocationsPerWorkgroup: 32,
      maxComputeWorkgroupsPerDimension: 4,
    },
  };
  for (const size of [
    [],
    [1, 1, 1, 1],
    [0],
    [1.5],
    [9],
    [1, 5],
    [1, 1, 3],
    [8, 4, 2],
  ]) {
    expect(() =>
      createCountedComputeKernel(() => device, renderer(), {
        shader,
        workgroupSize: size,
      }),
    ).toThrow(RangeError);
  }
  const fullDevice: GpuDevice = {
    ...device,
    limits: { maxStorageBuffersPerShaderStage: 1, maxBindingsPerBindGroup: 1 },
  };
  const storage = {
    isComputeBuffer: true as const,
    disposed: false,
    byteLength: 4,
    dispose() {},
  };
  expect(() =>
    createCountedComputeKernel(() => fullDevice, renderer(), {
      shader,
      bindings: [storage],
    }),
  ).toThrow(/binding/);
  expect(gpu.countOf("device.createBuffer")).toBe(0);
  const submit = vi.fn<(pass: ComputePassDescriptor) => void>();
  const run = createCountedComputeKernel(
    () => gpu.device as GpuDevice,
    renderer(submit),
    {
      shader,
    },
  );
  run.dispatch(65);
  run.dispatch(0xffffffff);
  expect(submit.mock.calls[0][0].shader).toContain("@workgroup_size(64, 1, 1)");
  expect(submit.mock.calls[0][0].workgroups).toEqual([2, 1, 1]);
  expect(submit.mock.calls[1][0].workgroups).toEqual([65535, 1025, 1]);
  run.dispose();
});

it("reserves the bounds buffer separately from image bindings and respects the total slot count", () => {
  const gpu = createRecordingGpu();
  const device: GpuDevice = {
    ...(gpu.device as GpuDevice),
    limits: { maxStorageBuffersPerShaderStage: 1, maxBindingsPerBindGroup: 2 },
  };
  const texture = {
    isStorageTexture: true as const,
    disposed: false,
    dispose() {},
  };
  const run = createCountedComputeKernel(() => device, renderer(), {
    shader,
    bindings: [{ texture }],
  });
  run.dispose();
  expect(() =>
    createCountedComputeKernel(() => device, renderer(), {
      shader,
      bindings: [{ texture }, { texture }],
    }),
  ).toThrow(/free storage binding/);
});

it("sets up each counted kernel once on preparation or dispatch and reuses the prepared descriptor", async () => {
  const gpu = createRecordingGpu();
  const target = renderer();
  const onInit = vi.fn();
  const make = () =>
    createCountedComputeKernel(() => gpu.device as GpuDevice, target, {
      shader,
      onInit,
    });
  const first = make(),
    second = make();
  await Promise.all([first.prepare(), first.prepare()]);
  expect(onInit).toHaveBeenCalledTimes(1);
  expect(gpu.countOf("queue.writeBuffer")).toBe(0);
  expect(target.compute).not.toHaveBeenCalled();
  first.dispatch(64);
  const prepared = target.prepareCompute.mock.calls[0][0][0];
  expect(target.compute.mock.calls[0][0]).toEqual(prepared);
  second.dispatch(128);
  await second.prepare();
  expect(onInit).toHaveBeenCalledTimes(2);
  first.dispose();
  second.dispose();
  await expect(first.prepare()).rejects.toThrow(/disposed/);
});

it("rejects reentrant setup and retries a failed initializer on the next use", async () => {
  const gpu = createRecordingGpu();
  const target = renderer();
  const onInit = vi.fn<() => void>();
  const kernel = createCountedComputeKernel(
    () => gpu.device as GpuDevice,
    target,
    {
      shader,
      onInit,
    },
  );
  onInit.mockImplementationOnce(() => kernel.dispatch(1));
  expect(() => kernel.dispatch(-1)).toThrow(RangeError);
  expect(onInit).not.toHaveBeenCalled();
  await expect(kernel.prepare()).rejects.toThrow(/already initializing/);
  expect(target.prepareCompute).not.toHaveBeenCalled();
  expect(target.compute).not.toHaveBeenCalled();
  kernel.dispatch(1);
  await kernel.prepare();
  expect(onInit).toHaveBeenCalledTimes(2);
  kernel.dispose();
});

it("refuses a replaced device before initializing the kernel or writing its bounds", async () => {
  const gpu = createRecordingGpu();
  let device = gpu.device as GpuDevice;
  const onInit = vi.fn();
  const kernel = createCountedComputeKernel(() => device, renderer(), {
    shader,
    onInit,
  });
  device = createRecordingGpu().device as GpuDevice;
  await expect(kernel.prepare()).rejects.toThrow(/replaced device/);
  expect(() => kernel.dispatch(1)).toThrow(/replaced device/);
  expect(onInit).not.toHaveBeenCalled();
  expect(gpu.countOf("queue.writeBuffer")).toBe(0);
  kernel.dispose();
});
