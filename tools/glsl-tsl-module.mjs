import { analyzeShaderGraph } from "@fourjs/materials";

const operations = {
  subtract: "sub",
  multiply: "mul",
  divide: "div",
  atan2: "atan",
};

/** Translate one already validated native graph operation to its r187 TSL expression. */
function expression(node) {
  switch (node.kind) {
    case "constant": {
      const components = node.value.map((value) =>
        Object.is(value, -0) ? "-0" : String(value),
      );
      return `tsl.${node.type}(${components.join(", ")})`;
    }
    case "uniform":
      return `tsl.${node.type}(uniforms[${JSON.stringify(node.name)}])`;
    case "attribute":
      if (node.name === "uv") return "coordinates";
      break;
    case "time":
      return "clock";
    case "compose":
      return `tsl.${node.type}(${node.parts.map((id) => "n" + id).join(", ")})`;
    case "swizzle":
      return `n${node.source}.${node.pattern}`;
    case "unary":
      return `tsl.${node.op}(n${node.source})`;
    case "binary":
      return `tsl.${operations[node.op] ?? node.op}(n${node.left}, n${node.right})`;
    case "ternary": {
      const [a, b, c] = node.inputs;
      // A temporary preserves nested ternary precedence in the r187 WebGL emitter.
      if (node.op === "choose")
        return `tsl.uniformFlow(tsl.select(tsl.notEqual(n${a}, 0), n${b}, n${c})).toVar()`;
      return `tsl.${node.op}(n${a}, n${b}, n${c})`;
    }
    case "mix":
      return `tsl.mix(n${node.a}, n${node.b}, n${node.t})`;
    case "texture": {
      // Passing explicit coordinates keeps texture transforms under shader control.
      const sample = `tsl.texture(textures[${JSON.stringify(node.name)}], n${node.uv})`;
      if (node.level !== undefined) return `${sample}.level(n${node.level})`;
      if (node.bias !== undefined) return `${sample}.bias(n${node.bias})`;
      if (node.grad)
        return `${sample}.grad(n${node.grad[0]}, n${node.grad[1]})`;
      return sample;
    }
  }
  throw new Error("Cannot emit GLSL graph node as TSL: " + node.kind);
}

/** Emit named TSL operations for the reachable nodes of the offline GLSL graph. */
export function emitTslModule(graph) {
  const analysis = analyzeShaderGraph(graph);
  const lines = [
    'import * as tsl from "three/tsl";',
    "",
    "export default function createShader({ coordinates = tsl.uv(), clock = tsl.time, uniforms = {}, textures = {} } = {}) {",
  ];
  const seen = new Set();
  for (const [id, node] of graph.nodes.entries()) {
    if (!analysis.colorReachable[id]) continue;
    if (node.kind === "uniform" || node.kind === "texture") {
      const name = JSON.stringify(node.name);
      const sampler = node.kind === "texture";
      const map = sampler ? "textures" : "uniforms";
      const flag = sampler ? "isTexture" : "isNode";
      if (!seen.has(node.name)) {
        seen.add(node.name);
        lines.push(
          `  if (!Object.hasOwn(${map}, ${name}) || !${map}[${name}]?.${flag}) throw new TypeError(${JSON.stringify("Missing " + (sampler ? "Three texture " : "TSL uniform node ") + node.name)});`,
        );
      }
    }
    lines.push(`  const n${id} = ${expression(node)};`);
  }
  lines.push(`  return n${graph.color};`, "}", "");
  return lines.join("\n");
}
