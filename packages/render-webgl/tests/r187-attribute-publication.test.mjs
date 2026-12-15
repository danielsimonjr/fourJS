import * as T from "three";
import { WebGLAttributes } from "three/src/renderers/webgl/WebGLAttributes.js";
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
  "compares actual upload callbacks, unchanged draws and partial updates (interleaved=%s)",
  (interleaved) => {
    const gl = context(),
      ref = context(),
      attrs = WebGLAttributes(ref);
    const geometry = new BufferGeometry({ positions: new Float32Array(9) });
    const stream = new InterleavedStream(new Float32Array(12), 4);
    const field = interleaved
      ? stream.field(0, 4)
      : new BufferAttribute(new Float32Array(12), 4);
    geometry.setAttribute("shade", field);
    const bindings = new GlNamedAttributes(gl, [
      { name: "shade", type: "vec4", rate: "vertex" },
    ]);
    const source = new T.InterleavedBuffer(new Float32Array(12), 4);
    const packed = new T.BufferAttribute(new Float32Array(12), 4);
    const other = interleaved
      ? new T.InterleavedBufferAttribute(source, 4, 0)
      : packed;
    const callback = vi.fn();
    field.onUpload = vi.fn();
    if (interleaved) source.onUpload(callback);
    else packed.onUpload(callback);
    try {
      // Trigger the registered hooks directly first, then through the real caches.
      if (interleaved) source.onUploadCallback();
      else packed.onUploadCallback();
      field.onUpload();
      expect(callback).toHaveBeenCalledOnce();
      for (const changed of [false, false, true, false]) {
        if (changed) {
          other.array[4] = 9;
          if (interleaved) {
            stream.array[4] = 9;
            stream.markDirty(1, 1);
            source.addUpdateRange(4, 4);
          } else {
            field.array[4] = 9;
            markAttributeRangesDirty(field, [{ start: 4, count: 4 }]);
            packed.addUpdateRange(4, 4);
          }
          other.needsUpdate = true;
        }
        attrs.update(other, GL.ARRAY_BUFFER);
        expect(bindings.draw(record, { geometry })).toBe(1);
        expect(field.onUpload.mock.calls).toEqual(callback.mock.calls);
      }
      expect(callback).toHaveBeenCalledTimes(3);
      expect(gl.bufferSubData).toHaveBeenCalledOnce();
      expect(gl.bufferSubData.mock.calls).toEqual(ref.bufferSubData.mock.calls);
    } finally {
      attrs.remove(other);
      bindings.dispose();
      geometry.dispose();
    }
  },
);

it("rebinds a borrowed GL attribute with the new buffer, scalar type and width", () => {
  const gl = context(),
    attrs = WebGLAttributes(gl);
  const first = {},
    second = {};
  const attr = new T.GLBufferAttribute(first, GL.FLOAT, 1, 4, 4);
  attrs.update(attr, GL.ARRAY_BUFFER);
  const geometry = new BufferGeometry({ positions: new Float32Array(9) });
  const bindings = new GlNamedAttributes(gl, [
    { name: "shade", type: "vec2", rate: "vertex" },
  ]);
  attr.setBuffer(second);
  attr.setType(GL.UNSIGNED_SHORT, 2);
  attr.setItemSize(2);
  attr.setCount(3);
  attr.needsUpdate = true;
  attrs.update(attr, GL.ARRAY_BUFFER);
  const release = bindWebglBufferAttribute(gl, geometry, "shade", {
    buffer: second,
    type: GL.UNSIGNED_SHORT,
    itemSize: 2,
    count: geometry.vertexCount,
  });
  try {
    const data = attrs.get(attr);
    expect(borrowedWebglField(geometry, gl, "shade")).toMatchObject({
      buffer: data.buffer,
      type: data.type,
      count: attr.count,
      itemSize: attr.itemSize,
    });
    expect(bindings.draw(record, { geometry })).toBe(1);
    expect(gl.vertexAttribPointer).toHaveBeenCalledWith(
      4,
      attr.itemSize,
      data.type,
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
