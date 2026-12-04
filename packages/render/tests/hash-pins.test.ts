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
import { hashChains, type HashChain } from "./hash-chain-evaluator.js";

/**
 * Structural pins for every `shaderCoordinateRandom` hash chain in the render
 * passes (issue #1517). Each test locates the chain in the generated graph and
 * asserts the variant (`mod(π)` fold present or absent) and how the fractured
 * hash feeds its consumer (`− 0.5`, `× τ`, direct use).
 *
 * Byte-for-byte **values** for the full operand expression (uv, seeds, floors,
 * offsets) live in `hash-chain-pins.test.ts`, which evaluates from the graph's
 * leaves. Pinning only at the `dot` node's left input would leave every upstream
 * operand free to change without moving a number — that gap is what the
 * challenger tests close.
 */

function expectVariant(
  chain: HashChain,
  variant: "plain" | "modPi",
  label: string,
) {
  expect(chain.folded, label).toBe(variant === "modPi");
}

function fractConsumer(
  graph: ShaderGraph,
  chain: HashChain,
  op: "subtract" | "multiply",
  constant: number,
): number {
  const nodes = graph.nodes;
  return nodes.findIndex((n) => {
    if (n.kind !== "binary" || n.op !== op || n.left !== chain.fract)
      return false;
    const other = n.right;
    const c = nodes[other];
    return (
      c.kind === "constant" && c.value.length === 1 && c.value[0] === constant
    );
  });
}

it("triangle-blur wires the mod(π) hash into (t + rand − 0.5)", () => {
  const { graph } = createTriangleBlurEffect([0.25, 0]);
  const chains = hashChains(graph);
  expect(chains.length, "one hash chain jitters the taps").toBe(1);
  const [chain] = chains;
  expectVariant(chain, "modPi", "triangle-blur folds the sine argument mod π");
  expect(
    fractConsumer(graph, chain, "subtract", 0.5),
    "the fract lands on the (t + rand − 0.5) form",
  ).toBeGreaterThan(chain.fract);
});

it("rgb-halftone wires five plain hash chains into screen angles", () => {
  const source = new RenderTarget({ width: 24, height: 16 }),
    scratch: [RenderTarget, RenderTarget] = [
      new RenderTarget({ width: 24, height: 16 }),
      new RenderTarget({ width: 24, height: 16 }),
    ];
  const [pass] = createRgbHalftonePasses({ source, scratch });
  if (pass.effect.kind !== "graph") throw new Error("expected a graph effect");
  const graph = pass.effect.graph;
  const chains = hashChains(graph);
  expect(chains.length, "five hash chains scatter the screen").toBe(5);
  for (const chain of chains) {
    expectVariant(
      chain,
      "plain",
      "rgb-halftone uses the plain HalftoneShader rand",
    );
    expect(
      fractConsumer(graph, chain, "multiply", 2 * Math.PI),
      "the hash becomes a screen angle in [0, 2π)",
    ).toBeGreaterThan(chain.fract);
  }
});

it("optical-bokeh exposes two mod(π) dither hashes", () => {
  const source = new RenderTarget({ width: 16, height: 8, depthTexture: true }),
    camera = new PerspectiveCamera(),
    o = { source, camera } as OpticalBokehOptions;
  const pass = createOpticalBokehPass(o);
  if (pass.effect.kind !== "graph") throw new Error("expected a graph effect");
  const graph = pass.effect.graph;
  const chains = hashChains(graph);
  expect(chains.length, "the dither hashes two sample offsets").toBe(2);
  for (const chain of chains)
    expectVariant(
      chain,
      "modPi",
      "optical-bokeh folds the sine argument mod π",
    );
  expect(chains[0].operand, "the two chains hash different operands").not.toBe(
    chains[1].operand,
  );
});

it("scalable-obscurance wires the mod(π) hash into a spiral start angle", () => {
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
  expectVariant(
    chain,
    "modPi",
    "scalable-obscurance folds the sine argument mod π",
  );
  expect(
    fractConsumer(graph, chain, "multiply", 2 * Math.PI),
    "the hash becomes the spiral start angle",
  ).toBeGreaterThan(chain.fract);
});

it("film grain uses one mod(π) hash chain", () => {
  const pass = new FilmPass();
  const effect = pass.effect();
  if (effect.kind !== "graph") throw new Error("expected a graph effect");
  const chains = hashChains(effect.graph);
  expect(chains.length, "one hash chain drives the grain").toBe(1);
  expectVariant(chains[0], "modPi", "film grain folds the sine argument mod π");
});

it("glitch noise uses one plain hash chain without a mod(π) fold", () => {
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
  const chains = hashChains(effect.graph);
  expect(chains.length, "one hash chain drives the block noise").toBe(1);
  expectVariant(
    chains[0],
    "plain",
    "glitch uses the plain rand without a mod(π) fold",
  );
  pass.dispose();
});
