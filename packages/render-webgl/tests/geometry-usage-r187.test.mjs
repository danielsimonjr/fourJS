import {
  setWebglGeometryUsage,
  BufferGeometry,
  parseThreeBufferGeometry,
} from "@fourjs/geometry";
import * as T from "three";
import { WebGLAttributes } from "three/src/renderers/webgl/WebGLAttributes.js";
import { expect, it, vi } from "vitest";
import {
  GeometryCache,
  GEOMETRY_RING_PROMOTE_AFTER,
  GEOMETRY_RING_SLOTS,
} from "../src/gl-geometry.js";
import { GlNamedAttributes } from "../src/gl-named-attributes.js";
import { GL } from "../src/gl-program.js";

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
function upload(attribute) {
  const gl = context();
  WebGLAttributes(gl).update(attribute, GL.ARRAY_BUFFER);
  return gl.bufferData.mock.calls[0];
}

it.each([
  T.StaticDrawUsage,
  T.DynamicDrawUsage,
  T.StreamDrawUsage,
  T.StaticReadUsage,
  T.DynamicReadUsage,
  T.StreamReadUsage,
  T.StaticCopyUsage,
  T.DynamicCopyUsage,
  T.StreamCopyUsage,
])(
  "honors r187 bufferData hint %i for authored and imported streams across ring promotion",
  (usage) => {
    const ref = new T.BufferGeometry();
    ref.setAttribute(
      "position",
      new T.BufferAttribute(positions, 3).setUsage(usage),
    );
    ref.setAttribute(
      "weight",
      new T.BufferAttribute(new Float32Array([1, 2, 3]), 1).setUsage(usage),
    );
    const json = JSON.parse(JSON.stringify(ref.toJSON()));
    const loaded = new T.BufferGeometryLoader().parse(json);
    const imported = parseThreeBufferGeometry(json).geometry;
    const authored = setWebglGeometryUsage(new BufferGeometry({ positions }), {
      positions: usage,
    });
    const expected = upload(loaded.getAttribute("position"));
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
        expect(gl.bufferData.mock.calls).toEqual([
          upload(loaded.getAttribute("weight")),
        ]);
        binding.dispose();
      }
      cache.dispose();
      geometry.dispose();
    }
    loaded.dispose();
    ref.dispose();
  },
);

it("keeps automatic static allocation and dynamic ring hints for unspecified streams", () => {
  const gl = context(),
    cache = new GeometryCache(gl);
  const geometry = new BufferGeometry({ positions });
  cache.acquire(geometry);
  expect(gl.bufferData.mock.calls[0]).toEqual(
    upload(new T.BufferAttribute(positions, 3)),
  );
  for (let i = 0; i < GEOMETRY_RING_PROMOTE_AFTER; i++) {
    geometry.markDirty();
    cache.acquire(geometry);
  }
  expect(gl.bufferData.mock.calls.at(-1)).toEqual(
    upload(new T.BufferAttribute(positions, 3).setUsage(T.DynamicDrawUsage)),
  );
  cache.dispose();
  geometry.dispose();
});

it("keeps vertex and index allocations independent of later hints object changes", () => {
  const gl = context(),
    cache = new GeometryCache(gl);
  const webglUsage = {
    positions: T.StreamDrawUsage,
    indices: T.StaticCopyUsage,
  };
  const indices = new Uint16Array([0, 1, 2]);
  const geometry = setWebglGeometryUsage(
    new BufferGeometry({ positions, indices }),
    webglUsage,
  );
  webglUsage.indices = T.DynamicDrawUsage;
  cache.acquire(geometry);
  expect(gl.bufferData.mock.calls).toEqual([
    [GL.ARRAY_BUFFER, positions, T.StreamDrawUsage],
    [GL.ELEMENT_ARRAY_BUFFER, indices, T.StaticCopyUsage],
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
    setWebglGeometryUsage(geometry, { badStream: T.StreamDrawUsage }),
  ).toThrow(RangeError);
  expect(geometry.webglUsage).toBeUndefined();
  expect(
    setWebglGeometryUsage(geometry, { positions: T.StaticDrawUsage }),
  ).toBe(geometry);
  expect(() =>
    setWebglGeometryUsage(geometry, { positions: T.DynamicDrawUsage }),
  ).toThrow(TypeError);
  geometry.dispose();
});
