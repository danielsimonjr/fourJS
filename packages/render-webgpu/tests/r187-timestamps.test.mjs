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
  const timer = new WgpuGpuTimer();
  const device = timestampDevice();
  try {
    expect(timer.beginPass(device)).toBeUndefined();
    timer.arm();
    // The second value is the duration in milliseconds that the WebGPUBackend of
    // three r187 resolves for the same pass.
    for (const [elapsed, ms] of [
      [2198877n, 2.198877],
      [327651n, 0.327651],
    ]) {
      const native = timer.beginPass(device);
      expect(native).toMatchObject({
        querySet: { type: "timestamp" },
        beginningOfPassWriteIndex: 0,
        endOfPassWriteIndex: 1,
      });
      writePass(native, elapsed);
      const encoder = device.createCommandEncoder();
      timer.resolve(encoder);
      device.queue.submit([encoder.finish()]);
      timer.afterSubmit();
      // Let the asynchronous buffer mapping finish.
      await new Promise((resolve) => setImmediate(resolve));
      expect(timer.lastGpuFrameTimeSeconds).toBeCloseTo(ms / 1000, 12);
    }
  } finally {
    vi.unstubAllGlobals();
    timer.dispose();
  }
});
