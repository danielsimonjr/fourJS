import {
  MAX_SHADER_GRAPH_NODES,
  ShaderGraphBuilder,
  type ShaderGraph,
} from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";

const kernels = new Map<number, ShaderGraph>();
function kernelGraph(count: number): ShaderGraph {
  const cached = kernels.get(count);
  if (cached) return cached;
  const b = new ShaderGraphBuilder("screen");
  const step = b.uniform("increment", "vec2");
  let uv = b.uv().subtract(step.multiply((count - 1) / 2));
  const tap = (i: number) =>
    b.sampler("source", uv).multiply(b.uniform("weight" + i, "float"));
  let sum = tap(0);
  for (let i = 1; i < count; i++) {
    uv = uv.add(step);
    sum = sum.add(tap(i));
  }
  b.output.color = sum;
  const graph = b.graph();
  kernels.set(count, graph);
  return graph;
}

/** Centered one-dimensional convolution of all four channels along an arbitrary UV increment. Weights are used as supplied. */
export function createConvolutionEffect(
  weights: ArrayLike<number>,
  increment: readonly [number, number] = [1 / 512, 0],
): GraphEffect {
  const count = weights.length;
  // Five initial nodes, three for the first tap, then five per additional tap.
  if (
    !Number.isSafeInteger(count) ||
    count < 1 ||
    5 * count + 3 > MAX_SHADER_GRAPH_NODES
  )
    throw new RangeError(
      "Convolution kernel length exceeds the screen graph limits or is empty.",
    );
  if (!increment.every(Number.isFinite))
    throw new RangeError("Convolution increment must be finite.");
  const uniforms: Record<string, number | readonly number[]> = {
    increment: [...increment],
  };
  for (let i = 0; i < count; i++) {
    const weight = weights[i];
    if (!Number.isFinite(weight))
      throw new RangeError("Convolution weights must be finite.");
    uniforms["weight" + i] = weight;
  }
  return { kind: "graph", graph: kernelGraph(count), uniforms };
}

const blurWeights = [
  0.051, 0.0918, 0.12245, 0.1531, 0.1633, 0.1531, 0.12245, 0.0918, 0.051,
];
/** Fixed nine-tap Gaussian approximation at constant horizontal or vertical UV intervals. */
export function createDirectionalBlurEffect(
  axis: "horizontal" | "vertical",
  step = 1 / 512,
): GraphEffect {
  if (axis !== "horizontal" && axis !== "vertical")
    throw new RangeError("Unknown blur axis.");
  return createConvolutionEffect(
    blurWeights,
    axis === "horizontal" ? [step, 0] : [0, step],
  );
}

/** Builds the normalized odd Gaussian kernel used by the r187 BloomPass, truncated at 25 taps. */
export function createGaussianKernel(sigma: number): number[] {
  if (!Number.isFinite(sigma) || sigma <= 0)
    throw new RangeError("Gaussian sigma must be finite and positive.");
  const radius = Math.min(12, Math.ceil(3 * sigma));
  const weights = Array.from({ length: 2 * radius + 1 }, (_, i) =>
    Math.exp(-0.5 * ((i - radius) / sigma) ** 2),
  );
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((weight) => weight / sum);
}
