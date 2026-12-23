import { BufferGeometry } from "@fourjs/geometry";
import { expect, it } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { createComputeBuffer } from "../src/wgpu-compute.js";
import { submitMeshDraw, WgpuGeometryCache } from "../src/wgpu-geometry.js";

// Draw method, command buffer size in bytes, and indirectOffset of a r187
// geometry with two indirect draws that start at byte 4
it.each([
  [true, "pass.drawIndexed", 44, [4, 24]],
  [false, "pass.draw", 36, [4, 20]],
])(
  "matches r187 indirect command offsets and detaches to a direct draw (indexed=%s)",
  (indexed, name, byteLength, offsets) => {
    const gpu = createRecordingGpu(),
      device = gpu.device,
      cache = new WgpuGeometryCache(device);
    const native = new BufferGeometry({
      positions: new Float32Array(9),
      indices: indexed ? Uint16Array.of(0, 1, 2) : undefined,
    });
    const buffer = createComputeBuffer(device, {
      size: byteLength,
      indirect: true,
    });
    try {
      const pass = device
        .createCommandEncoder()
        .beginRenderPass({ colorAttachments: [] });
      cache.setIndirectDraw(native, buffer, 4, 2);
      const record = cache.acquire(native);
      expect(submitMeshDraw(pass, record)).toBe(true);
      expect(record.indirect.buffer.byteLength).toBe(byteLength);
      expect(gpu.callsOf(name + "Indirect").map((call) => call.args)).toEqual(
        offsets.map((offset) => [buffer.buffer, offset]),
      );
      cache.setIndirectDraw(native, null, 0);
      expect(record.indirect ?? null).toBeNull();
      expect(submitMeshDraw(pass, record)).toBe(true);
      expect(gpu.callsOf(name)).toHaveLength(1);
    } finally {
      cache.dispose();
      buffer.dispose();
      native.dispose();
    }
  },
);
