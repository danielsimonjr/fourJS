import type {
  ShaderExpression,
  ShaderGraphBuilder,
} from "./node-material-builder.js";
import {
  MAX_SHADER_GRAPH_NODES,
  analyzeShaderGraph,
  forEachShaderNodeReference,
  resolveShaderSelect,
  type ShaderGraph,
  type ShaderNodeId,
} from "./shader-graph.js";

/** Build-time switch values and replacements for node IDs in a saved shader graph. */
export interface ShaderInputContext {
  readonly defines?: Readonly<Record<string, boolean>>;
  readonly overrides?: ReadonlyMap<ShaderNodeId, ShaderExpression>;
}

/** Merge nested input scopes. Inner switches and substitutions take precedence on matching keys. */
export function mergeShaderInputContexts(
  outer: ShaderInputContext,
  inner: ShaderInputContext,
): ShaderInputContext {
  const overrides =
    outer.overrides && inner.overrides && outer.overrides !== inner.overrides
      ? new Map([...outer.overrides, ...inner.overrides])
      : (inner.overrides ?? outer.overrides);
  return {
    ...(overrides && { overrides }),
    ...((outer.defines || inner.defines) && {
      defines: { ...outer.defines, ...inner.defines },
    }),
  };
}

/**
 * Instantiate one expression from a saved graph, replacing selected source nodes
 * with expressions from the destination builder. Replacements are simultaneous.
 * Resources keep their names. Only live dependencies of the chosen result are copied.
 */
export function overrideShaderInputs(
  builder: ShaderGraphBuilder,
  graph: ShaderGraph,
  result: ShaderNodeId,
  context: ReadonlyMap<ShaderNodeId, ShaderExpression> | ShaderInputContext,
): ShaderExpression {
  if (graph.domain !== builder.domain)
    throw new RangeError(
      "Shader input overrides require matching graph domains.",
    );
  const { nodeTypes } = analyzeShaderGraph(graph);
  if (!Number.isInteger(result) || nodeTypes[result] === undefined)
    throw new RangeError("Shader override result must name an existing node.");

  const scope = Symbol.iterator in context ? { overrides: context } : context;
  const defines = scope.defines
    ? { ...graph.defines, ...scope.defines }
    : graph.defines;
  const values: ShaderExpression[] = [];
  for (const [id, replacement] of scope.overrides ?? []) {
    if (!Number.isInteger(id) || nodeTypes[id] === undefined)
      throw new RangeError(
        "Shader override target must name an existing node.",
      );
    if (builder.typeOf(replacement) !== nodeTypes[id])
      throw new RangeError(
        "Shader input override must preserve the target type.",
      );
    values[id] = replacement;
  }

  const live = new Set([result]);
  let copies = 0;
  for (let id = result; id >= 0; id--) {
    if (!live.has(id) || values[id]) continue;
    const node = graph.nodes[id];
    if (node.kind === "select") {
      live.add(resolveShaderSelect(node, defines));
    } else {
      copies++;
      forEachShaderNodeReference(node, (input) => live.add(input));
    }
  }
  if (builder.nodeCount + copies > MAX_SHADER_GRAPH_NODES)
    throw new RangeError("Shader input overrides exceed the graph node limit.");

  for (let id = 0; id <= result; id++) {
    if (!live.has(id) || values[id]) continue;
    const node = graph.nodes[id];
    values[id] =
      node.kind === "select"
        ? values[resolveShaderSelect(node, defines)]
        : builder.inlineFunctionNode(node, values);
  }
  return values[result];
}
