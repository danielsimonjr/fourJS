import { expect, it } from "vitest";
import {
  shaderIntegerLiteral,
  shaderPackingExpression,
  type ShaderPackedOp,
} from "../src/index.js";

it("emits exact minimum signed and highest unsigned integer literals in both languages", () => {
  for (const wgsl of [false, true]) {
    expect(shaderIntegerLiteral("int", [-2147483648], wgsl)).toContain(
      "2147483648u",
    );
    expect(shaderIntegerLiteral("ivec4", [-1, 0, 1, 2], wgsl)).toContain(
      wgsl ? "vec4i(-1i" : "ivec4(-1",
    );
    expect(
      shaderIntegerLiteral("uvec4", [0, 1, 2, 4294967295], wgsl),
    ).toContain("4294967295u");
  }
});
it("lowers every packed integer lane and normalized float layout without optional driver features", () => {
  const operators: ShaderPackedOp[] = [
    "toInt",
    "toUint",
    "toIvec2",
    "toUvec2",
    "toIvec3",
    "toUvec3",
    "ivec2ToFloat",
    "uvec2ToFloat",
    "ivec3ToFloat",
    "uvec3ToFloat",
    "toIvec4",
    "toUvec4",
    "ivec4ToFloat",
    "uvec4ToFloat",
    "uintToFloat",
    "intToFloat",
    "pack4xI8",
    "pack4xU8",
    "pack4xI8Clamp",
    "pack4xU8Clamp",
    "unpack4xI8",
    "unpack4xU8",
    "dot4I8Packed",
    "dot4U8Packed",
    "packSnorm4x8",
    "packUnorm4x8",
    "unpackSnorm4x8",
    "unpackUnorm4x8",
  ];
  for (const wgsl of [false, true]) {
    for (const op of operators)
      expect(shaderPackingExpression(op, "a", wgsl, "b")).toContain("a");
    expect(shaderPackingExpression("dot4I8Packed", "a", wgsl, "b")).toContain(
      "b",
    );
    expect(shaderPackingExpression("sin", "a", wgsl)).toBeUndefined();
  }
  expect(shaderPackingExpression("packHalf2x16", "v", true)).toBe(
    "pack2x16float(v)",
  );
});
