import { shaderGetConstNodeType } from "@fourjs/materials";
import { Color, type ColorRepresentation } from "./basic.js";
import { IntType, UnsignedIntType } from "./constants.js";

/** RGB working color extended with an alpha channel for TSL and WebGPU pipelines. */
export class Color4 extends Color {
  readonly isColor4 = true;
  a = 1;

  constructor(value?: ColorRepresentation);
  constructor(r: number, g: number, b: number, a?: number);
  constructor(r?: ColorRepresentation, g?: number, b?: number, a = 1) {
    super();
    if (r instanceof Color4) {
      this.copy(r);
    } else if (typeof r === "number" && g !== undefined && b !== undefined) {
      this.setRGBA(r, g, b, a);
    } else if (r !== undefined) {
      this.set(r);
    }
  }

  override set(value: ColorRepresentation): this;
  override set(r: number, g: number, b: number, a?: number): this;
  override set(
    value: ColorRepresentation,
    g?: number,
    b?: number,
    a?: number,
  ): this {
    if (value instanceof Color4) return this.copy(value);
    if (typeof value === "number" && g !== undefined && b !== undefined) {
      return this.setRGBA(value, g, b, a ?? this.a);
    }
    super.set(value);
    if (a !== undefined) this.setAlpha(a);
    return this;
  }

  setAlpha(a: number): this {
    if (!Number.isFinite(a))
      throw new RangeError("Expected a finite alpha component.");
    this.a = a;
    return this;
  }

  setRGBA(r: number, g: number, b: number, a: number, space?: string): this {
    this.setRGB(r, g, b, space);
    return this.setAlpha(a);
  }

  override copy(source: Color): this {
    super.copy(source);
    this.a = source instanceof Color4 ? source.a : 1;
    return this;
  }

  override clone(): Color4 {
    return new Color4(this.r, this.g, this.b, this.a);
  }
}

/** Deterministic 32-bit FNV-1a string hash matching r187 NodeUtils.hashString contract. */
export function hashString(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic 32-bit numeric array hash. */
export function hashArray(array: readonly number[]): number {
  let hash = 2166136261;
  for (let i = 0; i < array.length; i++) {
    const v = array[i] | 0;
    hash ^= v & 0xff;
    hash = Math.imul(hash, 16777619);
    hash ^= (v >>> 8) & 0xff;
    hash = Math.imul(hash, 16777619);
    hash ^= (v >>> 16) & 0xff;
    hash = Math.imul(hash, 16777619);
    hash ^= (v >>> 24) & 0xff;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Map a component length and element type to its TSL vector/matrix type name. */
export function getTypeFromLength(
  length: number,
  componentType: "float" | "int" | "uint" | "bool" = "float",
): string {
  if (length === 1) return componentType;
  if (length >= 2 && length <= 4) {
    const prefix =
      componentType === "float"
        ? ""
        : componentType === "int"
          ? "i"
          : componentType === "uint"
            ? "u"
            : "b";
    return `${prefix}vec${length}`;
  }
  if (length === 9) return "mat3";
  if (length === 16) return "mat4";
  throw new RangeError(`Unsupported TSL type length: ${length}.`);
}

/** Infer the TSL constant node type name for a JS scalar, vector, matrix, or color value. */
export function getConstNodeType(value: unknown): string | null {
  if (typeof value === "number") return "float";
  if (typeof value === "boolean") return "bool";
  if (value instanceof Color4) return "vec4";
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (record.isColor === true) return "color";
    if (record.isVector2 === true) return "vec2";
    if (record.isVector3 === true) return "vec3";
    if (record.isVector4 === true) return "vec4";
    if (record.isMatrix2 === true) return "mat2";
    if (record.isMatrix3 === true) return "mat3";
    if (record.isMatrix4 === true) return "mat4";
  }
  return shaderGetConstNodeType(value);
}

/** Map a Three texture data type constant to its sampled TSL scalar element type. */
export function getTextureType(type: number): "float" | "int" | "uint" {
  if (type === IntType) return "int";
  if (type === UnsignedIntType) return "uint";
  return "float";
}

/** Validate and normalize a texture UV channel index. */
export function getTextureIndex(index = 0): number {
  if (!Number.isInteger(index) || index < 0)
    throw new RangeError("Expected a nonnegative integer texture index.");
  return index;
}

/** Check whether a TSL Fn argument should be treated as a positional parameter array. */
export function isArrayAsParameter(value: unknown): boolean {
  return Array.isArray(value);
}

/** r187 NodeUtils namespace object aggregating node hashing and type-inference helpers. */
export const NodeUtils = /* @__PURE__ */ Object.freeze({
  hashString,
  hashArray,
  getTypeFromLength,
  getConstNodeType,
  getTextureType,
  getTextureIndex,
  isArrayAsParameter,
});
