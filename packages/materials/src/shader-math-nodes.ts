import type {
  ShaderExpression,
  ShaderGraphBuilder,
  ShaderOperand,
} from "./node-material-builder.js";
import type {
  ShaderBinaryOp,
  ShaderTernaryOp,
  ShaderUnaryOp,
  ShaderValueType,
} from "./shader-graph.js";

/** `three/tsl` `EPSILON` (`float(1e-6)`). */
export const TSL_SHADER_EPSILON = 1e-6;
/** `three/tsl` `INFINITY` (`float(1e6)`). */
export const TSL_SHADER_INFINITY = 1e6;
/** `three/tsl` `PI`. */
export const TSL_SHADER_PI = Math.PI;
/** `three/tsl` `HALF_PI`. */
export const TSL_SHADER_HALF_PI = Math.PI * 0.5;
/** `three/tsl` `PI2` (deprecated alias of `TWO_PI`). */
export const TSL_SHADER_PI2 = Math.PI * 2;
/** `three/tsl` `TWO_PI`. */
export const TSL_SHADER_TWO_PI = Math.PI * 2;

/** r187 `three/tsl` numeric constants addressable via `shaderTslConstant`. */
export type TslShaderConstantName =
  "EPSILON" | "INFINITY" | "PI" | "HALF_PI" | "PI2" | "TWO_PI";

const TSL_CONSTANTS: Record<TslShaderConstantName, number> = {
  EPSILON: TSL_SHADER_EPSILON,
  INFINITY: TSL_SHADER_INFINITY,
  PI: TSL_SHADER_PI,
  HALF_PI: TSL_SHADER_HALF_PI,
  PI2: TSL_SHADER_PI2,
  TWO_PI: TSL_SHADER_TWO_PI,
};

/** Builds the r187 `MathNode.js` numeric constant as a shader `float`. */
export function shaderTslConstant(
  builder: ShaderGraphBuilder,
  name: TslShaderConstantName,
): ShaderExpression {
  return builder.constant(TSL_CONSTANTS[name]);
}

const MATH_UNARY = /* @__PURE__ */ new Set([
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "abs",
  "sign",
  "floor",
  "ceil",
  "fract",
  "sqrt",
  "exp",
  "log",
  "normalize",
  "length",
  "countOneBits",
  "countLeadingZeros",
  "countTrailingZeros",
]);

const MATH_BINARY = /* @__PURE__ */ new Set([
  "dot",
  "cross",
  "distance",
  "pow",
  "min",
  "max",
  "step",
  "reflect",
  "mod",
]);

const MATH_TERNARY = /* @__PURE__ */ new Set([
  "mix",
  "clamp",
  "smoothstep",
  "refract",
]);

/** Mirrors a `MathNode` (`method`, `aNode`, optional `bNode` / `cNode`). */
export function shaderMathNode(
  builder: ShaderGraphBuilder,
  method: string,
  a: ShaderOperand,
  b?: ShaderOperand,
  c?: ShaderOperand,
): ShaderExpression {
  const left = builder.expression(a);
  if (MATH_UNARY.has(method)) {
    if (method === "sin") return left.sin();
    if (method === "cos") return left.cos();
    if (method === "countOneBits") return left.countOneBits();
    if (method === "countLeadingZeros") return left.countLeadingZeros();
    if (method === "countTrailingZeros") return left.countTrailingZeros();
    return builder.unary(method as ShaderUnaryOp, left);
  }
  if (MATH_BINARY.has(method) && b !== undefined) {
    const right = builder.expression(b);
    if (method === "dot") return left.dot(right);
    if (method === "cross") return left.cross(right);
    if (method === "distance") return left.distance(right);
    if (method === "pow") return left.pow(right);
    if (method === "min") return left.min(right);
    if (method === "max") return left.max(right);
    // r187 `MathNode.STEP` emits GLSL `step(edge, x)` with `aNode` as the edge.
    if (method === "step") return left.step(right);
    if (method === "reflect") return left.reflect(right);
    if (method === "mod") return left.mod(right);
    return builder.binary(method as ShaderBinaryOp, left, right);
  }
  if (MATH_TERNARY.has(method) && b !== undefined && c !== undefined) {
    const mid = builder.expression(b),
      tail = builder.expression(c);
    if (method === "mix") return left.mix(mid, tail);
    return builder.ternary(method as ShaderTernaryOp, left, mid, tail);
  }
  throw new RangeError(`shaderMathNode: unsupported method ${method}`);
}

const OPERATOR_OPS: Record<string, ShaderBinaryOp> = {
  "+": "add",
  "-": "subtract",
  "*": "multiply",
  "/": "divide",
  "%": "mod",
  "==": "==",
  "!=": "!=",
  "<": "<",
  "<=": "<=",
  ">": ">",
  ">=": ">=",
  "&": "bitAnd",
  "|": "bitOr",
  "^": "bitXor",
  "<<": "shiftLeft",
  ">>": "shiftRight",
};

/** Mirrors an `OperatorNode` binary or comparison opcode. */
export function shaderOperatorNode(
  builder: ShaderGraphBuilder,
  op: string,
  a: ShaderOperand,
  b: ShaderOperand,
): ShaderExpression {
  const mapped = OPERATOR_OPS[op];
  if (!Object.hasOwn(OPERATOR_OPS, op))
    throw new RangeError(`shaderOperatorNode: unknown op ${op}`);
  return builder.binary(mapped, builder.expression(a), b);
}

/** Mirrors a `ConditionalNode` (`cond`, `if`, `else`). */
export function shaderConditionalNode(
  builder: ShaderGraphBuilder,
  condition: ShaderOperand,
  whenTrue: ShaderOperand,
  whenFalse: ShaderOperand,
): ShaderExpression {
  return builder.expression(condition).choose(whenTrue, whenFalse);
}

/** Mirrors a `BitcastNode` (`valueNode`, `conversionType`). */
export function shaderBitcastNode(
  builder: ShaderGraphBuilder,
  value: ShaderOperand,
  conversionType: string,
): ShaderExpression {
  return builder.bitcast(value, conversionType as ShaderValueType);
}

/** Mirrors a `BitcountNode` (`method`, `aNode`). */
export function shaderBitcountNode(
  builder: ShaderGraphBuilder,
  method: "countOneBits" | "countLeadingZeros" | "countTrailingZeros",
  value: ShaderOperand,
): ShaderExpression {
  return shaderMathNode(builder, method, value);
}

const PACK_FLOAT_OPS = {
  float16: "packHalf2x16",
  snorm: "packSnorm2x16",
  unorm: "packUnorm2x16",
} as const;

function validatePacking(encoding: string, layout: string): void {
  if (
    !Object.hasOwn(PACK_FLOAT_OPS, encoding) ||
    (layout !== "2x16" && layout !== "4x8") ||
    (encoding === "float16" && layout === "4x8")
  )
    throw new RangeError(
      `Unsupported floating-point packing: ${encoding} ${layout}.`,
    );
}

/** Mirrors a `PackFloatNode` (`encoding`, `vectorNode`, optional `layout`). */
export function shaderPackFloatNode(
  builder: ShaderGraphBuilder,
  encoding: keyof typeof PACK_FLOAT_OPS,
  vector: ShaderOperand,
  layout: "2x16" | "4x8" = "2x16",
): ShaderExpression {
  validatePacking(encoding, layout);
  if (layout === "4x8") {
    const op = encoding === "snorm" ? "packSnorm4x8" : "packUnorm4x8";
    return builder.packed(op, vector);
  }
  return builder.packed(PACK_FLOAT_OPS[encoding], vector);
}

const UNPACK_FLOAT_OPS = {
  float16: "unpackHalf2x16",
  snorm: "unpackSnorm2x16",
  unorm: "unpackUnorm2x16",
} as const;

/** Mirrors an `UnpackFloatNode` (`encoding`, `uintNode`, optional `layout`). */
export function shaderUnpackFloatNode(
  builder: ShaderGraphBuilder,
  encoding: keyof typeof UNPACK_FLOAT_OPS,
  word: ShaderOperand,
  layout: "2x16" | "4x8" = "2x16",
): ShaderExpression {
  validatePacking(encoding, layout);
  if (layout === "4x8") {
    const op = encoding === "snorm" ? "unpackSnorm4x8" : "unpackUnorm4x8";
    return builder.packed(op, word);
  }
  return builder.packed(UNPACK_FLOAT_OPS[encoding], word);
}

const PACKED_4X8_OPS = {
  dot4I8Packed: "dot4I8Packed",
  dot4U8Packed: "dot4U8Packed",
  pack4xI8: "pack4xI8",
  pack4xU8: "pack4xU8",
  pack4xI8Clamp: "pack4xI8Clamp",
  pack4xU8Clamp: "pack4xU8Clamp",
  unpack4xI8: "unpack4xI8",
  unpack4xU8: "unpack4xU8",
} as const;

/** Mirrors a `Packed4x8IntegerNode` (`method`, `aNode`, optional `bNode`). */
export function shaderPacked4x8IntegerNode(
  builder: ShaderGraphBuilder,
  method: keyof typeof PACKED_4X8_OPS,
  a: ShaderOperand,
  b?: ShaderOperand,
): ShaderExpression {
  if (!Object.hasOwn(PACKED_4X8_OPS, method))
    throw new RangeError(`Unknown packed integer operation ${method}.`);
  const op = PACKED_4X8_OPS[method];
  return b === undefined ? builder.packed(op, a) : builder.packed(op, a, b);
}
