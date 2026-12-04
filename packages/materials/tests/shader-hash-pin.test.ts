import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderCoordinateRandom,
  type ShaderGraph,
} from "../src/index.js";
/**
 * Byte-for-byte pins for `shaderCoordinateRandom` — the materials-side
 * `fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453)` hash (issue
 * #1517). The exported helper folds the sine argument `mod(π)`
 * (triangle-blur style); the pins hold the generated graph and a CPU
 * reference value so a changed constant, dropped fold or reordering breaks
 * them. GLSL semantics: `mod(x, y) = x − y·floor(x/y)`, `fract(x) = x −
 * floor(x)`.
 */

type Value = number | readonly number[];

function evaluate(
  graph: ShaderGraph,
  root: number,
  bound: Map<number, Value>,
): Value {
  const walk = (id: number): Value => {
    const boundValue = bound.get(id);
    if (boundValue !== undefined) return boundValue;
    const node = graph.nodes[id];
    if (node.kind === "constant") return node.value;
    if (node.kind === "unary") {
      const x = walk(node.source) as number;
      if (node.op === "sin") return Math.sin(x);
      if (node.op === "fract") return x - Math.floor(x);
      throw new Error(`unsupported unary ${node.op}`);
    }
    if (node.kind === "binary") {
      const left = walk(node.left),
        right = walk(node.right);
      if (node.op === "dot") {
        const [ax, ay] = left as readonly number[],
          [bx, by] = right as readonly number[];
        return ax * bx + ay * by;
      }
      const a = left as number,
        b = typeof right === "number" ? right : right[0];
      if (node.op === "mod") return a - b * Math.floor(a / b);
      if (node.op === "multiply") return a * b;
      throw new Error(`unsupported binary ${node.op}`);
    }
    throw new Error(`unsupported node ${node.kind}`);
  };
  return walk(root);
}

it("pins shaderCoordinateRandom's mod(π) folded chain and value", () => {
  const b = new ShaderGraphBuilder("screen");
  const uv = b.uv();
  const hash = shaderCoordinateRandom(uv);
  b.output.color = b.vec4(hash, 0, 0, 1);
  const graph = b.graph();
  const nodes = graph.nodes;
  const dot = nodes.findIndex(
    (n) =>
      n.kind === "binary" &&
      n.op === "dot" &&
      n.left === uv.nodeId &&
      nodes[n.right].kind === "constant" &&
      (nodes[n.right] as { value: readonly number[] }).value.join() ===
        "12.9898,78.233",
  );
  expect(dot, "the hash dots uv with the shared constants").toBeGreaterThan(0);
  const mod = nodes.findIndex(
    (n) =>
      n.kind === "binary" &&
      n.op === "mod" &&
      n.left === dot &&
      nodes[n.right].kind === "constant" &&
      (nodes[n.right] as { value: readonly number[] }).value[0] === Math.PI,
  );
  expect(mod, "the sine argument folds mod π").toBeGreaterThan(dot);
  const sin = nodes.findIndex(
    (n) => n.kind === "unary" && n.op === "sin" && n.source === mod,
  );
  expect(sin, "the folded argument is hashed with sin").toBeGreaterThan(mod);
  const scale = nodes.findIndex(
    (n) =>
      n.kind === "binary" &&
      n.op === "multiply" &&
      n.left === sin &&
      nodes[n.right].kind === "constant" &&
      (nodes[n.right] as { value: readonly number[] }).value[0] === 43758.5453,
  );
  expect(scale, "the sine is scaled by 43758.5453").toBeGreaterThan(sin);
  const fract = nodes.findIndex(
    (n) => n.kind === "unary" && n.op === "fract" && n.source === scale,
  );
  expect(fract, "the hash is fractured").toBeGreaterThan(scale);
  expect(fract).toBe(hash.nodeId);
  // Captured from the helper before #1517's refactor.
  expect(evaluate(graph, fract, new Map([[uv.nodeId, [0.25, 0.75]]]))).toBe(
    0.2157595165845123,
  );
  expect(evaluate(graph, fract, new Map([[uv.nodeId, [0.5, 0.5]]]))).toBe(
    0.1844875210808823,
  );
});

it("pins the explicit plain variant and rejects unknown variants", () => {
  const b = new ShaderGraphBuilder("screen");
  const uv = b.uv();
  const hash = shaderCoordinateRandom(uv, "plain");
  b.output.color = b.vec4(hash, 0, 0, 1);
  const graph = b.graph();
  const nodes = graph.nodes;
  const dot = nodes.findIndex(
    (n) =>
      n.kind === "binary" &&
      n.op === "dot" &&
      n.left === uv.nodeId &&
      nodes[n.right].kind === "constant" &&
      (nodes[n.right] as { value: readonly number[] }).value.join() ===
        "12.9898,78.233",
  );
  expect(
    dot,
    "the plain variant dots uv with the same constants",
  ).toBeGreaterThan(0);
  expect(
    nodes.some((n) => n.kind === "binary" && n.op === "mod" && n.left === dot),
    "the plain variant hashes the raw dot product without a mod(π) fold",
  ).toBe(false);
  const sin = nodes.findIndex(
    (n) => n.kind === "unary" && n.op === "sin" && n.source === dot,
  );
  expect(sin, "the raw dot product is hashed with sin").toBeGreaterThan(dot);
  const scale = nodes.findIndex(
    (n) =>
      n.kind === "binary" &&
      n.op === "multiply" &&
      n.left === sin &&
      nodes[n.right].kind === "constant" &&
      (nodes[n.right] as { value: readonly number[] }).value[0] === 43758.5453,
  );
  const fract = nodes.findIndex(
    (n) => n.kind === "unary" && n.op === "fract" && n.source === scale,
  );
  expect(fract).toBe(hash.nodeId);
  // Captured from the HalftoneShader-style chain; this value differs from the
  // mod(π) pin at the same coordinate (0.2157595165845123), which is what
  // makes a variant swap detectable.
  expect(evaluate(graph, fract, new Map([[uv.nodeId, [0.25, 0.75]]]))).toBe(
    0.7842404832554166,
  );
  expect(evaluate(graph, fract, new Map([[uv.nodeId, [0.5, 0.5]]]))).toBe(
    0.1844875210808823,
  );
  expect(() => shaderCoordinateRandom(uv, "raw" as "plain")).toThrow(/variant/);
});
