import { expect, it } from "vitest";
import type { ShaderGraph } from "@fourjs/materials";
import { createTriangleBlurEffect } from "../src/triangle-blur.js";
import { createRgbHalftonePasses } from "../src/rgb-halftone.js";
import { RenderTarget } from "../src/render-target.js";
import {
  createOpticalBokehPass,
  type OpticalBokehOptions,
} from "../src/optical-bokeh.js";
import { createScalableObscurancePasses } from "../src/scalable-obscurance.js";
import { FilmPass } from "../src/dot-film.js";
import { GlitchPass } from "../src/glitch-pass.js";
import { PerspectiveCamera } from "@fourjs/scene";

/**
 * Byte-for-byte pins for every inlined `fract(sin(dot(co, vec2(12.9898,
 * 78.233))) * 43758.5453)` hash in the render passes (issue #1517). Each pin
 * has two halves that must both hold:
 *
 * 1. **CPU reference** — evaluating the generated graph's hash chain on the
 *    CPU for fixed probe coordinates reproduces the pinned float64 value
 *    exactly (`toBe`, no tolerance). The literals were captured from the
 *    inlined code before the shared helper replaced it; the two hash variants
 *    disagree wherever the folded argument crosses an odd multiple of π, so a
 *    variant swap at any call site breaks that site's value pin first.
 * 2. **Generated graph** — the chain really is the pass's variant (the
 *    `mod(π)` fold present or absent), built from the exact constants, and
 *    feeds the documented consumer.
 *
 * GLSL semantics: `mod(x, y) = x − y·floor(x/y)`, `fract(x) = x − floor(x)`.
 */

const HASH_CONSTANTS = "12.9898,78.233";
const HASH_SCALE = 43758.5453;

type Chain = {
  dot: number;
  modFold: boolean;
  sin: number;
  scale: number;
  fract: number;
};

function hashChains(graph: ShaderGraph): Chain[] {
  const nodes = graph.nodes;
  const isConst = (id: number, value: number) => {
    const node = nodes[id];
    return (
      node.kind === "constant" &&
      node.value.length === 1 &&
      node.value[0] === value
    );
  };
  const chains: Chain[] = [];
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
        isConst(n.right, Math.PI),
    );
    const source = mod >= 0 ? mod : dot;
    const sin = nodes.findIndex(
      (n) => n.kind === "unary" && n.op === "sin" && n.source === source,
    );
    expect(sin, "the dotted value is hashed with sin").toBeGreaterThan(source);
    const scale = nodes.findIndex(
      (n) =>
        n.kind === "binary" &&
        n.op === "multiply" &&
        ((n.left === sin && isConst(n.right, HASH_SCALE)) ||
          (n.right === sin && isConst(n.left, HASH_SCALE))),
    );
    expect(scale, "the sine is scaled by 43758.5453").toBeGreaterThan(sin);
    const fract = nodes.findIndex(
      (n) => n.kind === "unary" && n.op === "fract" && n.source === scale,
    );
    expect(fract, "the hash is fractured").toBeGreaterThan(scale);
    chains.push({ dot, modFold: mod >= 0, sin, scale, fract });
  });
  return chains;
}

type Value = number | readonly number[];
const SCALAR_OPS: Record<string, (a: number, b: number) => number> = {
  multiply: (a, b) => a * b,
  add: (a, b) => a + b,
  subtract: (a, b) => a - b,
  divide: (a, b) => a / b,
  // GLSL mod is floor-based, not a remainder.
  mod: (a, b) => a - b * Math.floor(a / b),
};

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
      if (node.op === "floor") return Math.floor(x);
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
      const op = SCALAR_OPS[node.op];
      if (!op) throw new Error(`unsupported binary ${node.op}`);
      return op(a, b);
    }
    throw new Error(`unsupported node ${node.kind}`);
  };
  return walk(root);
}

/** Evaluates one hash chain for a probe dot input and returns its output value. */
function hashValue(
  graph: ShaderGraph,
  chain: Chain,
  root: number,
  probe: readonly [number, number],
): number {
  const dot = graph.nodes[chain.dot];
  if (dot.kind !== "binary") throw new Error("expected the dot node");
  return evaluate(graph, root, new Map([[dot.left, probe]])) as number;
}

/** Asserts the pinned values first, then the chain's variant. */
function expectPins(
  graph: ShaderGraph,
  chain: Chain,
  root: number,
  probes: readonly (readonly [number, number])[],
  expected: readonly number[],
  variant: "plain" | "modPi",
  label: string,
): void {
  probes.forEach((probe, i) =>
    expect(hashValue(graph, chain, root, probe), `${label} at probe ${i}`).toBe(
      expected[i],
    ),
  );
  expect(chain.modFold, label).toBe(variant === "modPi");
}

it("triangle-blur pins the mod(π) rand jitter at r187's folded chain", () => {
  const { graph } = createTriangleBlurEffect([0.25, 0]);
  const chains = hashChains(graph);
  expect(chains.length, "one hash chain jitters the taps").toBe(1);
  const [chain] = chains;
  const offset = graph.nodes.findIndex(
    (n) =>
      n.kind === "binary" &&
      n.op === "subtract" &&
      n.left === chain.fract &&
      n.right !== undefined &&
      graph.nodes[n.right].kind === "constant" &&
      (graph.nodes[n.right] as { value: readonly number[] }).value[0] === 0.5,
  );
  expect(
    offset,
    "the fract lands on the (t + rand − 0.5) form",
  ).toBeGreaterThan(chain.fract);
  expectPins(
    graph,
    chain,
    offset,
    [
      [0.25, 0.75],
      [0.1, 0.9],
    ],
    [-0.2842404834154877, 0.04761954281639191],
    "modPi",
    "triangle-blur folds the sine argument mod π",
  );
});

it("rgb-halftone pins the plain HalftoneShader rand at every scattered corner", () => {
  const source = new RenderTarget({ width: 24, height: 16 }),
    scratch: [RenderTarget, RenderTarget] = [
      new RenderTarget({ width: 24, height: 16 }),
      new RenderTarget({ width: 24, height: 16 }),
    ];
  const [pass] = createRgbHalftonePasses({ source, scratch });
  if (pass.effect.kind !== "graph") throw new Error("expected a graph effect");
  const graph = pass.effect.graph;
  const chains = hashChains(graph);
  // One chain per hashAngle call: the shared centre plus the four coverage corners.
  expect(chains.length, "five hash chains scatter the screen").toBe(5);
  for (const chain of chains) {
    const tau = graph.nodes.findIndex(
      (n) =>
        n.kind === "binary" &&
        n.op === "multiply" &&
        n.left === chain.fract &&
        n.right !== undefined &&
        graph.nodes[n.right].kind === "constant" &&
        (graph.nodes[n.right] as { value: readonly number[] }).value[0] ===
          2 * Math.PI,
    );
    expect(tau, "the hash becomes a screen angle in [0, 2π)").toBeGreaterThan(
      chain.fract,
    );
    expectPins(
      graph,
      chain,
      tau,
      [
        [3, 7],
        [5, 2],
      ],
      [3.402285361081742, 3.379469754674441],
      "plain",
      "rgb-halftone uses the plain HalftoneShader rand",
    );
  }
});

it("optical-bokeh pins the mod(π) dither hash at both sample offsets", () => {
  const source = new RenderTarget({ width: 16, height: 8, depthTexture: true }),
    camera = new PerspectiveCamera(),
    o = { source, camera } as OpticalBokehOptions;
  const pass = createOpticalBokehPass(o);
  if (pass.effect.kind !== "graph") throw new Error("expected a graph effect");
  const graph = pass.effect.graph;
  const chains = hashChains(graph);
  expect(chains.length, "the dither hashes two sample offsets").toBe(2);
  expectPins(
    graph,
    chains[0],
    chains[0].fract,
    [[0.25, 0.75]],
    [0.2157595165845123],
    "modPi",
    "optical-bokeh folds the sine argument mod π",
  );
  expectPins(
    graph,
    chains[1],
    chains[1].fract,
    [[0.65, 1.35]],
    [0.29333966726699146],
    "modPi",
    "optical-bokeh's second sample offset folds mod π too",
  );
});

it("scalable-obscurance pins the mod(π) rotation angle hash", () => {
  const source = new RenderTarget({ width: 16, height: 8, depthTexture: true }),
    a = new RenderTarget({ width: 16, height: 8 }),
    b = new RenderTarget({ width: 16, height: 8 }),
    target = new RenderTarget({ width: 16, height: 8 }),
    camera = new PerspectiveCamera({ far: 20 });
  const [raw] = createScalableObscurancePasses({
    source,
    camera,
    target,
    scratch: [a, b] as const,
  });
  if (raw.effect.kind !== "graph") throw new Error("expected a graph effect");
  const graph = raw.effect.graph;
  const chains = hashChains(graph);
  expect(chains.length, "one hash chain seeds the spiral rotation").toBe(1);
  const [chain] = chains;
  const angle = graph.nodes.findIndex(
    (n) =>
      n.kind === "binary" &&
      n.op === "multiply" &&
      n.left === chain.fract &&
      n.right !== undefined &&
      graph.nodes[n.right].kind === "constant" &&
      (graph.nodes[n.right] as { value: readonly number[] }).value[0] ===
        2 * Math.PI,
  );
  expect(angle, "the hash becomes the spiral start angle").toBeGreaterThan(
    chain.fract,
  );
  expectPins(
    graph,
    chain,
    angle,
    [
      [0.25, 0.75],
      [1.75, 2.5],
    ],
    [1.355657024487978, 4.466476433048594],
    "modPi",
    "scalable-obscurance folds the sine argument mod π",
  );
});

it("film grain pins the mod(π) rand chain", () => {
  const pass = new FilmPass();
  const effect = pass.effect();
  if (effect.kind !== "graph") throw new Error("expected a graph effect");
  const graph = effect.graph;
  const chains = hashChains(graph);
  expect(chains.length, "one hash chain drives the grain").toBe(1);
  expectPins(
    graph,
    chains[0],
    chains[0].fract,
    [
      [0.25, 0.75],
      [0.0, 0.5],
    ],
    [0.2157595165845123, 0.6460725832512253],
    "modPi",
    "film grain folds the sine argument mod π",
  );
});

it("glitch noise pins the plain rand chain without a mod(π) fold", () => {
  const pass = new GlitchPass(2, () => 0.5);
  const effect = pass.effect(4, 4, {
    amount: 0.3,
    angle: 0,
    seed: 0,
    seedX: 0,
    seedY: 0,
    distortionX: 0,
    distortionY: 0,
    bandWidth: 0,
  });
  const graph = effect.graph;
  const chains = hashChains(graph);
  expect(chains.length, "one hash chain drives the block noise").toBe(1);
  expectPins(
    graph,
    chains[0],
    chains[0].fract,
    [
      [17, 34],
      [1, 50],
    ],
    [0.15481770489077462, 0.24921126360277412],
    "plain",
    "glitch uses the plain rand without a mod(π) fold",
  );
  pass.dispose();
});
