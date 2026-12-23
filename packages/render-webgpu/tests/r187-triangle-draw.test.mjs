import { BufferGeometry } from "@fourjs/geometry";
import { expect, it, vi } from "vitest";
import { WgpuGeometryCache, submitMeshDraw } from "../src/wgpu-geometry.js";

it.each([true, false])(
  "preserves r187 triangle order, topology and draw range (indexed=%s)",
  (indexed) => {
    const positions = new Float32Array([
      0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0,
    ]);
    const indices = indexed ? Uint16Array.of(2, 0, 1, 0, 2, 5) : undefined;
    const native = new BufferGeometry({ positions, indices });
    const cache = new WgpuGeometryCache({
      createBuffer: () => ({ destroy() {} }),
      queue: {
        writeBuffer(buffer, offset, data) {
          buffer.bytes = data.slice();
        },
      },
    });
    try {
      const record = cache.acquire(native);
      // toTrianglesDrawMode in r187 keeps the order of a triangle geometry, and
      // WebGPUUtils.getPrimitiveTopology gives this topology.
      expect(record.topology).toBe("triangle-list");
      expect(record.positionBuffer.bytes).toEqual(positions);
      if (indexed) expect(record.indexBuffer.bytes).toEqual(indices);
      else expect(record.indexBuffer).toBeNull();
      // Vertex count, instance count and first vertex from the r187 RenderObject
      for (const [start, ...args] of [
        [0, 6, 1, 0],
        [3, 3, 1, 3],
      ]) {
        const pass = {
          setIndexBuffer: vi.fn(),
          draw: vi.fn(),
          drawIndexed: vi.fn(),
        };
        submitMeshDraw(pass, record, undefined, 1, {
          drawStart: start,
          drawCount: record.count - start,
        });
        const draw = indexed ? pass.drawIndexed : pass.draw;
        expect(draw).toHaveBeenCalledWith(...args);
      }
    } finally {
      cache.dispose();
      native.dispose();
    }
  },
);
