/**
 * CPU evaluator for a real screen-domain `ShaderGraph`: it walks
 * `graph.nodes` in insertion order and returns `values[graph.color]`. It does
 * not re-derive SSAO or Poisson. A body mutation (dropping the 1-minus,
 * doubling the kernelRadius multiply) therefore changes this result.
 */

const broadcast = (a, b, op) => {
  const size = Math.max(a.length, b.length);
  const out = [];
  for (let i = 0; i < size; i += 1)
    out.push(op(a[a.length === 1 ? 0 : i], b[b.length === 1 ? 0 : i]));
  return out;
};

const mulMat4Vec4 = (m, v) => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * v[3],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * v[3],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * v[3],
  m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15] * v[3],
];

const mulMat3Vec3 = (m, v) => [
  m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
  m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
  m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
];

const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

function evaluateNode(node, values, env) {
  switch (node.kind) {
    case "constant":
      return [...node.value];
    case "attribute":
      if (node.name === "color" && env.color) return [...env.color];
      return node.name === "uv" ? [...env.uv] : [0, 0, 0, 0];
    case "arrayElement": {
      const index = Math.max(
        0,
        Math.min(node.elements.length - 1, Math.trunc(values[node.index][0])),
      );
      return values[node.elements[index]];
    }
    case "ternary": {
      if (node.op === "smoothstep") {
        const [low, high, value] = node.inputs.map((id) => values[id][0]);
        const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
        return [t * t * (3 - 2 * t)];
      }
      if (node.op === "faceForward") {
        const [normal, incident, reference] = node.inputs.map(
          (id) => values[id],
        );
        const dot = reference.reduce(
          (sum, value, i) => sum + value * incident[i],
          0,
        );
        return dot < 0 ? normal : normal.map((value) => -value);
      }
      if (node.op !== "choose")
        throw new Error(`unsupported ternary ${node.op}`);
      const [condition, yes, no] = node.inputs;
      return values[values[condition][0] !== 0 ? yes : no];
    }
    case "uniform": {
      const value = env.uniforms[node.name];
      if (Array.isArray(value)) return [...value];
      if (typeof value === "number") return [value];
      throw new Error(`missing uniform ${node.name}`);
    }
    case "texture":
      return env.sample(node.name, values[node.uv]);
    case "compose": {
      if (node.type === "mat3") {
        const columns = node.parts.map((id) => values[id]);
        return [...columns[0], ...columns[1], ...columns[2]];
      }
      const parts = node.parts.flatMap((id) => values[id]);
      if (node.type === "vec4") return [parts[0], parts[1], parts[2], parts[3]];
      if (node.type === "vec3") return [parts[0], parts[1], parts[2]];
      if (node.type === "vec2") return [parts[0], parts[1]];
      return parts;
    }
    case "swizzle": {
      const index = { x: 0, y: 1, z: 2, w: 3 };
      const source = values[node.source];
      return Array.from(node.pattern, (letter) => source[index[letter]]);
    }
    case "unary": {
      const source = values[node.source];
      switch (node.op) {
        case "round":
          return source.map(Math.round);
        case "sqrt":
          return source.map(Math.sqrt);
        case "cos":
          return source.map(Math.cos);
        case "sin":
          return source.map(Math.sin);
        case "length":
          return [Math.hypot(...source)];
        case "saturate":
          return source.map((v) => Math.min(1, Math.max(0, v)));
        case "fract":
          return source.map((v) => v - Math.floor(v));
        case "abs":
          return source.map((v) => Math.abs(v));
        case "negate":
          return source.map((v) => -v);
        default:
          throw new Error(`unsupported unary ${node.op}`);
      }
    }
    case "binary": {
      const left = values[node.left];
      const right = values[node.right];
      switch (node.op) {
        case "<":
          return [Number(left[0] < right[0])];
        case ">":
          return [Number(left[0] > right[0])];
        case "==":
          return [Number(left[0] === right[0])];
        case "!=":
          return [Number(left[0] !== right[0])];
        case "add":
          return broadcast(left, right, (a, b) => a + b);
        case "subtract":
          return broadcast(left, right, (a, b) => a - b);
        case "multiply":
          if (left.length === 16 && right.length === 4)
            return mulMat4Vec4(left, right);
          if (left.length === 9 && right.length === 3)
            return mulMat3Vec3(left, right);
          return broadcast(left, right, (a, b) => a * b);
        case "divide":
          return broadcast(left, right, (a, b) => a / b);
        case "dot":
          return [left.reduce((sum, v, i) => sum + v * right[i], 0)];
        case "pow":
          return broadcast(left, right, Math.pow);
        case "mod":
          return broadcast(left, right, (a, b) => a - b * Math.floor(a / b));
        case "step":
          return broadcast(left, right, (edge, x) => (x < edge ? 0 : 1));
        case "min":
          return broadcast(left, right, Math.min);
        case "max":
          return broadcast(left, right, Math.max);
        case "cross":
          return cross3(left, right);
        default:
          throw new Error(`unsupported binary ${node.op}`);
      }
    }
    case "mix": {
      const a = values[node.a];
      const b = values[node.b];
      const t = values[node.t];
      return a.map(
        (v, i) =>
          v * (1 - t[t.length === 1 ? 0 : i]) +
          b[i] * t[t.length === 1 ? 0 : i],
      );
    }
    default:
      throw new Error(`unsupported node kind ${node.kind}`);
  }
}

/**
 * Evaluates a screen-domain shader graph on the CPU for package-level parity
 * tests.
 *
 * @param {import("@fourjs/materials").ShaderGraph} graph
 */
export function evaluateScreenGraph(graph, environment) {
  const values = [];
  for (const node of graph.nodes)
    values.push(evaluateNode(node, values, environment));
  return values[graph.color];
}
