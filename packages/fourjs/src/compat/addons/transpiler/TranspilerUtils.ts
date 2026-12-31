const PRIMITIVE_TYPES = new Set(["float", "int", "uint", "bool"]);

const BUILTIN_TYPES = new Set([
  "void",
  "bool",
  "int",
  "uint",
  "float",
  "double",
  "vec2",
  "vec3",
  "vec4",
  "ivec2",
  "ivec3",
  "ivec4",
  "uvec2",
  "uvec3",
  "uvec4",
  "bvec2",
  "bvec3",
  "bvec4",
  "dvec2",
  "dvec3",
  "dvec4",
  "mat2",
  "mat3",
  "mat4",
  "mat2x2",
  "mat2x3",
  "mat2x4",
  "mat3x2",
  "mat3x3",
  "mat3x4",
  "mat4x2",
  "mat4x3",
  "mat4x4",
  "sampler2D",
  "sampler3D",
  "samplerCube",
  "sampler2DArray",
  "sampler2DShadow",
  "samplerCubeShadow",
  "isampler2D",
  "usampler2D",
]);

/** Returns true when `type` is a scalar GLSL primitive (`float`, `int`, `uint`, `bool`). */
export function isPrimitive(type: string | null | undefined): boolean {
  return typeof type === "string" && PRIMITIVE_TYPES.has(type);
}

/** Returns true when `type` is a standard GLSL scalar, vector, matrix, or sampler type. */
export function isBuiltinType(type: string | null | undefined): boolean {
  return typeof type === "string" && BUILTIN_TYPES.has(type);
}

/** Converts integer or boolean scalar/vector GLSL type names to their float counterpart. */
export function toFloatType(type: string): string {
  if (type === "int" || type === "uint" || type === "bool") return "float";
  if (/^[iub](vec[234])$/.test(type)) return type.slice(1);
  return type;
}

/** Returns true when an AST node represents a value-producing expression. */
export function isExpression(node: unknown): boolean {
  if (typeof node !== "object" || node === null) return false;
  const tagged = node as {
    isNumber?: boolean;
    isString?: boolean;
    isAccessor?: boolean;
    isAccessorElements?: boolean;
    isUnary?: boolean;
    isOperator?: boolean;
    isTernary?: boolean;
    isFunctionCall?: boolean;
    isExpression?: boolean;
  };
  return Boolean(
    tagged.isNumber ||
    tagged.isString ||
    tagged.isAccessor ||
    tagged.isAccessorElements ||
    tagged.isUnary ||
    tagged.isOperator ||
    tagged.isTernary ||
    tagged.isFunctionCall ||
    tagged.isExpression,
  );
}
