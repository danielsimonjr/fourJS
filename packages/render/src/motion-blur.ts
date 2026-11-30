import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget, RenderTargetTexture } from "./render-target.js";
import type { Texture } from "./texture.js";

/** Inputs to a screen-space motion blur over a signed velocity field. */
export interface MotionBlurOptions {
  readonly source: RenderTarget;
  /** RG stores displacement over the exposure in bottom-left-origin UV coordinates. */
  readonly velocity: Texture | RenderTargetTexture;
  readonly target?: RenderTarget | null;
  /** Uniformly spaced samples across the exposure. One copies the source. Defaults to 16. */
  readonly samples?: number;
  /** Nonnegative exposure multiplier. Defaults to one. */
  readonly strength?: number;
}

const kernels: ShaderGraph[] = [];

function motionKernel(samples: number): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const uv = b.uv();
  const travel = b
    .sampler("velocity")
    .swizzle("xy")
    .multiply(b.uniform("strength", "float"));
  const sampleAt = (i: number) =>
    b.sampler("source", uv.add(travel.multiply(i / (samples - 1) - 0.5)));
  let sum = sampleAt(0);
  for (let i = 1; i < samples; i++) sum = sum.add(sampleAt(i));
  b.output.color = sum.divide(samples);
  return b.graph();
}

/** Averages source RGBA along the per-pixel motion vector, centered on the current frame. */
export function createMotionBlurPass(
  options: MotionBlurOptions,
): EffectRenderPass {
  const {
    source,
    velocity,
    target = null,
    samples = 16,
    strength = 1,
  } = options;
  if (!Number.isSafeInteger(samples) || samples < 1 || samples > 64)
    throw new RangeError("Motion blur requires one to 64 samples.");
  if (!Number.isFinite(strength) || strength < 0)
    throw new RangeError(
      "Motion blur strength must be finite and nonnegative.",
    );
  return {
    kind: "effect",
    source: source.colorTexture,
    target,
    effect:
      samples === 1 || strength === 0
        ? { kind: "copy" }
        : {
            kind: "graph",
            graph: (kernels[samples] ??= motionKernel(samples)),
            textures: { velocity },
            uniforms: { strength },
          },
  };
}
