import {
  Matrix2,
  Matrix3,
  Matrix4,
  Vector2,
  Vector3,
  Vector4,
} from "@fourjs/math";
import type { ShaderFloatType } from "@fourjs/materials";
import { Color } from "./basic.js";
/** Floating-point uniforms supported by the native typed transport. */
export type UniformInput =
  number | Vector2 | Vector3 | Vector4 | Matrix2 | Matrix3 | Matrix4 | Color;

/** Match a CPU value to a native shader declaration. */
export function uniformType(value: UniformInput): ShaderFloatType {
  if (typeof value === "number") return "float";
  if (value instanceof Vector2) return "vec2";
  if (value instanceof Vector3 || value instanceof Color) return "vec3";
  if (value instanceof Vector4) return "vec4";
  if (value instanceof Matrix2) return "mat2";
  if (value instanceof Matrix3) return "mat3";
  if (value instanceof Matrix4) return "mat4";
  throw new TypeError("Expected a numeric, vector, matrix or color uniform.");
}

/** Read the elements used by the typed transport. */
export function uniformComponents(value: UniformInput) {
  return typeof value === "number"
    ? value
    : "elements" in value
      ? value.elements
      : value.toArray();
}
