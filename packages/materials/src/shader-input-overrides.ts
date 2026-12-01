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

/**
 * Instantiate one expression from a saved graph, replacing selected source nodes
 * with expressions from the destination builder. Replacements are simultaneous.
 * Resources keep their names. Only live dependencies of the chosen result are copied.
 */
export function overrideShaderInputs(
  builder: ShaderGraphBuilder,
  graph: ShaderGraph,
  result: ShaderNodeId,
  overrides: ReadonlyMap<ShaderNodeId, ShaderExpression>,
): ShaderExpression {
  if (graph.domain !== builder.domain)
    throw new RangeError(
      "Shader input overrides require matching graph domains.",
    );
  const { nodeTypes } = analyzeShaderGraph(graph);
  if (!Number.isInteger(result) || nodeTypes[result] === undefined)
    throw new RangeError("Shader override result must name an existing node.");

  const values: ShaderExpression[] = [];
  for (const [id, replacement] of overrides) {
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
      live.add(resolveShaderSelect(node, graph.defines));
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
        ? values[resolveShaderSelect(node, graph.defines)]
        : builder.inlineFunctionNode(node, values);
  }
  return values[result];
}
