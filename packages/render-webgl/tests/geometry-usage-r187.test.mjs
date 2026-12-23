import {
  setWebglGeometryUsage,
  BufferGeometry,
  parseThreeBufferGeometry,
} from "@fourjs/geometry";
import { expect, it, vi } from "vitest";
import {
  GeometryCache,
  GEOMETRY_RING_PROMOTE_AFTER,
  GEOMETRY_RING_SLOTS,
} from "../src/gl-geometry.js";
import { GlNamedAttributes } from "../src/gl-named-attributes.js";
import { GL } from "../src/gl-program.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

// Each recording holds the JSON that three r187 writes for a geometry with one
// usage, and the `bufferData` arguments of its loaded attributes.
const reference = recorded(import.meta.url);
const StaticDrawUsage = 35044,
  DynamicDrawUsage = 35048,
  StreamDrawUsage = 35040,
  StaticReadUsage = 35045,
  DynamicReadUsage = 35049,
  StreamReadUsage = 35041,
  StaticCopyUsage = 35046,
  DynamicCopyUsage = 35050,
  StreamCopyUsage = 35042;

function context() {
  return {
    FLOAT: GL.FLOAT,
    createBuffer: () => ({}),
    createVertexArray: () => ({}),
    bindBuffer: vi.fn(),
    bindVertexArray: vi.fn(),
    deleteBuffer: vi.fn(),
    deleteVertexArray: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    disableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    vertexAttribDivisor: vi.fn(),
    drawArraysInstanced: vi.fn(),
    bufferData: vi.fn(),
    bufferSubData: vi.fn(),
  };
}
const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
it.each([
  StaticDrawUsage,
  DynamicDrawUsage,
  StreamDrawUsage,
  StaticReadUsage,
  DynamicReadUsage,
  StreamReadUsage,
  StaticCopyUsage,
  DynamicCopyUsage,
  StreamCopyUsage,
])(
  "honors r187 bufferData hint %i for authored and imported streams across ring promotion",
  (usage) => {
    const { json, position: expected, weight } = reference("usage " + usage);
    const imported = parseThreeBufferGeometry(json).geometry;
    const authored = setWebglGeometryUsage(new BufferGeometry({ positions }), {
      positions: usage,
    });
    for (const geometry of [authored, imported]) {
      const gl = context();
      const cache = new GeometryCache(gl);
      const record = cache.acquire(geometry);
      expect(gl.bufferData.mock.calls).toEqual([expected]);
      for (
        let i = 0;
        i < GEOMETRY_RING_PROMOTE_AFTER + GEOMETRY_RING_SLOTS;
        i++
      ) {
        geometry.markDirty();
        cache.acquire(geometry);
      }
      expect(gl.bufferSubData).toHaveBeenCalled();
      for (const call of gl.bufferData.mock.calls)
        expect(call).toEqual(expected);
      if (geometry === imported) {
        gl.bufferData.mockClear();
        const binding = new GlNamedAttributes(gl, [
          { name: "weight", type: "float", rate: "vertex" },
        ]);
        binding.draw(record, { geometry });
        expect(gl.bufferData.mock.calls).toEqual([weight]);
        binding.dispose();
      }
      cache.dispose();
      geometry.dispose();
    }
  },
);

it("keeps automatic static allocation and dynamic ring hints for unspecified streams", () => {
  const gl = context(),
    cache = new GeometryCache(gl);
  const geometry = new BufferGeometry({ positions });
  cache.acquire(geometry);
  expect(gl.bufferData.mock.calls[0]).toEqual([
    GL.ARRAY_BUFFER,
    positions,
    StaticDrawUsage,
  ]);
  for (let i = 0; i < GEOMETRY_RING_PROMOTE_AFTER; i++) {
    geometry.markDirty();
    cache.acquire(geometry);
  }
  expect(gl.bufferData.mock.calls.at(-1)).toEqual([
    GL.ARRAY_BUFFER,
    positions,
    DynamicDrawUsage,
  ]);
  cache.dispose();
  geometry.dispose();
});

it("keeps vertex and index allocations independent of later hints object changes", () => {
  const gl = context(),
    cache = new GeometryCache(gl);
  const webglUsage = {
    positions: StreamDrawUsage,
    indices: StaticCopyUsage,
  };
  const indices = new Uint16Array([0, 1, 2]);
  const geometry = setWebglGeometryUsage(
    new BufferGeometry({ positions, indices }),
    webglUsage,
  );
  webglUsage.indices = DynamicDrawUsage;
  cache.acquire(geometry);
  expect(gl.bufferData.mock.calls).toEqual([
    [GL.ARRAY_BUFFER, positions, StreamDrawUsage],
    [GL.ELEMENT_ARRAY_BUFFER, indices, StaticCopyUsage],
  ]);
  cache.dispose();
  geometry.dispose();
});
it("validates opt-in geometry hints before installing an immutable snapshot", () => {
  const geometry = new BufferGeometry({ positions });
  expect(() => setWebglGeometryUsage(geometry, null)).toThrow(TypeError);
  expect(() => setWebglGeometryUsage(geometry, { colors: 42 })).toThrow(
    RangeError,
  );
  expect(() =>
    setWebglGeometryUsage(geometry, { badStream: StreamDrawUsage }),
  ).toThrow(RangeError);
  expect(geometry.webglUsage).toBeUndefined();
  expect(setWebglGeometryUsage(geometry, { positions: StaticDrawUsage })).toBe(
    geometry,
  );
  expect(() =>
    setWebglGeometryUsage(geometry, { positions: DynamicDrawUsage }),
  ).toThrow(TypeError);
  geometry.dispose();
});
