import { expect, it, vi } from "vitest";
import {
  BufferAttribute,
  InterleavedStream,
  BufferGeometry,
  markAttributeRangesDirty,
} from "@fourjs/geometry";
import { GlNamedAttributes } from "../src/gl-named-attributes.js";
import { GL } from "../src/gl-program.js";
import {
  bindWebglBufferAttribute,
  borrowedWebglField,
} from "../src/external-buffer-attribute.js";

function context() {
  let bound = null;
  return {
    ...GL,
    createVertexArray: () => ({}),
    createBuffer: () => ({}),
    bindVertexArray() {},
    bindBuffer(target, buffer) {
      if (target === GL.ARRAY_BUFFER) bound = buffer;
    },
    disableVertexAttribArray() {},
    enableVertexAttribArray() {},
    vertexAttribPointer: vi.fn(),
    vertexAttribDivisor() {},
    drawArraysInstanced() {},
    bufferData: vi.fn(),
    bufferSubData: vi.fn(),
    deleteBuffer() {},
    deleteVertexArray() {},
    getParameter: () => bound,
    getBufferParameter: () => 48,
    isBuffer: () => true,
  };
}
const record = {
  mode: GL.TRIANGLES,
  positionBuffer: {},
  indexBuffer: null,
  count: 3,
  indexType: null,
};
it.each([false, true])(
  "matches r187 upload callbacks, unchanged draws and partial updates (interleaved=%s)",
  (interleaved) => {
    const gl = context();
    const geometry = new BufferGeometry({ positions: new Float32Array(9) });
    const stream = new InterleavedStream(new Float32Array(12), 4);
    const field = interleaved
      ? stream.field(0, 4)
      : new BufferAttribute(new Float32Array(12), 4);
    geometry.setAttribute("shade", field);
    const bindings = new GlNamedAttributes(gl, [
      { name: "shade", type: "vec4", rate: "vertex" },
    ]);
    field.onUpload = vi.fn();
    try {
      // Call the hook directly first, then through the real cache. Each count is
      // the total after the same step in three r187.
      field.onUpload();
      for (const [changed, uploads] of [
        [false, 2],
        [false, 2],
        [true, 3],
        [false, 3],
      ]) {
        if (changed) {
          if (interleaved) {
            stream.array[4] = 9;
            stream.markDirty(1, 1);
          } else {
            field.array[4] = 9;
            markAttributeRangesDirty(field, [{ start: 4, count: 4 }]);
          }
        }
        expect(bindings.draw(record, { geometry })).toBe(1);
        expect(field.onUpload.mock.calls).toEqual(Array(uploads).fill([]));
      }
      expect(gl.bufferSubData).toHaveBeenCalledOnce();
      // r187 issues the same partial write.
      const array = new Float32Array(12);
      array[4] = 9;
      expect(gl.bufferSubData.mock.calls).toEqual([
        [GL.ARRAY_BUFFER, 16, array, 4, 4],
      ]);
    } finally {
      bindings.dispose();
      geometry.dispose();
    }
  },
);

it("rebinds a borrowed GL attribute with the new buffer, scalar type and width", () => {
  const gl = context();
  const second = {};
  const geometry = new BufferGeometry({ positions: new Float32Array(9) });
  const bindings = new GlNamedAttributes(gl, [
    { name: "shade", type: "vec2", rate: "vertex" },
  ]);
  const release = bindWebglBufferAttribute(gl, geometry, "shade", {
    buffer: second,
    type: GL.UNSIGNED_SHORT,
    itemSize: 2,
    count: geometry.vertexCount,
  });
  try {
    // A r187 GLBufferAttribute given the same buffer, type, item size and count
    // publishes these values.
    expect(borrowedWebglField(geometry, gl, "shade")).toMatchObject({
      buffer: second,
      type: 0x1403,
      count: 3,
      itemSize: 2,
    });
    expect(bindings.draw(record, { geometry })).toBe(1);
    expect(gl.vertexAttribPointer).toHaveBeenCalledWith(
      4,
      2,
      0x1403,
      false,
      0,
      0,
    );
  } finally {
    release();
    bindings.dispose();
    geometry.dispose();
  }
});
