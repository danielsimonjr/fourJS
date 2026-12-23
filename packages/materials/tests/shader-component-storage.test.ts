import { expect, it } from "vitest";
import {
  createShaderComponentArray,
  ShaderStorageBuffer,
  shaderStorageStride,
  SHADER_VALUE_COMPONENTS,
  type ShaderValueType,
} from "../src/index.js";
import { isShaderStorageElementType } from "../src/shader-graph.js";

// Type: component count, component array and storage alignment in 32-bit words,
// from three r187's NodeUtils.getLengthFromType, getTypedArrayFromType and
// getAlignmentFromType.
const r187 = {
  float: [1, Float32Array, 1],
  vec2: [2, Float32Array, 2],
  vec3: [3, Float32Array, 4],
  vec4: [4, Float32Array, 4],
  int: [1, Int32Array, 1],
  ivec2: [2, Int32Array, 2],
  ivec3: [3, Int32Array, 4],
  ivec4: [4, Int32Array, 4],
  uint: [1, Uint32Array, 1],
  uvec2: [2, Uint32Array, 2],
  uvec3: [3, Uint32Array, 4],
  uvec4: [4, Uint32Array, 4],
  mat2: [4, Float32Array, 2],
  mat3: [9, Float32Array, 4],
  mat4: [16, Float32Array, 4],
} as const satisfies Record<ShaderValueType, readonly unknown[]>;

it("matches r187 component types, logical widths and storage vector alignment", () => {
  for (const type of Object.keys(
    SHADER_VALUE_COMPONENTS,
  ) as ShaderValueType[]) {
    const width = SHADER_VALUE_COMPONENTS[type];
    const [length, Constructor, alignment] = r187[type];
    expect(width).toBe(length);
    expect(createShaderComponentArray(type, width)).toBeInstanceOf(Constructor);
    if (!isShaderStorageElementType(type)) continue;
    const buffer = new ShaderStorageBuffer(type, 2);
    expect(buffer.data).toBeInstanceOf(Constructor);
    expect(buffer.data.length).toBe(2 * width);
    expect(shaderStorageStride(type)).toBe(alignment);
    const values =
      Constructor === Float32Array
        ? [-1.25, 0.5]
        : Constructor === Int32Array
          ? [-2147483647, 2147483647]
          : [0x80000001, 0xffffffff];
    buffer.data.set(values);
    expect([...buffer.data.subarray(0, 2)]).toEqual(values);
  }
  expect(() =>
    createShaderComponentArray("other" as ShaderValueType, 1),
  ).toThrow(RangeError);
});
