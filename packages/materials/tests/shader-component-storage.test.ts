import { expect, it } from "vitest";
import { NodeUtils } from "three/webgpu";
import {
  createShaderComponentArray,
  ShaderStorageBuffer,
  shaderStorageStride,
  SHADER_VALUE_COMPONENTS,
  type ShaderValueType,
} from "../src/index.js";
import { isShaderStorageElementType } from "../src/shader-graph.js";

// The pinned r187 runtime exports this method ahead of its TypeScript declarations.
const upstream = NodeUtils as typeof NodeUtils & {
  getTypedArrayFromType(
    type: string,
  ): Float32ArrayConstructor | Int32ArrayConstructor | Uint32ArrayConstructor;
};

it("matches r187 component types, logical widths and storage vector alignment", () => {
  for (const type of Object.keys(
    SHADER_VALUE_COMPONENTS,
  ) as ShaderValueType[]) {
    const width = SHADER_VALUE_COMPONENTS[type];
    expect(width).toBe(upstream.getLengthFromType(type));
    const Constructor = upstream.getTypedArrayFromType(type);
    expect(createShaderComponentArray(type, width)).toBeInstanceOf(Constructor);
    if (!isShaderStorageElementType(type)) continue;
    const buffer = new ShaderStorageBuffer(type, 2);
    expect(buffer.data).toBeInstanceOf(Constructor);
    expect(buffer.data.length).toBe(2 * width);
    expect(shaderStorageStride(type)).toBe(upstream.getAlignmentFromType(type));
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
