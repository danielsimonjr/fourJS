/**
 * TSL `nodes/utils` structural node classes (r187; three@0.187.0).
 * Mirrors {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/utils/}
 * `ArrayElementNode`, `ConvertNode`, `FlipNode`, `JoinNode`, `MemberNode`,
 * `SetNode`, `SplitNode`, and `StorageArrayElementNode`.
 */
import {
  ShaderExpression,
  type ShaderGraphBuilder,
  type ShaderOperand,
} from "./node-material-builder.js";
import { shaderConvert } from "./shader-constructors.js";
import {
  isShaderStorageElementType,
  SHADER_VALUE_COMPONENTS,
  type ShaderStorageElementType,
  type ShaderValueType,
} from "./shader-graph.js";
import { formatShaderFloat } from "./shader-function.js";
import { ShaderStructValue } from "./shader-struct.js";

/** Lane letters r187 `vectorComponents` orders by type width. */
const VECTOR_LANES = "xyzw";

function scalarOrVector(type: ShaderValueType, what: string): number {
  if (type === "mat2" || type === "mat3" || type === "mat4")
    throw new RangeError(`${what} needs a scalar or vector; got ${type}.`);
  return SHADER_VALUE_COMPONENTS[type];
}

/** TSL `ArrayElementNode` — reads a fixed table of like-typed values at a runtime index. */
export function shaderArrayElementNode(
  builder: ShaderGraphBuilder,
  elements: readonly ShaderExpression[],
  index: ShaderOperand,
): ShaderExpression {
  return builder.arrayElement(elements, index);
}

/** TSL `ConvertNode` — casts a node to a target type string such as `"vec3|color"`. */
export function shaderConvertNode(
  builder: ShaderGraphBuilder,
  source: ShaderOperand,
  convertTo: string,
): ShaderExpression {
  return shaderConvert(builder, source, convertTo);
}

/**
 * TSL `SplitNode` — component access (`"yzw"`); the default pattern is `"x"`.
 * A scalar source ignores the pattern, as r187 does for float and integer nodes.
 */
export function shaderSplitNode(
  builder: ShaderGraphBuilder,
  source: ShaderOperand,
  components = "x",
): ShaderExpression {
  const node = builder.expression(source);
  if (SHADER_VALUE_COMPONENTS[builder.typeOf(node)] === 1) return node;
  return node.swizzle(components);
}

/** TSL `FlipNode` — computes `1 - lane` for every component named in `components`. */
export function shaderFlipNode(
  builder: ShaderGraphBuilder,
  source: ShaderOperand,
  components: string,
): ShaderExpression {
  const node = builder.expression(source);
  const width = scalarOrVector(builder.typeOf(node), "shaderFlipNode source");
  if (
    !components.length ||
    Array.from(components).some((lane) => !VECTOR_LANES.includes(lane))
  )
    throw new RangeError("shaderFlipNode components must name xyzw lanes.");
  // r187 FlipNode.generate walks xyzw and advances through `components` only
  // when the next requested letter matches that lane, so `"zx"` flips z only.
  let componentIndex = 0;
  const lanes = Array.from({ length: width }, (_, i) => {
    const lane = width === 1 ? node : node.swizzle(VECTOR_LANES[i]);
    if (VECTOR_LANES[i] === components[componentIndex]) {
      componentIndex += 1;
      return lane.oneMinus();
    }
    return lane;
  });
  switch (width) {
    case 1:
      return lanes[0];
    case 2:
      return builder.vec2(...lanes);
    case 3:
      return builder.vec3(...lanes);
    default:
      return builder.vec4(...lanes);
  }
}

/**
 * TSL `JoinNode` — concatenates the lanes of `parts` in order. Without
 * `nodeType` the result is the vector (or scalar) of the total lane count;
 * r187 refuses a total that exceeds the requested type.
 */
export function shaderJoinNode(
  builder: ShaderGraphBuilder,
  parts: readonly ShaderOperand[],
  nodeType?: Extract<ShaderValueType, "float" | "vec2" | "vec3" | "vec4">,
): ShaderExpression {
  if (!parts.length)
    throw new RangeError("shaderJoinNode needs at least one part.");
  let width = 0;
  for (const part of parts) {
    const type = builder.typeOf(builder.expression(part));
    if (type === "mat2" || type === "mat3" || type === "mat4")
      throw new RangeError("shaderJoinNode parts must be scalars or vectors.");
    width += SHADER_VALUE_COMPONENTS[type];
  }
  if (nodeType !== undefined && SHADER_VALUE_COMPONENTS[nodeType] !== width)
    throw new RangeError(
      `shaderJoinNode parts total ${width} lanes; ${nodeType} holds ${String(SHADER_VALUE_COMPONENTS[nodeType])}.`,
    );
  const target = nodeType ?? (width === 1 ? "float" : `vec${width}`);
  switch (target) {
    case "float":
      return builder.expression(parts[0]);
    case "vec2":
      return builder.vec2(...parts);
    case "vec3":
      return builder.vec3(...parts);
    default:
      return builder.vec4(...parts);
  }
}

/** TSL `MemberNode` — reads a named field of a typed shader record. */
export function shaderMemberNode<F extends string>(
  value: ShaderStructValue<F>,
  name: F,
): ShaderExpression {
  return value.get(name);
}

/**
 * TSL `SetNode` — writes `target` into the contiguous source lanes named by
 * `components` and keeps the remaining source lanes. The target must supply
 * exactly one lane per named component, as r187 builds it at that width.
 */
export function shaderSetNode(
  builder: ShaderGraphBuilder,
  source: ShaderOperand,
  components: string,
  target: ShaderOperand,
): ShaderExpression {
  const node = builder.expression(source);
  const width = scalarOrVector(builder.typeOf(node), "shaderSetNode source");
  const start = components.length ? VECTOR_LANES.indexOf(components[0]) : -1;
  if (start < 0)
    throw new RangeError(
      "shaderSetNode components must name xyzw source lanes.",
    );
  if (
    start + components.length > width ||
    Array.from(components).some((lane, i) => VECTOR_LANES[start + i] !== lane)
  )
    throw new RangeError(
      "shaderSetNode components must be contiguous xyzw lanes within the source width.",
    );
  const value = builder.expression(target);
  if (SHADER_VALUE_COMPONENTS[builder.typeOf(value)] !== components.length)
    throw new RangeError(
      "shaderSetNode target must supply one lane per named component.",
    );
  if (width === 1) return value;
  const parts: ShaderOperand[] = [];
  if (start > 0) parts.push(node.swizzle(VECTOR_LANES.slice(0, start)));
  parts.push(value);
  if (start + components.length < width)
    parts.push(
      node.swizzle(VECTOR_LANES.slice(start + components.length, width)),
    );
  switch (width) {
    case 2:
      return builder.vec2(...parts);
    case 3:
      return builder.vec3(...parts);
    default:
      return builder.vec4(...parts);
  }
}

type Swizzle<L extends string> =
  L | `${L}${L}` | `${L}${L}${L}` | `${L}${L}${L}${L}`;
type SwizzleSuffix =
  | Swizzle<"X" | "Y" | "Z" | "W">
  | Swizzle<"R" | "G" | "B" | "A">
  | Swizzle<"S" | "T" | "P" | "Q">;

/**
 * Apply a generated r187 `flip*` or `set*` method to a floating-point vector.
 * For example, `shaderSwizzleMethod(b, color, "setA", opacity)` builds a
 * new expression. No properties are installed on expression prototypes.
 *
 * r187 sorts normalized letters lexically (w precedes x), retaining repeats.
 * Flip consumes matches in xyzw order. Set writes a contiguous run from the
 * first sorted letter, even for names such as `setXZ` or `setXX`.
 */
export function shaderSwizzleMethod(
  builder: ShaderGraphBuilder,
  source: ShaderOperand,
  method: `flip${SwizzleSuffix}`,
): ShaderExpression;
export function shaderSwizzleMethod(
  builder: ShaderGraphBuilder,
  source: ShaderOperand,
  method: `set${SwizzleSuffix}`,
  target: ShaderOperand,
): ShaderExpression;
export function shaderSwizzleMethod(
  builder: ShaderGraphBuilder,
  source: ShaderOperand,
  method: string,
  target?: ShaderOperand,
): ShaderExpression {
  const match =
    typeof method === "string" &&
    /^(flip|set)([XYZW]{1,4}|[RGBA]{1,4}|[STPQ]{1,4})$/.exec(method);
  if (!match || (match[1] === "set") !== (target !== undefined))
    throw new RangeError(
      "Expected a generated flip method or a set method with one target.",
    );
  const node = builder.expression(source);
  const type = builder.typeOf(node);
  if (!type.startsWith("vec"))
    throw new RangeError("Swizzle methods require a floating-point vector.");
  const letters = Array.from(
    match[2],
    (lane) => VECTOR_LANES["XYZWRGBASTPQ".indexOf(lane) % 4],
  )
    .sort()
    .join("");
  if (target === undefined) return shaderFlipNode(builder, node, letters);

  const replacement = builder.expression(target);
  const actual = builder.typeOf(replacement);
  scalarOrVector(actual, "Swizzle method target");
  const start = VECTOR_LANES.indexOf(letters[0]);
  // GLSL consumes only the prefix of the last constructor argument that
  // fits the source. Trim it explicitly for the portable typed graph.
  const lanes = VECTOR_LANES.slice(0, SHADER_VALUE_COMPONENTS[type]).slice(
    start,
    start + letters.length,
  );
  if (!lanes) return node;
  return shaderSetNode(
    builder,
    node,
    lanes,
    formatShaderFloat(builder, replacement, actual, lanes.length),
  );
}

/**
 * TSL `StorageArrayElementNode` — reads element `index` of a read-only
 * storage buffer bound by name with `NodeMaterial.setStorage` (§82).
 * WebGL 2 has no storage buffers, so a graph using this node is refused there.
 */
export function shaderStorageElementNode(
  builder: ShaderGraphBuilder,
  name: string,
  type: ShaderStorageElementType,
  count: number,
  index: ShaderOperand,
): ShaderExpression {
  if (!isShaderStorageElementType(type))
    throw new RangeError(
      `shaderStorageElementNode element type must be a numeric scalar or vector; got ${JSON.stringify(type)}.`,
    );
  return builder.storage(name, type, count, index);
}
