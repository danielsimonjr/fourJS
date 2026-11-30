import {
  MAX_SHADER_GRAPH_NODES,
  NodeMaterialBuilder,
  type NodeMaterial,
  type MaterialOptions,
  type ShaderGraphBuilder,
  type ShaderExpression,
  type ShaderBinaryOp,
} from "@fourjs/materials";
import {
  byId,
  doc,
  id,
  records,
  unique,
  type Doc,
} from "./three-object-data.js";

type Value = number | readonly number[];
const uniformCount = new WeakMap<ShaderGraphBuilder, number>();
const operators = new Map<string, ShaderBinaryOp>([
  ["+", "add"],
  ["-", "subtract"],
  ["*", "multiply"],
  ["/", "divide"],
]);
const unary = [
  "sin",
  "cos",
  "tan",
  "abs",
  "floor",
  "ceil",
  "sqrt",
  "fract",
  "normalize",
  "length",
  "negate",
  "saturate",
] as const;
const binary = [
  "min",
  "max",
  "pow",
  "dot",
  "distance",
  "cross",
  "reflect",
  "step",
  "mod",
] as const;
function invalid(detail: unknown): never {
  throw new RangeError(
    "Unsupported or invalid Three shader node: " + String(detail),
  );
}

/** Native expression and initial runtime uniforms for a serialized Three shader node. */
export interface ThreeShaderExpression {
  expression: ShaderExpression;
  uniforms: Readonly<Record<string, Value>>;
  /** Source uniform UUIDs mapped to names accepted by NodeMaterial.setUniform. */
  uniformNames: ReadonlyMap<string, string>;
}

function readGraph(
  builder: ShaderGraphBuilder,
  definitions: readonly unknown[],
) {
  if (definitions.length > MAX_SHADER_GRAPH_NODES) invalid("node count");
  const nodes = new Map<string, Doc>();
  for (const item of definitions) {
    const node = doc(item),
      key = id(node.uuid);
    unique(nodes, key);
    nodes.set(key, node);
  }
  const cache = new Map<string, ShaderExpression>(),
    visiting = new Set<string>();
  const uniforms: Record<string, Value> = {},
    uniformNames = new Map<string, string>();

  function resolve(reference: unknown): ShaderExpression {
    const key = id(reference),
      cached = cache.get(key);
    if (cached) return cached;
    if (visiting.has(key) || visiting.size >= 128)
      invalid("cyclic or over-deep graph at " + key);
    const node = byId(nodes, key);
    visiting.add(key);
    const input = doc(node.inputNodes ?? {});
    const arg = (field: string) => resolve(input[field]);
    let result: ShaderExpression;
    switch (node.type) {
      case "ConstNode":
      case "UniformNode": {
        const type = node.valueType === "color" ? "vec3" : node.valueType;
        if (
          type !== "float" &&
          type !== "vec2" &&
          type !== "vec3" &&
          type !== "vec4"
        )
          invalid(type);
        if (
          node.nodeType != null &&
          node.nodeType !== node.valueType &&
          node.nodeType !== type
        )
          invalid(node.nodeType);
        const value = node.value;
        if (
          type === "float"
            ? typeof value !== "number" || !Number.isFinite(value)
            : !Array.isArray(value) ||
              value.length !== Number(type.slice(3)) ||
              !value.every((v) => typeof v === "number" && Number.isFinite(v))
        )
          invalid("value");
        if (node.type === "ConstNode")
          result = builder.constant(value as Value);
        else {
          const index = uniformCount.get(builder) ?? 0;
          const name = "threeUniform" + index;
          uniformCount.set(builder, index + 1);
          uniformNames.set(key, name);
          uniforms[name] = value as Value;
          result = builder.uniform(name, type);
        }
        break;
      }
      case "OperatorNode": {
        const op = operators.get(String(node.op)) ?? invalid(node.op);
        result = builder.binary(op, arg("aNode"), arg("bNode"));
        break;
      }
      case "MathNode": {
        const one = unary.find((op) => op === node.method),
          two = binary.find((op) => op === node.method);
        if (one) result = builder.unary(one, arg("aNode"));
        else if (two) result = builder.binary(two, arg("aNode"), arg("bNode"));
        else if (node.method === "mix")
          result = builder.mix(arg("aNode"), arg("bNode"), arg("cNode"));
        else if (node.method === "clamp" || node.method === "smoothstep")
          result = builder.ternary(
            node.method,
            arg("aNode"),
            arg("bNode"),
            arg("cNode"),
          );
        else invalid(node.method);
        break;
      }
      case "SplitNode":
        result = arg("node").swizzle(id(node.components));
        break;
      case "JoinNode": {
        const elements = records(input.nodes);
        if (!elements.length || elements.length > 4) invalid("join arity");
        const parts = elements.map(resolve);
        const count = parts.reduce((n, part) => {
          const type = builder.typeOf(part);
          return n + (type === "float" ? 1 : Number(type.slice(3)));
        }, 0);
        if (count !== 2 && count !== 3 && count !== 4) invalid("join size");
        result =
          count === 2
            ? builder.vec2(...parts)
            : count === 3
              ? builder.vec3(...parts)
              : builder.vec4(...parts);
        break;
      }
      case "AttributeNode":
        if (node._attributeName !== "uv") invalid(node._attributeName);
        result = builder.uv();
        break;
      default:
        invalid(node.type);
    }
    cache.set(key, result);
    visiting.delete(key);
    return result;
  }
  return { resolve, uniforms, uniformNames };
}

/** Imports the root and reachable records from a Three Node.toJSON() document into a native shader graph. */
export function parseThreeShaderNode(
  input: unknown,
  builder: ShaderGraphBuilder,
): ThreeShaderExpression {
  const root = doc(input);
  if (records(root.nodes).length >= MAX_SHADER_GRAPH_NODES)
    invalid("node count");
  const { resolve, uniforms, uniformNames } = readGraph(builder, [
    ...records(root.nodes),
    root,
  ]);
  return { expression: resolve(root.uuid), uniforms, uniformNames };
}

/** Builds the unlit surface represented by MeshBasicNodeMaterial color and opacity inputs. */
export function buildThreeNodeMaterial(
  inputs: Doc,
  nodes: readonly unknown[],
  fallback: Value,
  state: MaterialOptions,
): { material: NodeMaterial; nodeUniforms: ReadonlyMap<string, string> } {
  for (const key of Object.keys(inputs))
    if (key !== "colorNode" && key !== "opacityNode") invalid(key);
  const builder = new NodeMaterialBuilder(),
    graph = readGraph(builder, nodes);
  let color =
    inputs.colorNode === undefined
      ? builder.constant(fallback)
      : graph.resolve(inputs.colorNode);
  const type = builder.typeOf(color);
  if (type === "float") color = builder.vec4(color, color, color, color);
  else if (type === "vec2") color = builder.vec4(color, 0, 1);
  else if (type === "vec3") color = builder.vec4(color, 1);
  else if (type !== "vec4") invalid("color type");
  let opacity = state.opacity ?? 1;
  if (!state.transparent) {
    color = builder.vec4(color.swizzle("xyz"), 1);
    opacity = 1;
  } else if (inputs.opacityNode !== undefined) {
    const alpha = graph.resolve(inputs.opacityNode);
    if (builder.typeOf(alpha) !== "float") invalid("opacity type");
    color = builder.vec4(
      color.swizzle("xyz"),
      color.swizzle("w").multiply(alpha),
    );
    opacity = 1;
  }
  builder.output.color = color;
  return {
    material: builder.build({ ...state, opacity, uniforms: graph.uniforms }),
    nodeUniforms: graph.uniformNames,
  };
}
