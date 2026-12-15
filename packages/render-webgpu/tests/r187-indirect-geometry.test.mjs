import { BufferGeometry } from "@fourjs/geometry";
import * as T from "three/webgpu";
import { expect, it } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { createComputeBuffer } from "../src/wgpu-compute.js";
import { submitMeshDraw, WgpuGeometryCache } from "../src/wgpu-geometry.js";

it.each([true, false])(
  "matches r187 indirect command offsets and detaches to a direct draw (indexed=%s)",
  (indexed) => {
    const gpu = createRecordingGpu(),
      device = gpu.device,
      cache = new WgpuGeometryCache(device);
    const native = new BufferGeometry({
      positions: new Float32Array(9),
      indices: indexed ? Uint16Array.of(0, 1, 2) : undefined,
    });
    const ref = new T.BufferGeometry();
    ref.setAttribute("position", new T.BufferAttribute(new Float32Array(9), 3));
    if (indexed) ref.setIndex([0, 1, 2]);
    const words = indexed ? 5 : 4;
    const commands = new T.IndirectStorageBufferAttribute(
      new Uint32Array(2 * words + 1),
      1,
    );
    const buffer = createComputeBuffer(device, {
      size: commands.array.byteLength,
      indirect: true,
    });
    try {
      const pass = device
        .createCommandEncoder()
        .beginRenderPass({ colorAttachments: [] });
      const offsets = [4, 4 + words * 4];
      ref.setIndirect(commands, offsets);
      cache.setIndirectDraw(native, buffer, 4, 2);
      const record = cache.acquire(native);
      expect(submitMeshDraw(pass, record)).toBe(true);
      const name = ref.getIndex() ? "pass.drawIndexed" : "pass.draw";
      expect(record.indirect.buffer.byteLength).toBe(
        ref.getIndirect().array.byteLength,
      );
      expect(gpu.callsOf(name + "Indirect").map((call) => call.args)).toEqual(
        ref.indirectOffset.map((offset) => [buffer.buffer, offset]),
      );
      ref.setIndirect(null);
      cache.setIndirectDraw(native, null, 0);
      expect(record.indirect ?? null).toBe(ref.getIndirect());
      expect(submitMeshDraw(pass, record)).toBe(true);
      expect(gpu.callsOf(name)).toHaveLength(1);
    } finally {
      cache.dispose();
      buffer.dispose();
      native.dispose();
      ref.dispose();
    }
  },
);
