import {
  createConvolutionEffect,
  createGaussianKernel,
} from "./convolution.js";
import {
  ShaderGraphBuilder,
  type ShaderGraph,
  type ShaderExpression,
} from "@fourjs/materials";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget } from "./render-target.js";

/** Linear scene and caller-owned scratch surfaces for a separable bloom. */
export interface BloomOptions {
  readonly source: RenderTarget;
  readonly horizontal: RenderTarget;
  readonly vertical: RenderTarget;
  /** Defaults to the drawing buffer. */
  readonly target?: RenderTarget | null;
  /** Linear Rec. 709 luminance cutoff. Defaults to one. */
  readonly threshold?: number;
  /** Multiplier for the blurred light added to the original RGB. Defaults to one. */
  readonly strength?: number;
  /** Distance between kernel taps in source pixels. Defaults to one. */
  readonly radius?: number;
}

function blurGraph(extract: boolean): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const uv = b.attribute("uv");
  const step = b.uniform("offset", "vec2");
  const threshold = extract ? b.uniform("threshold", "float") : undefined;
  let sum: ShaderExpression | undefined;
  const weights = [1, 4, 6, 4, 1];
  for (let i = 0; i < weights.length; i++) {
    const coord = i === 2 ? uv : uv.add(step.multiply(i - 2));
    let rgb = b.sampler("source", coord).swizzle("xyz");
    if (threshold)
      rgb = rgb.multiply(threshold.step(rgb.dot([0.2126, 0.7152, 0.0722])));
    const weighted = rgb.multiply(weights[i] / 16);
    sum = sum ? sum.add(weighted) : weighted;
  }
  b.output.color = b.vec4(sum!, 1);
  return b.graph();
}

function compositeGraph(): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const source = b.sampler("source");
  const light = b
    .sampler("bloom")
    .swizzle("xyz")
    .multiply(b.uniform("strength", "float"));
  b.output.color = b.vec4(
    source.swizzle("xyz").add(light),
    source.swizzle("w"),
  );
  return b.graph();
}
let extractBlur: ShaderGraph | undefined,
  blur: ShaderGraph | undefined,
  composite: ShaderGraph | undefined;

/** Builds three ordered screen passes: bright extraction plus horizontal blur, vertical blur,
 * and additive composition preserving source alpha. Targets may be resized between draws.
 */
export function createBloomPasses(
  options: BloomOptions,
): readonly [EffectRenderPass, EffectRenderPass, EffectRenderPass] {
  const {
    source,
    horizontal,
    vertical,
    target = null,
    threshold = 1,
    strength = 1,
    radius = 1,
  } = options;
  if (
    source === horizontal ||
    source === vertical ||
    horizontal === vertical ||
    target === source ||
    target === vertical
  )
    throw new RangeError(
      "Bloom requires distinct input and scratch targets and a feedback-free destination.",
    );
  if (![threshold, strength, radius].every((v) => Number.isFinite(v) && v >= 0))
    throw new RangeError(
      "Bloom threshold, strength and radius must be finite and nonnegative.",
    );
  const across = [0, 0],
    along = [0, 0];
  return [
    {
      kind: "effect",
      source: source.colorTexture,
      target: horizontal,
      effect: {
        kind: "graph",
        graph: (extractBlur ??= blurGraph(true)),
        uniforms: {
          threshold,
          get offset() {
            across[0] = radius / source.width;
            return across;
          },
        },
      },
    },
    {
      kind: "effect",
      source: horizontal.colorTexture,
      target: vertical,
      effect: {
        kind: "graph",
        graph: (blur ??= blurGraph(false)),
        uniforms: {
          get offset() {
            along[1] = radius / horizontal.height;
            return along;
          },
        },
      },
    },
    {
      kind: "effect",
      source: source.colorTexture,
      target,
      effect: {
        kind: "graph",
        graph: (composite ??= compositeGraph()),
        textures: { bloom: vertical.colorTexture },
        uniforms: { strength },
      },
    },
  ];
}

/** Full-resolution Gaussian bloom. The two convolutions filter RGBA and the final addition weights blurred RGB by its alpha. */
export function createGaussianBloomPasses({
  source,
  horizontal,
  vertical,
  target = null,
  sigma = 4,
  strength = 1,
}: Pick<
  BloomOptions,
  "source" | "horizontal" | "vertical" | "target" | "strength"
> & { readonly sigma?: number }): readonly EffectRenderPass[] {
  if (!Number.isFinite(strength))
    throw new RangeError("Gaussian bloom strength must be finite.");
  if (
    source === horizontal ||
    horizontal === vertical ||
    source === vertical ||
    target === source ||
    target === vertical
  )
    throw new RangeError("Gaussian bloom requires feedback-free targets.");
  if (
    [horizontal, vertical].some(
      (t) => t.width !== source.width || t.height !== source.height,
    )
  )
    throw new RangeError(
      "Gaussian bloom scratch targets must have the source dimensions.",
    );
  const weights = createGaussianKernel(sigma);
  if (!gaussianAdd) {
    const b = new ShaderGraphBuilder("screen"),
      light = b.sampler("bloom").multiply(b.uniform("strength", "float")),
      alpha = light.swizzle("w");
    b.output.color = b
      .sampler("source")
      .add(b.vec4(light.swizzle("xyz").multiply(alpha), alpha));
    gaussianAdd = b.graph();
  }
  return [
    {
      kind: "effect",
      source: source.colorTexture,
      target: horizontal,
      effect: createConvolutionEffect(weights, [1 / 512, 0]),
    },
    {
      kind: "effect",
      source: horizontal.colorTexture,
      target: vertical,
      effect: createConvolutionEffect(weights, [0, 1 / 512]),
    },
    {
      kind: "effect",
      source: source.colorTexture,
      target,
      effect: {
        kind: "graph",
        graph: gaussianAdd,
        textures: { bloom: vertical.colorTexture },
        uniforms: { strength },
      },
    },
  ];
}
let gaussianAdd: ShaderGraph | undefined;
