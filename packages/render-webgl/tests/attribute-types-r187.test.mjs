import { expect, it } from "vitest";
import * as T from "three";
import { WebGLAttributes } from "three/src/renderers/webgl/WebGLAttributes.js";
import { WebGLUtils } from "three/src/renderers/webgl/WebGLUtils.js";
import { BufferAttribute } from "@fourjs/geometry";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
import { GlNamedAttributes } from "../src/gl-named-attributes.js";

// Compare scalar upload types. The native named input is a floating-point
// vec2, so this does not assert integer shader inputs or integer pointer mode.
it.each([
  [Int16Array, T.ShortType],
  [Uint16Array, T.UnsignedShortType],
  [Int32Array, T.IntType],
  [Uint32Array, T.UnsignedIntType],
])("matches r187 WebGL attribute storage for %s", (ArrayType, type) => {
  const recorder = createRecordingGl();
  const gl = Object.assign(recorder.gl, {
    ARRAY_BUFFER: 0x8892,
    SHORT: 0x1402,
    UNSIGNED_SHORT: 0x1403,
    INT: 0x1404,
    UNSIGNED_INT: 0x1405,
    disableVertexAttribArray() {},
  });
  const attributes = WebGLAttributes(gl);
  const array = ArrayType.of(1, 2, 0xffff, 0, 3, 4);
  const ref = new T.BufferAttribute(array, 2);
  attributes.update(ref, gl.ARRAY_BUFFER);
  const uploaded = attributes.get(ref);
  expect(uploaded.type).toBe(WebGLUtils(gl).convert(type));
  const input = new BufferAttribute(array.slice(), ref.itemSize);
  const geometry = { vertexCount: input.count, getAttribute: () => input };
  const native = new GlNamedAttributes(gl, [
    { name: "values", type: "vec2", rate: "vertex" },
  ]);
  try {
    expect(
      native.draw(
        { mode: 4, count: input.count, indexType: null },
        { geometry },
      ),
    ).toBe(1);
    const [reference, actual] = recorder.callsOf("bufferData");
    expect(actual.args[1]).toEqual(reference.args[1]);
    expect(actual.args[1].BYTES_PER_ELEMENT).toBe(uploaded.bytesPerElement);
    expect(recorder.callsOf("vertexAttribPointer")[0].args).toEqual([
      4,
      ref.itemSize,
      uploaded.type,
      ref.normalized,
      0,
      0,
    ]);
  } finally {
    native.dispose();
    attributes.remove(ref);
  }
});
