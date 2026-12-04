import type { ShaderGraph, ShaderNode } from "@fourjs/materials";

/**
 * Shared CPU evaluator for the #1517 hash pins.
 *
 * The PR's `hash-pins.test.ts` binds its probe **at the `dot` node**:
 * `hashValue` evaluates the chain with `new Map([[dot.left, probe]])`. That
 * pins the hash *operator* (the `mod(π)` fold, the constants, the scale) but
 * it never evaluates anything **upstream of the dot** — the operand
 * expression (`q.floor()`, `uv + seed`, `fract(uv + time)`, `uv + (0.4, 0.6)`,
 * `coords`). A call site can therefore change its input and keep the PR's pins
 * green. These helpers walk the whole chain from the graph's leaves instead,
 * so an operand change is a value change.
 *
 * Only the operators the seven call sites actually build are implemented; an
 * unknown node kind throws, so a graph that grows a new operator fails loudly
 * instead of silently evaluating to `NaN`.
 */

/** One located hash chain: the dot, its operand, and the chain's result. */
export interface HashChain {
  readonly dot: number;
  readonly operand: number;
  readonly folded: boolean;
  readonly fract: number;
}

const HASH_CONSTANTS = "12.9898,78.233";
const HASH_SCALE = 43758.5453;

const isScalarConstant = (node: ShaderNode, value: number): boolean =>
  node.kind === "constant" &&
  node.value.length === 1 &&
  node.value[0] === value;

/**
 * Locates every `fract(sin([mod(·, π) of] dot(co, (12.9898, 78.233))) *
 * 43758.5453)` chain in a graph, structurally.
 */
export function hashChains(graph: ShaderGraph): HashChain[] {
  const nodes = graph.nodes;
  const chains: HashChain[] = [];
  nodes.forEach((node, dot) => {
    if (node.kind !== "binary" || node.op !== "dot") return;
    const right = nodes[node.right];
    if (right.kind !== "constant" || right.value.join() !== HASH_CONSTANTS)
      return;
    const mod = nodes.findIndex(
      (n) =>
        n.kind === "binary" &&
        n.op === "mod" &&
        n.left === dot &&
        isScalarConstant(nodes[n.right], Math.PI),
    );
    const source = mod >= 0 ? mod : dot;
    const sin = nodes.findIndex(
      (n) => n.kind === "unary" && n.op === "sin" && n.source === source,
    );
    if (sin < 0) return;
    const scale = nodes.findIndex(
      (n) =>
        n.kind === "binary" &&
        n.op === "multiply" &&
        ((n.left === sin && isScalarConstant(nodes[n.right], HASH_SCALE)) ||
          (n.right === sin && isScalarConstant(nodes[n.left], HASH_SCALE))),
    );
    if (scale < 0) return;
    const fract = nodes.findIndex(
      (n) => n.kind === "unary" && n.op === "fract" && n.source === scale,
    );
    if (fract < 0) return;
    chains.push({ dot, operand: node.left, folded: mod >= 0, fract });
  });
  return chains;
}

/** A 2×2 matrix, the only aggregate the operand subtrees produce. */
type Value = number | readonly number[];

const SWIZZLE_INDEX: Readonly<Record<string, number>> = {
  x: 0,
  y: 1,
  z: 2,
  w: 3,
  r: 0,
  g: 1,
  b: 2,
  a: 3,
};

const isVec = (value: Value): value is readonly number[] =>
  Array.isArray(value);

const asArray = (value: Value): readonly number[] =>
  isVec(value) ? value : [value];

const asScalar = (value: Value): number => (isVec(value) ? value[0] : value);

function unaryScalar(op: string, x: number): number {
  switch (op) {
    case "sin":
      return Math.sin(x);
    case "cos":
      return Math.cos(x);
    case "floor":
      return Math.floor(x);
    case "fract":
      return x - Math.floor(x);
    case "negate":
      return -x;
    case "abs":
      return Math.abs(x);
    case "sign":
      return Math.sign(x);
    case "sqrt":
      return Math.sqrt(x);
    case "exp":
      return Math.exp(x);
    case "round":
      return Math.round(x);
    default:
      throw new Error(`hash-pin evaluator: unsupported unary ${op}`);
  }
}

function binaryScalar(op: string, a: number, b: number): number {
  switch (op) {
    case "add":
      return a + b;
    case "subtract":
      return a - b;
    case "multiply":
      return a * b;
    case "divide":
      return a / b;
    // GLSL `mod` is floor-based, not a remainder — the fold this hash needs.
    case "mod":
      return a - b * Math.floor(a / b);
    // GLSL `step(edge, x)`, so the graph's left operand is the edge.
    case "step":
      return b >= a ? 1 : 0;
    case "pow":
      return a ** b;
    case "min":
      return Math.min(a, b);
    case "max":
      return Math.max(a, b);
    case "atan2":
      return Math.atan2(a, b);
    default:
      throw new Error(`hash-pin evaluator: unsupported binary ${op}`);
  }
}

/** Uniform values and attribute data a probe binds, by graph name. */
export interface Bindings {
  readonly [name: string]: Value;
}

/**
 * Evaluates `root` to a number for `bindings`.
 *
 * `uv` binds `attribute uv`, and `attr:<name>` binds any other attribute.
 * Every chain here resolves to a scalar, so a vector result is a bug in the
 * caller's bindings and throws.
 */
export function evaluate(
  graph: ShaderGraph,
  root: number,
  bindings: Bindings,
): number {
  const memo = new Map<number, Value>();
  const walk = (id: number): Value => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    const node = graph.nodes[id];
    let value: Value;
    switch (node.kind) {
      case "constant":
        value = node.value.length === 1 ? node.value[0] : [...node.value];
        break;
      case "uniform":
        value = bindings[node.name] ?? 0;
        break;
      case "attribute":
        value = bindings[`attr:${node.name}`] ?? 0;
        break;
      case "swizzle": {
        const source = asArray(walk(node.source));
        const picked = Array.from(
          node.pattern,
          (channel) => source[SWIZZLE_INDEX[channel]],
        );
        value = picked.length === 1 ? picked[0] : picked;
        break;
      }
      case "compose":
        value = node.parts.flatMap((part) => asArray(walk(part)));
        break;
      case "unary": {
        const source = walk(node.source);
        value =
          node.op === "length"
            ? Math.hypot(...asArray(source))
            : isVec(source)
              ? source.map((x) => unaryScalar(node.op, x))
              : unaryScalar(node.op, source);
        break;
      }
      case "binary": {
        const left = walk(node.left),
          right = walk(node.right);
        if (node.op === "dot") {
          const a = asArray(left),
            b = asArray(right);
          value = a.reduce((sum, x, i) => sum + x * b[i], 0);
        } else if (isVec(left) || isVec(right)) {
          const a = asArray(left),
            b = asArray(right);
          value =
            a.length >= b.length
              ? a.map((x, i) =>
                  binaryScalar(node.op, x, b[i] ?? asScalar(right)),
                )
              : b.map((y, i) =>
                  binaryScalar(node.op, a[i] ?? asScalar(left), y),
                );
        } else value = binaryScalar(node.op, asScalar(left), asScalar(right));
        break;
      }
      case "mix": {
        const a = walk(node.a),
          b = walk(node.b),
          t = asScalar(walk(node.t));
        value = Array.isArray(a)
          ? a.map((x, i) => x + (asArray(b)[i] - x) * t)
          : asScalar(a) + (asScalar(b) - asScalar(a)) * t;
        break;
      }
      default:
        throw new Error(
          `hash-pin evaluator: unsupported node kind ${node.kind} at ${String(id)}`,
        );
    }
    memo.set(id, value);
    return value;
  };
  return asScalar(walk(root));
}
