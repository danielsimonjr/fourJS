import { describe, expect, it } from "vitest";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import {
  WebgpuRenderer,
  WgpuComputeCache,
  createComputeBuffer,
  readComputeBufferBytes,
  type GpuDevice,
} from "../src/index.js";

function setupDevice() {
  const gpu = createRecordingGpu();
  const device = gpu.device as GpuDevice;
  const cache = new WgpuComputeCache(device);
  const source = createComputeBuffer(device, { size: 32 });
  gpu.reset();
  return { gpu, device, cache, source };
}

describe("compute-buffer readback ranges and staging", () => {
  it("copies aligned ranges, preserves CPU target identity and tails, and reads to end", async () => {
    const { gpu, device, source } = setupDevice();
    const cpu = new Uint8Array(13).fill(91);
    expect(
      await readComputeBufferBytes(device, source, {
        byteOffset: 24,
        target: cpu.buffer,
      }),
    ).toBe(cpu.buffer);
    expect([...cpu]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 91, 91, 91, 91, 91]);
    const copy = gpu.callsOf("encoder.copyBufferToBuffer")[0].args;
    expect(copy[1]).toBe(24);
    expect(copy[3]).toBe(0);
    expect(copy[4]).toBe(8);
    expect(
      (await readComputeBufferBytes(device, source, { byteOffset: 32 }))
        ?.byteLength,
    ).toBe(0);
    expect(
      (
        await readComputeBufferBytes(device, source, {
          byteOffset: 4,
          byteLength: 4,
        })
      )?.byteLength,
    ).toBe(4);
    expect(gpu.countOf("buffer.destroy")).toBe(3);
  });

  it("rejects invalid source, range, capacity and detached targets before recording or allocating", async () => {
    const { gpu, device, cache, source } = setupDevice();
    const staging = cache.createReadbackBuffer(8),
      other = setupDevice();
    const detached = new ArrayBuffer(8);
    structuredClone(detached, { transfer: [detached] });
    for (const options of [
      { byteOffset: -4 },
      { byteOffset: 2 },
      { byteOffset: 36 },
      { byteLength: 2 },
      { byteLength: NaN },
      { byteLength: -4 },
      { byteOffset: 24, byteLength: 12 },
      { byteLength: 4, target: new ArrayBuffer(3) },
      { byteLength: 0, target: detached },
      { target: staging },
      { target: other.cache.createReadbackBuffer(32) },
    ])
      await expect(
        readComputeBufferBytes(device, source, options),
      ).rejects.toThrow();
    await expect(
      readComputeBufferBytes(device, other.source, { target: staging }),
    ).rejects.toThrow(/live buffer/);
    for (const size of [NaN, -4, 6]) {
      expect(() => cache.createReadbackBuffer(size)).toThrow(/capacity/);
    }
    const limited = new WgpuComputeCache({
      ...device,
      limits: { maxBufferSize: 4 },
    });
    expect(() => limited.createReadbackBuffer(8)).toThrow(/device limit/);
    expect(gpu.countOf("device.createBuffer")).toBe(0);
    expect(gpu.countOf("device.createCommandEncoder")).toBe(0);
    cache.dispose();
    other.cache.dispose();
    limited.dispose();
    expect(() => cache.createReadbackBuffer(4)).toThrow(/disposed/);
  });

  it("leases exact-sized mappings and rejects overlap through release and renderer disposal", async () => {
    const gpu = createRecordingGpu();
    await withHostGpu(gpu.gpu, async () => {
      const renderer = new WebgpuRenderer();
      await renderer.initialize({ canvas: gpu.canvas });
      const source = renderer.createComputeBuffer({ size: 32 }),
        handle = renderer.createReadbackBuffer(24);
      gpu.reset();
      expect(handle.buffer).toBeNull();
      handle.release();
      const first = renderer.readComputeBuffer(source, {
        byteOffset: 4,
        byteLength: 12,
        target: handle,
      });
      expect(() => handle.release()).toThrow(/pending/);
      await expect(
        renderer.readComputeBuffer(source, { byteLength: 4, target: handle }),
      ).rejects.toThrow(/released/);
      const mapped = await first;
      expect(handle.buffer).toBe(mapped);
      expect(mapped.byteLength).toBe(12);
      await expect(
        renderer.readComputeBuffer(source, { byteLength: 4, target: handle }),
      ).rejects.toThrow(/released/);
      handle.release();
      expect(handle.buffer).toBeNull();
      await renderer.readComputeBuffer(source, {
        byteLength: 8,
        target: handle,
      });
      expect(handle.buffer?.byteLength).toBe(8);
      expect(gpu.callsOf("device.createBuffer").map((c) => c.args[0])).toEqual([
        { label: "fourJS:compute-readback", size: 24, usage: 9 },
      ]);
      handle.release();
      await renderer.readComputeBuffer(source, {
        byteLength: 0,
        target: handle,
      });
      expect(handle.buffer?.byteLength).toBe(0);
      renderer.dispose();
      expect(handle.disposed).toBe(true);
      expect(handle.buffer).toBeNull();
      handle.release();
      handle.dispose();
      source.dispose();
    });
  });

  it("recovers from mapping failure and invalidates an in-flight result after disposal", async () => {
    const gpu = createRecordingGpu(),
      raw = gpu.device as GpuDevice;
    let rejectMap = true;
    const device: GpuDevice = {
      ...raw,
      createBuffer(descriptor) {
        const buffer = raw.createBuffer(descriptor);
        return {
          ...buffer,
          mapAsync() {
            return rejectMap
              ? Promise.reject(new Error("mapping failed"))
              : Promise.resolve();
          },
        };
      },
    };
    const cache = new WgpuComputeCache(device),
      handle = cache.createReadbackBuffer(16),
      source = createComputeBuffer(device, { size: 16 });
    await expect(
      readComputeBufferBytes(device, source, { target: handle }),
    ).rejects.toThrow("mapping failed");
    expect(handle.buffer).toBeNull();
    expect(gpu.countOf("buffer.destroy")).toBe(1);
    rejectMap = false;
    const mapped = await readComputeBufferBytes(device, source, {
      target: handle,
    });
    expect(mapped).toBe(handle.buffer);
    handle.release();
    const pending = readComputeBufferBytes(device, source, { target: handle });
    cache.dispose();
    await expect(pending).rejects.toThrow(/disposed during mapping/);
    expect(handle.buffer).toBeNull();
    expect(gpu.countOf("buffer.destroy")).toBe(2);
    await expect(
      readComputeBufferBytes(device, source, { target: handle }),
    ).rejects.toThrow(/live/);
  });
});
