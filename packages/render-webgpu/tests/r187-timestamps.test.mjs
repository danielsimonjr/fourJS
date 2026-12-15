import { TimestampQuery, WebGPUBackend } from "three/webgpu";
import { expect, it, vi } from "vitest";
import { GPU_BUFFER_USAGE, GPU_MAP_MODE } from "../src/webgpu-device.js";
import { WgpuGpuTimer } from "../src/wgpu-gpu-timer.js";

// Only the two fields recognized by GPURenderPassTimestampWrites cause writes.
// A misspelled field must leave the corresponding slot at zero.
function writePass(
  { querySet, beginningOfPassWriteIndex, endOfPassWriteIndex },
  elapsed,
) {
  const start = 12345678901234567n;
  querySet.times[beginningOfPassWriteIndex] = start;
  querySet.times[endOfPassWriteIndex] = start + elapsed;
}

function timestampDevice() {
  return {
    features: new Set(["timestamp-query"]),
    createQuerySet: ({ type, count }) => ({
      type,
      times: new BigUint64Array(count),
      destroy() {},
    }),
    createBuffer: ({ size }) => ({
      bytes: new Uint8Array(size),
      mapState: "unmapped",
      async mapAsync() {
        this.mapState = "mapped";
      },
      getMappedRange(offset = 0, length = size) {
        return this.bytes.buffer.slice(offset, offset + length);
      },
      unmap() {
        this.mapState = "unmapped";
      },
      destroy() {},
    }),
    createCommandEncoder: () => ({
      resolveQuerySet(querySet, first, count, buffer, offset) {
        buffer.bytes.set(
          new Uint8Array(querySet.times.buffer, first * 8, count * 8),
          offset,
        );
      },
      copyBufferToBuffer(from, start, to, offset, size) {
        to.bytes.set(from.bytes.subarray(start, start + size), offset);
      },
      finish() {
        return {};
      },
    }),
    queue: { submit() {} },
  };
}

it("writes and resolves r187 render timestamp pairs and converts milliseconds to seconds", async () => {
  vi.stubGlobal("GPUBufferUsage", GPU_BUFFER_USAGE);
  vi.stubGlobal("GPUMapMode", GPU_MAP_MODE);
  const backend = new WebGPUBackend({ trackTimestamp: true });
  backend.device = timestampDevice();
  const timer = new WgpuGpuTimer();
  const device = timestampDevice();
  try {
    expect(timer.beginPass(device)).toBeUndefined();
    timer.arm();
    for (const [i, elapsed] of [2198877n, 327651n].entries()) {
      const descriptor = {};
      backend.initTimestampQuery(
        TimestampQuery.RENDER,
        "views:f" + i,
        descriptor,
      );
      const expected = descriptor.timestampWrites;
      const native = timer.beginPass(device);
      expect(native).toMatchObject({
        querySet: { type: expected.querySet.type },
        beginningOfPassWriteIndex: expected.beginningOfPassWriteIndex,
        endOfPassWriteIndex: expected.endOfPassWriteIndex,
      });
      writePass(expected, elapsed);
      writePass(native, elapsed);
      const encoder = device.createCommandEncoder();
      timer.resolve(encoder);
      device.queue.submit([encoder.finish()]);
      timer.afterSubmit();
      const ms =
        await backend.timestampQueryPool[
          TimestampQuery.RENDER
        ].resolveQueriesAsync();
      expect(ms).toBe(Number(elapsed) / 1e6);
      expect(timer.lastGpuFrameTimeSeconds).toBeCloseTo(ms / 1000, 12);
    }
  } finally {
    vi.unstubAllGlobals();
    timer.dispose();
    await backend.timestampQueryPool[TimestampQuery.RENDER]?.dispose();
  }
});
