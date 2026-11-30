import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { GraphEffect, ScreenEffectRenderer } from "./effect-pass.js";
import { createLuminosityHighPassEffect } from "./luminosity-high-pass.js";
import { RenderTarget } from "./render-target.js";

const kernels = [6, 10, 14, 18, 22];
const blurs = new Map<number, ShaderGraph>();
let composite: ShaderGraph | undefined, additive: ShaderGraph | undefined;

function blur(radius: number): ShaderGraph {
  const prior = blurs.get(radius);
  if (prior) return prior;
  const b = new ShaderGraphBuilder("screen"),
    uv = b.uv(),
    direction = b.uniform("increment", "vec2");
  const sigma = radius / 3;
  const weight = (i: number) =>
    (0.39894 / sigma) * Math.exp(-0.5 * (i / sigma) ** 2);
  let sum = b.sampler("source").swizzle("xyz").multiply(weight(0));
  for (let i = 1; i < radius; i += 2) {
    const left = weight(i),
      right = i + 1 < radius ? weight(i + 1) : 0;
    const offset = direction.multiply(i + right / (left + right));
    const pair = b
      .sampler("source", uv.add(offset))
      .add(b.sampler("source", uv.subtract(offset)));
    sum = sum.add(pair.swizzle("xyz").multiply(left + right));
  }
  b.output.color = b.vec4(sum, 1);
  const graph = b.graph();
  blurs.set(radius, graph);
  return graph;
}

function mixLevels(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const sample = (i: number) =>
    b
      .sampler(i === 0 ? "source" : "level" + i)
      .swizzle("xyz")
      .multiply(b.uniform("weight" + i, "vec3"));
  let sum = sample(0);
  for (let i = 1; i < kernels.length; i++) sum = sum.add(sample(i));
  b.output.color = b.vec4(
    sum,
    sum.swizzle("x").max(sum.swizzle("y")).max(sum.swizzle("z")),
  );
  return b.graph();
}

function size(target: RenderTarget, width: number, height: number): void {
  if (target.width !== width || target.height !== height)
    target.resize(width, height);
}

/** Linear HDR glow from five successively downsampled, Gaussian-filtered color buffers. */
export class MultiscaleBloomPass {
  strength = 1;
  radius = 0;
  threshold = 0;
  /** RGB multiplier for each mip, ordered from finest to coarsest. */
  readonly tints: [number, number, number][] = kernels.map(() => [1, 1, 1]);
  readonly #targets = Array.from(
    { length: 11 },
    () =>
      new RenderTarget({
        width: 1,
        height: 1,
        depth: false,
        format: "rgba16float",
      }),
  );
  render(
    renderer: ScreenEffectRenderer,
    source: RenderTarget,
    target: RenderTarget | null = null,
  ): void {
    if (
      this.#targets[0].disposed ||
      source.disposed ||
      target?.disposed ||
      target === source
    )
      throw new Error(
        "Bloom requires live, distinct source and output targets.",
      );
    if (
      ![this.strength, this.radius, this.threshold].every(Number.isFinite) ||
      this.tints.length !== 5 ||
      !this.tints.every((t) => t.length === 3 && t.every(Number.isFinite))
    )
      throw new RangeError(
        "Bloom requires finite settings and five RGB tints.",
      );
    const draw = (
      input: RenderTarget,
      out: RenderTarget | null,
      effect: GraphEffect,
    ) =>
      renderer.renderEffect({
        kind: "effect",
        source: input.colorTexture,
        target: out,
        effect,
      });
    let w = source.width,
      h = source.height,
      input = this.#targets[0];
    const textures: Record<string, RenderTarget["colorTexture"]> = {};
    const uniforms: Record<string, number[]> = {};
    for (const [i, kernel] of kernels.entries()) {
      w = Math.round(w / 2);
      h = Math.round(h / 2);
      if (i === 0) {
        size(input, w, h);
        draw(
          source,
          input,
          createLuminosityHighPassEffect(this.threshold, 0.01),
        );
      }
      const x = this.#targets[1 + 2 * i],
        y = this.#targets[2 + 2 * i];
      size(x, w, h);
      size(y, w, h);
      const graph = blur(kernel);
      draw(input, x, {
        kind: "graph",
        graph,
        uniforms: { increment: [1 / w, 0] },
      });
      draw(x, y, { kind: "graph", graph, uniforms: { increment: [0, 1 / h] } });
      if (i > 0) textures["level" + i] = y.colorTexture;
      const factor = 1 - i * 0.2;
      uniforms["weight" + i] = this.tints[i].map(
        (v) =>
          v * 3 * this.strength * (factor + (1.2 - 2 * factor) * this.radius),
      );
      input = y;
    }
    const glow = this.#targets[1];
    draw(this.#targets[2], glow, {
      kind: "graph",
      graph: (composite ??= mixLevels()),
      textures,
      uniforms,
    });
    if (!additive) {
      const b = new ShaderGraphBuilder("screen");
      b.output.color = b.sampler("source").add(b.sampler("glow"));
      additive = b.graph();
    }
    draw(source, target, {
      kind: "graph",
      graph: additive,
      textures: { glow: glow.colorTexture },
    });
  }
  /** Release all eleven intermediate surfaces. */
  dispose(): void {
    for (const target of this.#targets) target.dispose();
  }
}
