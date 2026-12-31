// Typed TSL values use exact 32-bit integer graph edges. Predicates are
// numeric zero or one, so the existing logical and selection nodes apply.
import {
  isShaderIntegerType,
  SHADER_VALUE_COMPONENTS,
  shaderConvertNode,
  type ShaderGraphBuilder,
  type ShaderExpression,
  type ShaderPackedOp,
} from "@fourjs/materials";
import {
  int,
  node,
  snapshot,
  uint,
  type TslInput,
  type TslNode,
} from "./tsl-core.js";

type Width = 2 | 3 | 4;
type Scalar = "float" | "int" | "uint";
type Vector = `${"" | "i" | "u"}vec${Width}`;

/** Convert a numeric expression into a zero or one predicate. */
export function bool(value: TslInput = false): TslNode {
  return node(snapshot(value)).toBool();
}

function predicateVector(width: Width) {
  const type = `vec${width}` as const;
  return (...parts: TslInput[]): TslNode => {
    const reads = (parts.length ? parts : [false]).map(snapshot);
    return node((b) => {
      const value =
        reads.length === 1
          ? shaderConvertNode(b, reads[0](b), type)
          : b[type](
              ...reads.map((read) => {
                const x = read(b);
                const from = b.typeOf(x);
                return isShaderIntegerType(from)
                  ? b.packed(`${from}ToFloat`, x)
                  : x;
              }),
            );
      return value.compareComponents("!=", 0);
    });
  };
}

// Native compose nodes accept floating-point lanes. To retain every bit of
// integer inputs (including 0xffffffff), broadcast scalar words into disjoint
// masks and combine those vectors without going through a float.
function joinWords(
  b: ShaderGraphBuilder,
  parts: ShaderExpression[],
  sign: "i" | "u",
  width: Width,
): ShaderExpression {
  const type = `${sign}vec${width}` as const;
  const scalar = sign === "u" ? "uint" : "int";
  const all = sign === "u" ? 0xffffffff : -1;
  const lanes: ShaderExpression[] = [];
  for (const part of parts) {
    const from = b.typeOf(part);
    if (from.startsWith("mat"))
      throw new RangeError(`${type} needs scalars or vectors.`);
    const size = SHADER_VALUE_COMPONENTS[from];
    if (parts.length === 1) {
      if (!isShaderIntegerType(from))
        return shaderConvertNode(
          b,
          shaderConvertNode(b, part, `vec${width}`),
          type,
        );
      if (size >= width) {
        const x = size === width ? part : part.swizzle("xyz".slice(0, width));
        return from.startsWith(sign) ? x : b.bitcast(x, type);
      }
    }
    for (let i = 0; i < size; ++i) {
      const x = size === 1 ? part : part.swizzle("xyzw"[i]);
      lanes.push(shaderConvertNode(b, x, scalar));
    }
  }
  if (lanes.length === 1)
    return b.integer(type, Array(width).fill(0)).bitOr(lanes[0]);
  if (parts.length === 1)
    while (lanes.length < width)
      lanes.push(b.integer(scalar, Number(lanes.length === 3)));
  if (lanes.length !== width)
    throw new RangeError(`${type} requires ${width} lanes.`);
  return lanes
    .map((x, i) => {
      const mask = Array<number>(width).fill(0);
      mask[i] = all;
      return b.integer(type, mask).bitAnd(x);
    })
    .reduce((a, c) => a.bitOr(c));
}

function integerVector(sign: "i" | "u", width: Width) {
  const type = `${sign}vec${width}` as const;
  return (...parts: TslInput[]): TslNode => {
    if (parts.length > width)
      throw new RangeError(`Too many lanes for ${type}.`);
    if (parts.every((x) => typeof x === "number" || typeof x === "boolean")) {
      const literals = Array.from({ length: width }, (_, i) => {
        const x = Number(parts.length === 1 ? parts[0] : (parts[i] ?? 0));
        return sign === "u" ? x >>> 0 : Math.trunc(x);
      });
      return node((b) => b.integer(type, literals));
    }
    const literal = sign === "u" ? uint : int;
    const reads = parts.map((x) =>
      snapshot(typeof x === "number" ? literal(x) : x),
    );
    return node((b) =>
      joinWords(
        b,
        reads.map((read) => read(b)),
        sign,
        width,
      ),
    );
  };
}

export const bvec2 = /* @__PURE__ */ predicateVector(2);
export const bvec3 = /* @__PURE__ */ predicateVector(3);
export const bvec4 = /* @__PURE__ */ predicateVector(4);
export const ivec2 = /* @__PURE__ */ integerVector("i", 2);
export const ivec3 = /* @__PURE__ */ integerVector("i", 3);
export const ivec4 = /* @__PURE__ */ integerVector("i", 4);
export const uvec2 = /* @__PURE__ */ integerVector("u", 2);
export const uvec3 = /* @__PURE__ */ integerVector("u", 3);
export const uvec4 = /* @__PURE__ */ integerVector("u", 4);

/** Reinterpret each 32-bit lane. A scalar target keeps the input width. */
export function bitcast(value: TslInput, type: Scalar | Vector): TslNode {
  const read = snapshot(value);
  return node((b) => {
    const x = read(b);
    const width = SHADER_VALUE_COMPONENTS[b.typeOf(x)];
    if (
      (type === "int" || type === "uint" || type === "float") &&
      (width === 2 || width === 3 || width === 4)
    ) {
      const prefix = type === "int" ? "i" : type === "uint" ? "u" : "";
      return b.bitcast(x, `${prefix}vec${width}`);
    }
    return b.bitcast(x, type);
  });
}

/** Keep literal words exact before building a deferred integer operation. */
function word(value: TslInput): TslInput {
  return typeof value === "number" ? uint(value) : value;
}

export const floatBitsToInt = (x: TslInput): TslNode => bitcast(x, "int");
export const floatBitsToUint = (x: TslInput): TslNode => bitcast(x, "uint");
export const intBitsToFloat = (x: TslInput): TslNode =>
  bitcast(typeof x === "number" ? int(x) : x, "float");
export const uintBitsToFloat = (x: TslInput): TslNode =>
  bitcast(word(x), "float");

function bitCount(
  op: "countLeadingZeros" | "countTrailingZeros" | "countOneBits",
) {
  return (x: TslInput): TslNode => {
    const read = snapshot(word(x));
    return node((b) => read(b)[op]());
  };
}

export const countLeadingZeros = /* @__PURE__ */ bitCount("countLeadingZeros");
export const countTrailingZeros =
  /* @__PURE__ */ bitCount("countTrailingZeros");
export const countOneBits = /* @__PURE__ */ bitCount("countOneBits");

/** PCG hash of an unsigned word, scaled to the unit interval. */
export function hash(seed: TslInput): TslNode {
  const read = snapshot(uint(seed));
  return node((b) => read(b).hash());
}

function packed(op: Extract<ShaderPackedOp, `${"pack" | "unpack"}${string}`>) {
  return (x: TslInput): TslNode => {
    const read = snapshot(op.startsWith("unpack") ? word(x) : x);
    return node((b) => b.packed(op, read(b)));
  };
}

function packedDot(op: "dot4I8Packed" | "dot4U8Packed") {
  return (x: TslInput, y: TslInput): TslNode => {
    const a = snapshot(word(x)),
      c = snapshot(word(y));
    return node((b) => b.packed(op, a(b), c(b)));
  };
}

export const pack4xI8 = /* @__PURE__ */ packed("pack4xI8");
export const pack4xU8 = /* @__PURE__ */ packed("pack4xU8");
export const pack4xI8Clamp = /* @__PURE__ */ packed("pack4xI8Clamp");
export const pack4xU8Clamp = /* @__PURE__ */ packed("pack4xU8Clamp");
export const unpack4xI8 = /* @__PURE__ */ packed("unpack4xI8");
export const unpack4xU8 = /* @__PURE__ */ packed("unpack4xU8");
export const dot4I8Packed = /* @__PURE__ */ packedDot("dot4I8Packed");
export const dot4U8Packed = /* @__PURE__ */ packedDot("dot4U8Packed");
export const packHalf2x16 = /* @__PURE__ */ packed("packHalf2x16");
export const unpackHalf2x16 = /* @__PURE__ */ packed("unpackHalf2x16");
export const packSnorm2x16 = /* @__PURE__ */ packed("packSnorm2x16");
export const packUnorm2x16 = /* @__PURE__ */ packed("packUnorm2x16");
export const packSnorm4x8 = /* @__PURE__ */ packed("packSnorm4x8");
export const packUnorm4x8 = /* @__PURE__ */ packed("packUnorm4x8");
export const unpackSnorm2x16 = /* @__PURE__ */ packed("unpackSnorm2x16");
export const unpackUnorm2x16 = /* @__PURE__ */ packed("unpackUnorm2x16");
export const unpackSnorm4x8 = /* @__PURE__ */ packed("unpackSnorm4x8");
export const unpackUnorm4x8 = /* @__PURE__ */ packed("unpackUnorm4x8");
