import { expect, it, vi } from "vitest";
import {
  WebgpuBitonicSort,
  WebgpuCountingSort,
  countingSortIndices,
} from "../src/gpu-sort.js";
import type { ComputeBufferOptions } from "../src/wgpu-compute.js";
import { WgpuComputeBuffer } from "../src/wgpu-compute.js";

function host() {
  return {
    compute: vi.fn(),
    writeComputeBuffer: vi.fn(),
    createComputeBuffer: vi.fn(
      ({ size }: ComputeBufferOptions) =>
        new WgpuComputeBuffer({ destroy: vi.fn() }, size!),
    ),
  };
}
it("submits flip and disperse spans in network order and restarts after completion", () => {
  const renderer = host(),
    input = renderer.createComputeBuffer({ size: 20 });
  const sorter = new WebgpuBitonicSort(renderer, input, 5);
  expect(sorter.computeStep()).toBe(false);
  sorter.compute();
  expect(
    renderer.writeComputeBuffer.mock.calls.map((call) =>
      Array.from(call[1] as Uint32Array).slice(1, 3),
    ),
  ).toEqual([
    [2, 1],
    [4, 2],
    [4, 1],
    [8, 4],
    [8, 2],
    [8, 1],
  ]);
  sorter.compute();
  expect(renderer.compute).toHaveBeenCalledTimes(12);
  sorter.dispose();
  expect(input.disposed).toBe(false);
  expect(() => sorter.compute()).toThrow("disposed");
  for (const count of [0, 1]) {
    const s = new WebgpuBitonicSort(renderer, input, count);
    expect(s.computeStep()).toBe(true);
    s.dispose();
  }
});
it("validates counts and storage, rejects aliases and cleans up partial construction", () => {
  const renderer = host(),
    input = renderer.createComputeBuffer({ size: 4 });
  for (const count of [-1, Infinity, 1.5, 2 ** 32])
    expect(() => new WebgpuBitonicSort(renderer, input, count)).toThrow();
  expect(() => new WebgpuBitonicSort(renderer, input, 2)).toThrow(
    "large enough",
  );
  expect(
    () => new WebgpuBitonicSort(renderer, input, 1, "bad" as "u32"),
  ).toThrow("scalar");
  expect(() => new WebgpuCountingSort(renderer, 1, 0)).toThrow();
  const s = new WebgpuCountingSort(renderer, 1);
  expect(() => s.compute(s.order)).toThrow("distinct");
  s.compute(input);
  expect(renderer.compute).toHaveBeenCalledTimes(4);
  s.dispose();
  expect(() => s.compute(input)).toThrow();
  const empty = new WebgpuCountingSort(renderer, 0);
  empty.compute(input);
  expect(renderer.compute).toHaveBeenCalledTimes(4);
  empty.dispose();
  const first = renderer.createComputeBuffer({ size: 4 });
  renderer.createComputeBuffer
    .mockReturnValueOnce(first)
    .mockImplementationOnce(() => {
      throw new Error("allocation");
    });
  expect(() => new WebgpuCountingSort(renderer, 2)).toThrow("allocation");
  expect(first.disposed).toBe(true);
  input.dispose();
  expect(() => new WebgpuBitonicSort(renderer, input, 0)).toThrow("live");
});
it("matches stable r187 CPU sorting for empty, repeated and clamped unsigned keys", () => {
  const keys = Uint32Array.of(2, 3, 0xffffffff, 2, 1, 0, 1);
  // CountingSort.computeCPU in r187 gives this order for each bin count.
  for (const [bins, order] of [
    [1, [0, 1, 2, 3, 4, 5, 6]],
    [4, [5, 4, 6, 0, 3, 1, 2]],
    [13, [5, 4, 6, 0, 3, 1, 2]],
  ] as const) {
    expect(countingSortIndices(new Uint32Array(), bins)).toEqual(
      new Uint32Array(),
    );
    expect(countingSortIndices(keys, bins)).toEqual(Uint32Array.from(order));
  }
});
