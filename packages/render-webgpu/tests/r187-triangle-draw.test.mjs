import { BufferGeometry } from "@fourjs/geometry";
import * as T from "three";
import { toTrianglesDrawMode } from "three/addons/utils/BufferGeometryUtils.js";
import RenderObject from "three/src/renderers/common/RenderObject.js";
import WebGPUUtils from "three/src/renderers/webgpu/utils/WebGPUUtils.js";
import { expect, it, vi } from "vitest";
import { WgpuGeometryCache, submitMeshDraw } from "../src/wgpu-geometry.js";

it.each([true, false])(
  "preserves r187 triangle order, topology and draw range (indexed=%s)",
  (indexed) => {
    const positions = new Float32Array([
      0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0,
    ]);
    const indices = indexed ? Uint16Array.of(2, 0, 1, 0, 2, 5) : undefined;
    const geometry = new T.BufferGeometry();
    geometry.setAttribute(
      "position",
      new T.BufferAttribute(positions.slice(), 3),
    );
    if (indices) geometry.setIndex(new T.BufferAttribute(indices.slice(), 1));
    // r187 warns on an already triangular stream and keeps its original order.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let mesh;
    try {
      mesh = new T.Mesh(toTrianglesDrawMode(geometry, T.TrianglesDrawMode));
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("already defined as triangles"),
      );
    } finally {
      warn.mockRestore();
    }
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
      const utils = new WebGPUUtils({});
      expect(record.topology).toBe(
        utils.getPrimitiveTopology(mesh, mesh.material),
      );
      expect(record.positionBuffer.bytes).toEqual(
        mesh.geometry.attributes.position.array,
      );
      if (indexed)
        expect(record.indexBuffer.bytes).toEqual(mesh.geometry.index.array);
      else expect(record.indexBuffer).toBeNull();
      for (const start of [0, 3]) {
        mesh.geometry.setDrawRange(start, 6 - start);
        const args = RenderObject.prototype.getDrawParameters.call({
          object: mesh,
          material: mesh.material,
          geometry: mesh.geometry,
          group: null,
          drawRange: mesh.geometry.drawRange,
          getIndex: () => mesh.geometry.index,
        });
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
        expect(draw).toHaveBeenCalledWith(
          args.vertexCount,
          args.instanceCount,
          args.firstVertex,
        );
      }
    } finally {
      cache.dispose();
      native.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  },
);
