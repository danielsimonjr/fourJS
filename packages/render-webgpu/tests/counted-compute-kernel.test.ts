import { expect, it, vi } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import type { ComputePassDescriptor } from "@fourjs/render";
import type { GpuDevice } from "../src/webgpu-device.js";
import { createCountedComputeKernel } from "../src/counted-compute-kernel.js";

const shader = "fn computeInvocation(index:u32, id:vec3u) {}";

it("splits an invocation count along all three grid axes and bounds the last row", () => {
  const gpu = createRecordingGpu();
  const device: GpuDevice = {
    ...(gpu.device as GpuDevice),
    limits: { maxComputeWorkgroupsPerDimension: 2 },
  };
  const submit = vi.fn<(pass: ComputePassDescriptor) => void>();
  const run = createCountedComputeKernel(device, submit, {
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
      createCountedComputeKernel(device, vi.fn(), {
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
    createCountedComputeKernel(fullDevice, vi.fn(), {
      shader,
      bindings: [storage],
    }),
  ).toThrow(/binding/);
  expect(gpu.countOf("device.createBuffer")).toBe(0);
  const submit = vi.fn<(pass: ComputePassDescriptor) => void>();
  const run = createCountedComputeKernel(gpu.device as GpuDevice, submit, {
    shader,
  });
  run.dispatch(65);
  run.dispatch(0xffffffff);
  expect(submit.mock.calls[0][0].shader).toContain("@workgroup_size(64, 1, 1)");
  expect(submit.mock.calls[0][0].workgroups).toEqual([2, 1, 1]);
  expect(submit.mock.calls[1][0].workgroups).toEqual([65535, 1025, 1]);
  run.dispose();
});
