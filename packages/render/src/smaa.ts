import {
  ShaderGraphBuilder,
  type ShaderExpression,
  type ShaderGraph,
} from "@fourjs/materials";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget } from "./render-target.js";
import { createSmaaLookups } from "./smaa-lookups.js";

/** Input and intermediate color surfaces for SMAA 1x medium. */
export interface SmaaOptions {
  readonly source: RenderTarget;
  /** Linear RGBA targets matching the source dimensions. */
  readonly edges: RenderTarget;
  readonly weights: RenderTarget;
  readonly target?: RenderTarget | null;
  /** RGB edge threshold. Defaults to 0.1. */
  readonly threshold?: number;
}

function edgesGraph() {
  const b = new ShaderGraphBuilder("screen"),
    uv = b.attribute("uv"),
    texel = b.uniform("texel", "vec2");
  const rgb = b.sampler("source", uv).swizzle("xyz");
  const delta = (x: number, y: number) => {
    const d = rgb
      .subtract(
        b.sampler("source", uv.add(texel.multiply([x, y]))).swizzle("xyz"),
      )
      .abs();
    return d.swizzle("x").max(d.swizzle("y")).max(d.swizzle("z"));
  };
  const left = delta(-1, 0),
    top = delta(0, 1);
  const strongest = left
    .max(top)
    .max(delta(1, 0))
    .max(delta(0, -1))
    .max(delta(-2, 0))
    .max(delta(0, 2));
  const threshold = b
    .uniform("threshold", "float")
    .max(strongest.multiply(0.5));
  b.output.color = b.vec4(threshold.step(left), threshold.step(top), 0, 0);
  return b.graph();
}

function weightsGraph() {
  const b = new ShaderGraphBuilder("screen"),
    uv = b.attribute("uv"),
    texel = b.uniform("texel", "vec2");
  const one = b.constant(1),
    zero = b.constant(0),
    half = b.constant(0.5),
    quarter = b.constant(0.25);
  const edge = (p: ShaderExpression) => b.sampler("source", p).swizzle("xy");
  const center = edge(uv);
  // Two-texel strides use bilinear edge samples at fractional offsets to distinguish crossings.
  // The endpoint table then disambiguates the final one or two pixels.
  const search = (horizontal: boolean, positive: boolean) => {
    const sign = positive ? 1 : -1;
    const initial = horizontal
      ? positive
        ? [1.25, 0.125]
        : [-0.25, 0.125]
      : positive
        ? [-0.125, 0.25]
        : [-0.125, -1.25];
    const along = texel.multiply(horizontal ? [2 * sign, 0] : [0, 2 * sign]);
    const axis = horizontal ? "x" : "y";
    let p = uv.add(texel.multiply(initial)),
      active = one,
      last = b.constant([0, 0]);
    for (let i = 0; i < 8; i++) {
      const pair = edge(p);
      last = last.mix(pair, active);
      p = p.add(along.multiply(active));
      const same = pair.swizzle(horizontal ? "y" : "x"),
        cross = pair.swizzle(horizontal ? "x" : "y");
      active = active
        .multiply(one.subtract(same.step(0.8281)))
        .multiply(cross.step(zero));
    }
    const e = horizontal ? last : last.swizzle("yx");
    const right = horizontal ? positive : !positive;
    const table = b.vec2(
      e
        .swizzle("x")
        .multiply(half)
        .add(right ? 0.5 : 0),
      e.swizzle("y"),
    );
    const correction = b.sampler("search", table).swizzle("x").multiply(255);
    return p
      .swizzle(axis)
      .add(
        texel.swizzle(axis).multiply(sign).multiply(correction.subtract(3.25)),
      );
  };
  const area = (horizontal: boolean) => {
    const axis = horizontal ? "x" : "y",
      first = search(horizontal, !horizontal),
      second = search(horizontal, horizontal);
    const x = uv.swizzle("x"),
      y = uv.swizzle("y"),
      tx = texel.swizzle("x"),
      ty = texel.swizzle("y");
    const crossingA = horizontal
      ? b.vec2(first, y.add(ty.multiply(quarter)))
      : b.vec2(x.subtract(tx.multiply(quarter)), first);
    // r187 casts its integral offset to float, adding both texel axes for (1,0) and neither for (0,1).
    const crossingB = horizontal
      ? b.vec2(second.add(tx), y.add(ty.multiply(quarter)))
      : b.vec2(x.subtract(tx.multiply(quarter)), second.subtract(ty));
    const channel = horizontal ? "x" : "y";
    const crossings = b.vec2(
      edge(crossingA).swizzle(channel),
      edge(crossingB).swizzle(channel),
    );
    const distance = b
      .vec2(first, second)
      .subtract(uv.swizzle(axis))
      .divide(texel.swizzle(axis))
      .abs()
      .pow(0.5);
    // Round each crossing to its two-bit pattern and address the six retained texels per block.
    const lookup = crossings
      .multiply(4)
      .add(half)
      .floor()
      .multiply(6)
      .add(distance)
      .add(half)
      .divide(30);
    return b
      .sampler("area", lookup)
      .swizzle("xy")
      .multiply(half.step(center.swizzle(horizontal ? "y" : "x")));
  };
  b.output.color = b.vec4(area(true), area(false));
  return b.graph();
}
function blendGraph() {
  const b = new ShaderGraphBuilder("screen"),
    uv = b.attribute("uv"),
    texel = b.uniform("texel", "vec2"),
    one = b.constant(1);
  const weights = (p: ShaderExpression) => b.sampler("weights", p);
  const w = weights(uv);
  const west = w.swizzle("z"),
    east = weights(uv.add(texel.multiply([1, 0]))).swizzle("w");
  const north = w.swizzle("x"),
    south = weights(uv.subtract(texel.multiply([0, 1]))).swizzle("y");
  // Equal weights choose the negative X or positive Y neighbor; equal axes choose Y.
  const x = west.negate().mix(east, one.subtract(east.step(west)));
  const y = north.mix(south.negate(), one.subtract(south.step(north)));
  const horizontal = one.subtract(x.abs().step(y.abs()));
  const offset = b.vec2(
    x.multiply(horizontal),
    y.multiply(one.subtract(horizontal)),
  );
  const magnitude = x.abs().max(y.abs());
  const direction = offset.divide(magnitude.max(1e-8));
  const a = b.sampler("source", uv),
    c = b.sampler("source", uv.add(texel.multiply(direction)));
  const linear = (color: ShaderExpression) =>
    b.vec4(color.swizzle("xyz").max(0).pow(2.2), color.swizzle("w"));
  const mixed = linear(a).mix(linear(c), magnitude);
  b.output.color = a.mix(
    b.vec4(mixed.swizzle("xyz").pow(1 / 2.2), mixed.swizzle("w")),
    b.constant(1e-5).step(magnitude),
  );
  return b.graph();
}

let edgesKernel: ShaderGraph | undefined,
  weightKernel: ShaderGraph | undefined,
  blendKernel: ShaderGraph | undefined;

/** Owns SMAA's area and endpoint lookup textures and builds ordered edge, weight and neighborhood passes. */
export class SmaaPass {
  readonly #lookups = createSmaaLookups();
  /** Builds the three graph passes using caller-owned render targets. */
  createPasses({
    source,
    edges,
    weights,
    target = null,
    threshold = 0.1,
  }: SmaaOptions): readonly EffectRenderPass[] {
    if (this.#lookups.area.disposed)
      throw new Error("The SMAA pass is disposed.");
    if (
      source === edges ||
      source === weights ||
      edges === weights ||
      source === target ||
      weights === target ||
      [edges, weights].some(
        (t) =>
          t.width !== source.width ||
          t.height !== source.height ||
          t.colorSpace !== "linear",
      )
    )
      throw new RangeError(
        "SMAA needs separate, matching linear edge and weight targets and a feedback-free output.",
      );
    if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1)
      throw new RangeError(
        "SMAA threshold must be greater than zero and at most one.",
      );
    const uniforms = {
      get texel() {
        return [1 / source.width, 1 / source.height];
      },
    };
    return [
      {
        kind: "effect",
        source: source.colorTexture,
        target: edges,
        effect: {
          kind: "graph",
          graph: (edgesKernel ??= edgesGraph()),
          uniforms: {
            threshold,
            get texel() {
              return uniforms.texel;
            },
          },
        },
      },
      {
        kind: "effect",
        source: edges.colorTexture,
        target: weights,
        effect: {
          kind: "graph",
          graph: (weightKernel ??= weightsGraph()),
          uniforms,
          textures: this.#lookups,
        },
      },
      {
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: {
          kind: "graph",
          graph: (blendKernel ??= blendGraph()),
          uniforms,
          textures: { weights: weights.colorTexture },
        },
      },
    ];
  }
  /** Releases the two lookup textures. */
  dispose(): void {
    this.#lookups.area.dispose();
    this.#lookups.search.dispose();
  }
}
