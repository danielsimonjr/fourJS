import { expect, it } from "vitest";
import { BufferAttribute } from "@fourjs/geometry";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
import { GlNamedAttributes } from "../src/gl-named-attributes.js";

// Compare scalar upload types. The native named input is a floating-point
// vec2, so this does not assert integer shader inputs or integer pointer mode.
// Three r187 uploads the attribute's array unchanged with these GL types.
it.each([
  [Int16Array, 0x1402, 2],
  [Uint16Array, 0x1403, 2],
  [Int32Array, 0x1404, 4],
  [Uint32Array, 0x1405, 4],
])("matches r187 WebGL attribute storage for %s", (ArrayType, type, bytes) => {
  const recorder = createRecordingGl();
  const gl = Object.assign(recorder.gl, {
    ARRAY_BUFFER: 0x8892,
    SHORT: 0x1402,
    UNSIGNED_SHORT: 0x1403,
    INT: 0x1404,
    UNSIGNED_INT: 0x1405,
    disableVertexAttribArray() {},
  });
  const array = ArrayType.of(1, 2, 0xffff, 0, 3, 4);
  const input = new BufferAttribute(array.slice(), 2);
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
    const [actual] = recorder.callsOf("bufferData");
    expect(actual.args[1]).toEqual(array);
    expect(actual.args[1].BYTES_PER_ELEMENT).toBe(bytes);
    expect(recorder.callsOf("vertexAttribPointer")[0].args).toEqual([
      4,
      2,
      type,
      false,
      0,
      0,
    ]);
  } finally {
    native.dispose();
  }
});
