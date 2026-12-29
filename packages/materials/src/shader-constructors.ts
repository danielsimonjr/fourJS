/**
 * TSL `nodes/tsl` constructor and conversion helpers (r187 §60 / three@0.187.0).
 * Mirrors {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/tsl/TSLBase.js}
 * `ConvertType`, `convert`, `element`, `split`, and `defined`.
 */
import { Matrix3, Matrix4 } from "@fourjs/math";
import {
  ShaderExpression,
  type ShaderGraphBuilder,
  type ShaderOperand,
} from "./node-material-builder.js";
import {
  SHADER_VALUE_COMPONENTS,
  isShaderIntegerType,
  type ShaderIntegerType,
  type ShaderValueType,
} from "./shader-graph.js";

const IDENTITY_MAT3 = /* @__PURE__ */ Object.freeze(
  /* @__PURE__ */ new Matrix3(),
);
const IDENTITY_MAT4 = /* @__PURE__ */ Object.freeze(
  /* @__PURE__ */ new Matrix4(),
);

/** Width-preserving conversions used by {@link shaderConvert}. */
const INTEGER_TO_FLOAT: Partial<Record<ShaderIntegerType, ShaderValueType>> = {
  int: "float",
  uint: "float",
  ivec2: "vec2",
  uvec2: "vec2",
  ivec3: "vec3",
  uvec3: "vec3",
  ivec4: "vec4",
  uvec4: "vec4",
};

type FloatToIntegerPack =
  "toIvec2" | "toUvec2" | "toIvec3" | "toUvec3" | "toIvec4" | "toUvec4";

function floatToIntegerPack(
  from: ShaderValueType,
  target: ShaderValueType,
): FloatToIntegerPack | undefined {
  const unsigned = target.startsWith("u");
  switch (from) {
    case "vec2":
      return unsigned ? "toUvec2" : "toIvec2";
    case "vec3":
      return unsigned ? "toUvec3" : "toIvec3";
    case "vec4":
      return unsigned ? "toUvec4" : "toIvec4";
    default:
      return undefined;
  }
}

function shaderOperand(part: ShaderOperand | Matrix3 | Matrix4): ShaderOperand {
  if (part instanceof Matrix3 || part instanceof Matrix4)
    throw new TypeError("A matrix constructor column must be a vector.");
  return part;
}

function lanes(
  value: ShaderOperand,
  builder: ShaderGraphBuilder,
): ShaderOperand {
  if (typeof value === "boolean") return builder.constant(value);
  return value;
}

/** TSL `float(...)` — scalar from literals, expressions, or cached integers. */
export function shaderFloat(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  if (!parts.length) return builder.constant(0);
  if (parts.length === 1) {
    const part = lanes(parts[0], builder);
    if (!(part instanceof ShaderExpression))
      return builder.constant(Number(part));
    const type = builder.typeOf(part);
    if (type === "float") return part;
    if (type === "int" || type === "uint")
      return builder.packed(`${type}ToFloat`, part);
    return part;
  }
  throw new RangeError("float accepts at most one shader operand.");
}

/** TSL `int(...)` — signed 32-bit scalar or vector literal. */
export function shaderInt(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  if (!parts.length) return builder.integer("int", 0);
  if (parts.length === 1 && typeof parts[0] === "number")
    return builder.integer("int", parts[0]);
  const width = parts.length;
  if (width === 2 || width === 3 || width === 4)
    return builder.integer(
      `ivec${width}` as ShaderIntegerType,
      parts.map((part) => Number(part)),
    );
  return builder.integer("int", Number(parts[0]));
}

/** TSL `uint(...)` — unsigned 32-bit scalar or vector literal. */
export function shaderUint(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  if (!parts.length) return builder.integer("uint", 0);
  if (parts.length === 1 && typeof parts[0] === "number")
    return builder.integer("uint", parts[0]);
  const width = parts.length;
  if (width === 2 || width === 3 || width === 4)
    return builder.integer(
      `uvec${width}` as ShaderIntegerType,
      parts.map((part) => Number(part)),
    );
  return builder.integer("uint", Number(parts[0]));
}

/** TSL `bool(...)` — numeric zero/one predicate or scalar literal. */
export function shaderBool(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  if (!parts.length) return builder.constant(false);
  const part = lanes(parts[0], builder);
  if (part instanceof ShaderExpression) {
    const type = builder.typeOf(part);
    if (type === "float") return part.compare("!=", 0);
    return part;
  }
  return builder.constant(Boolean(part));
}

/** TSL `color(...)` — vec3 literal or conversion from a matching expression. */
export function shaderColor(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  if (!parts.length) return builder.vec3(0, 0, 0);
  if (parts.length === 1) {
    const part = builder.expression(parts[0]);
    const type = builder.typeOf(part);
    if (type === "vec3" || type === "vec4")
      return type === "vec3" ? part : part.swizzle("xyz");
    if (type === "float") return builder.vec3(part, part, part);
  }
  return builder.vec3(...parts);
}

/** TSL `vec2` / `ivec2` / `uvec2` / `bvec2` constructors. */
export function shaderVec2(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  return builder.vec2(...parts.map((part) => lanes(part, builder)));
}

/** TSL `ivec2` constructor. */
export function shaderIvec2(
  builder: ShaderGraphBuilder,
  ...parts: readonly number[]
): ShaderExpression {
  if (!parts.length) return builder.integer("ivec2", [0, 0]);
  if (parts.length === 1) return builder.integer("ivec2", [parts[0], parts[0]]);
  return builder.integer("ivec2", parts);
}

/** TSL `uvec2` constructor. */
export function shaderUvec2(
  builder: ShaderGraphBuilder,
  ...parts: readonly number[]
): ShaderExpression {
  if (!parts.length) return builder.integer("uvec2", [0, 0]);
  if (parts.length === 1) return builder.integer("uvec2", [parts[0], parts[0]]);
  return builder.integer("uvec2", parts);
}

/** TSL `bvec2` constructor. */
export function shaderBvec2(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  if (!parts.length) return shaderVec2(builder, 0, 0);
  if (parts.length === 1)
    return shaderVec2(
      builder,
      lanes(parts[0], builder),
      lanes(parts[0], builder),
    );
  return shaderVec2(builder, ...parts.map((part) => lanes(part, builder)));
}

/** TSL `vec3` / `ivec3` / `uvec3` / `bvec3` constructors. */
export function shaderVec3(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  return builder.vec3(...parts.map((part) => lanes(part, builder)));
}

/** TSL `ivec3` constructor. */
export function shaderIvec3(
  builder: ShaderGraphBuilder,
  ...parts: readonly number[]
): ShaderExpression {
  if (!parts.length) return builder.integer("ivec3", [0, 0, 0]);
  if (parts.length === 1)
    return builder.integer("ivec3", [parts[0], parts[0], parts[0]]);
  return builder.integer("ivec3", parts);
}

/** TSL `uvec3` constructor. */
export function shaderUvec3(
  builder: ShaderGraphBuilder,
  ...parts: readonly number[]
): ShaderExpression {
  if (!parts.length) return builder.integer("uvec3", [0, 0, 0]);
  if (parts.length === 1)
    return builder.integer("uvec3", [parts[0], parts[0], parts[0]]);
  return builder.integer("uvec3", parts);
}

/** TSL `bvec3` constructor. */
export function shaderBvec3(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  if (!parts.length) return shaderVec3(builder, 0, 0, 0);
  if (parts.length === 1)
    return shaderVec3(
      builder,
      lanes(parts[0], builder),
      lanes(parts[0], builder),
      lanes(parts[0], builder),
    );
  return shaderVec3(builder, ...parts.map((part) => lanes(part, builder)));
}

/** TSL `vec4` / `ivec4` / `uvec4` / `bvec4` constructors. */
export function shaderVec4(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  return builder.vec4(...parts.map((part) => lanes(part, builder)));
}

/** TSL `ivec4` constructor. */
export function shaderIvec4(
  builder: ShaderGraphBuilder,
  ...parts: readonly number[]
): ShaderExpression {
  if (!parts.length) return builder.integer("ivec4", [0, 0, 0, 0]);
  if (parts.length === 1)
    return builder.integer("ivec4", [parts[0], parts[0], parts[0], parts[0]]);
  return builder.integer("ivec4", parts);
}

/** TSL `uvec4` constructor. */
export function shaderUvec4(
  builder: ShaderGraphBuilder,
  ...parts: readonly number[]
): ShaderExpression {
  if (!parts.length) return builder.integer("uvec4", [0, 0, 0, 0]);
  if (parts.length === 1)
    return builder.integer("uvec4", [parts[0], parts[0], parts[0], parts[0]]);
  return builder.integer("uvec4", parts);
}

/** TSL `bvec4` constructor. */
export function shaderBvec4(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  if (!parts.length) return shaderVec4(builder, 0, 0, 0, 0);
  if (parts.length === 1)
    return shaderVec4(
      builder,
      lanes(parts[0], builder),
      lanes(parts[0], builder),
      lanes(parts[0], builder),
      lanes(parts[0], builder),
    );
  return shaderVec4(builder, ...parts.map((part) => lanes(part, builder)));
}

/** TSL `mat2(...)` — delegates to the builder’s column-major matrix constructor. */
export function shaderMat2(
  builder: ShaderGraphBuilder,
  ...parts: readonly ShaderOperand[]
): ShaderExpression {
  return builder.mat2(...parts);
}

/** TSL `mat3(...)` — identity, packed literals, columns or expressions. */
export function shaderMat3(
  builder: ShaderGraphBuilder,
  ...parts: readonly (ShaderOperand | Matrix3)[]
): ShaderExpression {
  if (!parts.length)
    return builder.constant(Array.from(IDENTITY_MAT3.elements), {
      type: "mat3",
    });
  if (parts.length === 1) {
    const value = parts[0];
    if (typeof value === "number")
      return builder.constant(
        value === 1
          ? Array.from(IDENTITY_MAT3.elements)
          : Array.from({ length: 9 }, (_, i) => (i % 4 === 0 ? value : 0)),
        { type: "mat3" },
      );
    if (Array.isArray(value)) return builder.constant(value, { type: "mat3" });
    if (value instanceof Matrix3)
      return builder.constant(Array.from(value.elements), { type: "mat3" });
    const type = builder.typeOf(builder.expression(value));
    if (type === "mat3") return builder.expression(value);
  }
  if (parts.length === 3)
    return builder.matrixFromColumns(
      ...parts.map((part) => builder.expression(shaderOperand(part))),
    );
  if (parts.length === 9)
    return builder.constant(parts as readonly number[], { type: "mat3" });
  throw new RangeError(
    "mat3 requires zero, one, three column, or nine scalar parts.",
  );
}

/** TSL `mat4(...)` — identity, packed literals, columns or expressions. */
export function shaderMat4(
  builder: ShaderGraphBuilder,
  ...parts: readonly (ShaderOperand | Matrix4)[]
): ShaderExpression {
  if (!parts.length)
    return builder.constant(Array.from(IDENTITY_MAT4.elements), {
      type: "mat4",
    });
  if (parts.length === 1) {
    const value = parts[0];
    if (typeof value === "number")
      return builder.constant(
        value === 1
          ? Array.from(IDENTITY_MAT4.elements)
          : Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? value : 0)),
        { type: "mat4" },
      );
    if (Array.isArray(value)) return builder.constant(value, { type: "mat4" });
    if (value instanceof Matrix4)
      return builder.constant(Array.from(value.elements), { type: "mat4" });
    const type = builder.typeOf(builder.expression(value));
    if (type === "mat4") return builder.expression(value);
  }
  if (parts.length === 4)
    return builder.matrixFromColumns(
      ...parts.map((part) => builder.expression(shaderOperand(part))),
    );
  if (parts.length === 16)
    return builder.constant(parts as readonly number[], { type: "mat4" });
  throw new RangeError(
    "mat4 requires zero, one, four column, or sixteen scalar parts.",
  );
}

/** Pick the last same-width target, or the first fallback, from a TSL `convert(node, "type|altType")` string. */
export function resolveConvertTarget(
  from: ShaderValueType,
  types: string,
): ShaderValueType {
  let selected: ShaderValueType | undefined;
  for (const item of types.split("|")) {
    const name = item === "color" ? "vec3" : item;
    if (!Object.hasOwn(SHADER_VALUE_COMPONENTS, name))
      throw new RangeError(`Unknown shader conversion type ${item}.`);
    const candidate = name as ShaderValueType;
    if (
      !selected ||
      SHADER_VALUE_COMPONENTS[candidate] === SHADER_VALUE_COMPONENTS[from]
    )
      selected = candidate;
  }
  if (!selected)
    throw new RangeError("A shader conversion target is required.");
  return selected;
}

/** TSL `convert(node, types)` with width preservation and packed integer lanes. */
export function shaderConvert(
  builder: ShaderGraphBuilder,
  source: ShaderOperand,
  types: string,
): ShaderExpression {
  const node = builder.expression(source);
  const from = builder.typeOf(node);
  const target = resolveConvertTarget(from, types);
  if (from === target) return node;
  if (isShaderIntegerType(from)) {
    const mapped = INTEGER_TO_FLOAT[from];
    if (mapped === target) return builder.packed(`${from}ToFloat`, node);
  }
  if (from === "float" && (target === "int" || target === "uint"))
    return builder.packed(target === "int" ? "toInt" : "toUint", node);
  if (from.startsWith("vec") && isShaderIntegerType(target)) {
    const op = floatToIntegerPack(from, target);
    if (op) return builder.packed(op, node);
  }
  if (from === "vec4" && target === "vec3") return node.swizzle("xyz");
  const width = SHADER_VALUE_COMPONENTS[from];
  if (width === SHADER_VALUE_COMPONENTS[target])
    return builder.bitcast(node, target);
  throw new RangeError(`shaderConvert cannot map ${from} to ${target}`);
}

/** TSL `element(buffer, index)` on a fixed expression table. */
export function shaderElement(
  builder: ShaderGraphBuilder,
  elements: readonly ShaderExpression[],
  index: ShaderOperand,
): ShaderExpression {
  return builder.arrayElement(elements, index);
}

/** TSL `split(node, channels)` — swizzle alias. */
export function shaderSplit(
  builder: ShaderGraphBuilder,
  source: ShaderOperand,
  channels: string,
): ShaderExpression {
  return builder.expression(source).swizzle(channels);
}

/**
 * TSL `defined(value)` for host-side checks and tests.
 * Constant shader nodes report defined when any lane is nonzero.
 */
export function shaderDefined(
  value: unknown,
  builder?: ShaderGraphBuilder,
): boolean {
  if (value instanceof ShaderExpression && builder) {
    const previous = builder.output.color;
    try {
      builder.own(value);
      builder.output.color ??= builder.constant([0, 0, 0, 1]);
      const node = builder.graph().nodes[value.nodeId];
      if (node?.kind === "constant")
        return node.value.some((lane) => lane !== 0);
      return true;
    } finally {
      builder.output.color = previous;
    }
  }
  if (
    value &&
    typeof value === "object" &&
    "isNode" in value &&
    (value as { isNode?: boolean }).isNode
  )
    return true;
  return Boolean(value);
}
