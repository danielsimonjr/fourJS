import type {
  ShaderBinaryOp,
  ShaderIntegerType,
  ShaderInterpolation,
  ShaderUnaryOp,
} from "@fourjs/materials";

const wgslMethods = {
  packHalf2x16: "pack2x16float",
  unpackHalf2x16: "unpack2x16float",
  packSnorm2x16: "pack2x16snorm",
  unpackSnorm2x16: "unpack2x16snorm",
  packUnorm2x16: "pack2x16unorm",
  unpackUnorm2x16: "unpack2x16unorm",
  packSnorm4x8: "pack4x8snorm",
  unpackSnorm4x8: "unpack4x8snorm",
  packUnorm4x8: "pack4x8unorm",
  unpackUnorm4x8: "unpack4x8unorm",
} as const;

/** Emits a validated integer constant without passing its bits through floating point. */
export function shaderIntegerLiteral(
  type: ShaderIntegerType,
  values: readonly number[],
  wgsl: boolean,
): string {
  const signed = type.startsWith("i");
  const lanes = values.map((v) =>
    signed
      ? v === -2147483648
        ? wgsl
          ? "bitcast<i32>(2147483648u)"
          : "int(2147483648u)"
        : String(v) + (wgsl ? "i" : "")
      : String(v) + "u",
  );
  return lanes.length === 1
    ? lanes[0]
    : (wgsl ? type.slice(1) + type[0] : type) + "(" + lanes.join(", ") + ")";
}

/** Emits portable integer packing, including WebGL2 and WGSL devices without packed-dot acceleration. */
export function shaderPackingExpression(
  op: ShaderUnaryOp | ShaderBinaryOp,
  a: string,
  wgsl: boolean,
  b?: string,
): string | undefined {
  const signed = wgsl ? "i32" : "int",
    unsigned = wgsl ? "u32" : "uint",
    floats = wgsl ? "vec4f" : "vec4",
    ints = wgsl ? "vec4i" : "ivec4",
    uints = wgsl ? "vec4u" : "uvec4";
  const byte = (word: string, lane: number, sign: boolean) =>
    sign
      ? `(${signed}(${word} << ${24 - lane * 8}u) >> 24u)`
      : `((${word} >> ${lane * 8}u) & 255u)`;
  const unpack = (sign: boolean) =>
    (sign ? ints : uints) +
    "(" +
    [0, 1, 2, 3].map((i) => byte(a, i, sign)).join(", ") +
    ")";
  const pack = (v: string) =>
    "(" +
    ["x", "y", "z", "w"]
      .map((lane, i) => `((${unsigned}((${v}).${lane}) & 255u) << ${i * 8}u)`)
      .join(" | ") +
    ")";
  if (wgsl && Object.hasOwn(wgslMethods, op))
    return wgslMethods[op as keyof typeof wgslMethods] + "(" + a + ")";
  switch (op) {
    case "toInt":
      return signed + "(" + a + ")";
    case "toUint":
      return unsigned + "(" + a + ")";
    case "toIvec2":
    case "toUvec2":
    case "toIvec3":
    case "toUvec3": {
      const type = op.slice(2).toLowerCase();
      return (wgsl ? type.slice(1) + type[0] : type) + "(" + a + ")";
    }
    case "toIvec4":
      return ints + "(" + a + ")";
    case "toUvec4":
      return uints + "(" + a + ")";
    case "ivec2ToFloat":
    case "uvec2ToFloat":
    case "ivec3ToFloat":
    case "uvec3ToFloat":
      return op.slice(1, 5) + (wgsl ? "f(" : "(") + a + ")";
    case "ivec4ToFloat":
    case "uvec4ToFloat":
      return floats + "(" + a + ")";
    case "uintToFloat":
    case "intToFloat":
      return (wgsl ? "f32" : "float") + "(" + a + ")";
    case "pack4xI8":
    case "pack4xU8":
      return pack(a);
    case "pack4xI8Clamp":
      return pack(`clamp(${a}, ${ints}(-128), ${ints}(127))`);
    case "pack4xU8Clamp":
      return pack(`clamp(${a}, ${uints}(0u), ${uints}(255u))`);
    case "unpack4xI8":
      return unpack(true);
    case "unpack4xU8":
      return unpack(false);
    case "dot4I8Packed":
    case "dot4U8Packed": {
      const sign = op === "dot4I8Packed";
      return (
        "(" +
        [0, 1, 2, 3]
          .map((i) => byte(a, i, sign) + " * " + byte(b!, i, sign))
          .join(" + ") +
        ")"
      );
    }
    case "packSnorm4x8":
      return pack(`ivec4(round(clamp(${a}, -1.0, 1.0) * 127.0))`);
    case "packUnorm4x8":
      return pack(`uvec4(round(clamp(${a}, 0.0, 1.0) * 255.0))`);
    case "unpackSnorm4x8":
      return `max(vec4(${unpack(true)}) / 127.0, -1.0)`;
    case "unpackUnorm4x8":
      return `(vec4(${unpack(false)}) / 255.0)`;
    default:
      return undefined;
  }
}

/** Distinct names for stage crossings that share a vertex result but use different sampling. */
export function shaderVaryingName(
  source: number,
  mode: ShaderInterpolation | undefined,
): string {
  const base = "v_value" + source;
  return mode === "flat"
    ? base + "_flat"
    : mode === "centroid"
      ? base + "_centroid"
      : base;
}
