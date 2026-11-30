import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";

let graph: ShaderGraph | undefined;

/** Blurs RGBA along a UV displacement with the 21 jittered samples of r187 TriangleBlurShader. */
export function createTriangleBlurEffect(
  delta: readonly [number, number] = [1, 1],
): GraphEffect {
  if (!delta.every(Number.isFinite))
    throw new RangeError("Triangle blur displacement must be finite.");
  if (!graph) {
    const b = new ShaderGraphBuilder("screen"),
      uv = b.uv(),
      axis = b.uniform("delta", "vec2");
    const offset = uv
      .dot([12.9898, 78.233])
      .mod(Math.PI)
      .sin()
      .multiply(43758.5453)
      .fract()
      .subtract(0.5);
    let color = b.constant([0, 0, 0, 0]),
      total = b.constant(0);
    for (let i = -10; i <= 10; i++) {
      const fraction = offset.add(i).divide(10),
        weight = b.constant(1).subtract(fraction.abs());
      color = color.add(
        b.sampler("source", uv.add(axis.multiply(fraction))).multiply(weight),
      );
      total = total.add(weight);
    }
    b.output.color = color.divide(total);
    graph = b.graph();
  }
  return { kind: "graph", graph, uniforms: { delta: [...delta] } };
}
